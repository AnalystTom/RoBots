import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import type { Page } from "playwright-core";
import { BUILD_COMMIT_VARIABLE } from "../src/main/build-commit";
import { developmentUserDataName } from "../src/main/development-profile";
import { type AutomationSession, connectToDevApp } from "./dev-automation/cdp-client";
import { type DevInstanceRecord, readDevInstanceRecords } from "./dev-automation/instance-registry";
import { readDevStackRecords } from "./dev-automation/stack-registry";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";

const NAME = "dev-remote-e2e";
const projectRoot = resolve(import.meta.dirname, "..");
const logger = createOpenBotLogger(NAME);
const DEFAULT_INSTANCE_ID = "47313";
const START_MS = 300_000;
const UI_WAIT_MS = 120_000;
const FORBIDDEN_OUTPUT = ["did not return a development sign-in code", "RoBots failed to start"];

export interface DevRemoteCheckOptions {
  devRemoteArgs: string[];
  expectedAgents: string[];
  instanceId?: string;
  keepProfile?: boolean;
  outputDirectory?: string;
  environment?: NodeJS.ProcessEnv;
  clientCommit?: string;
}

export interface DevRemoteCheck {
  name: string;
  passed: boolean;
  observed: string;
}

export interface DevRemoteCheckResult {
  checks: DevRemoteCheck[];
  screenshot: string | null;
  logPath: string;
}

async function poll<T>(label: string, read: () => T | null | Promise<T | null>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}.`);
    await new Promise((settled) => setTimeout(settled, 1_000));
  }
}

function freshProfile(instanceId: string, environment: NodeJS.ProcessEnv): void {
  const profile = resolve(
    resolveDevelopmentAppDataRoot(process.platform, environment),
    developmentUserDataName("app", instanceId),
  );
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });
}

function peerInstance(instanceId: string): DevInstanceRecord | null {
  return (
    readDevInstanceRecords().find(
      (record) => record.instanceId === instanceId && record.projectRoot === projectRoot && record.service === "app",
    ) ?? null
  );
}

function stopPeer(devRemote: ChildProcess, instance: DevInstanceRecord | null): void {
  const stack = instance
    ? readDevStackRecords().find((record) => record.ports.some((port) => port.port === instance.remoteDebuggingPort))
    : null;
  if (stack) {
    spawnSync(
      process.execPath,
      [resolve(projectRoot, "scripts/dev-stack.ts"), "stop", `--pid=${stack.supervisorPid}`],
      {
        cwd: projectRoot,
        stdio: "ignore",
      },
    );
  }
  if (devRemote.exitCode === null) devRemote.kill("SIGTERM");
}

async function exitOf(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((settled) => child.once("exit", (code) => settled(code)));
}

export async function runDevRemoteCheck(options: DevRemoteCheckOptions): Promise<DevRemoteCheckResult> {
  const instanceId = options.instanceId ?? DEFAULT_INSTANCE_ID;
  const outputDirectory = options.outputDirectory ?? resolve(projectRoot, `.openbot-build/${NAME}`);
  const environment = {
    ...(options.environment ?? process.env),
    OPENBOT_DEV_INSTANCE_ID: instanceId,
    ...(options.clientCommit ? { [BUILD_COMMIT_VARIABLE]: options.clientCommit } : {}),
  };
  mkdirSync(outputDirectory, { recursive: true });
  if (!options.keepProfile) freshProfile(instanceId, environment);
  const logPath = resolve(outputDirectory, "dev-remote.log");
  const output: Buffer[] = [];
  const checks: DevRemoteCheck[] = [];
  const record = (name: string, observed: unknown, expected: unknown) =>
    checks.push({
      name,
      passed: observed === expected,
      observed: String(observed),
    });
  const devRemote = spawn(process.execPath, [resolve(projectRoot, "scripts/dev-remote.ts"), ...options.devRemoteArgs], {
    cwd: projectRoot,
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
  });
  devRemote.stdout?.on("data", (chunk: Buffer) => output.push(chunk));
  devRemote.stderr?.on("data", (chunk: Buffer) => output.push(chunk));
  let session: AutomationSession | null = null;
  let instance: DevInstanceRecord | null = null;
  let screenshot: string | null = null;
  try {
    instance = await poll(
      "the client app instance",
      () => {
        if (devRemote.exitCode !== null) throw new Error(`dev:remote exited with code ${devRemote.exitCode}.`);
        return peerInstance(instanceId);
      },
      START_MS,
    );
    const app = instance;
    session = await poll(
      "the client app window",
      () =>
        connectToDevApp(app.remoteDebuggingPort, logger, {
          expectedRendererPort: app.rendererPort,
          ownerPid: app.pid,
        }).catch(() => null),
      START_MS,
    );
    const page: Page = session.page;
    const haltedRenderer: string[] = [];
    page.on("console", (message) => {
      if (REACTIVITY_CRASH.test(message.text())) haltedRenderer.push(message.text().slice(0, 200));
    });
    page.on("pageerror", (error) => {
      if (REACTIVITY_CRASH.test(error.message)) haltedRenderer.push(error.message.slice(0, 200));
    });
    await page.waitForFunction(() => window.openbot?.servers !== undefined, undefined, { timeout: UI_WAIT_MS });
    await page.evaluate((source) => {
      const pattern = new RegExp(source, "u");
      const observer = new MutationObserver(() => {
        if (!pattern.test(document.body.innerText)) return;
        document.documentElement.dataset.versionWarningSeen = "true";
        observer.disconnect();
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    }, VERSION_WARNING_TEXT);
    const auth = await poll(
      "the client account session",
      () =>
        page.evaluate(async () => {
          const state = await window.openbot.auth.getState();
          return state.status === "signed_in" || state.status === "error" ? state.status : null;
        }),
      UI_WAIT_MS,
    ).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    record("The client app signs in with the dev:remote account", auth, "signed_in");
    const server = await poll(
      "an online owner server",
      () =>
        page.evaluate(async () => {
          const servers = await window.openbot.servers.list();
          const row = servers.find((candidate) => candidate.state === "online" && candidate.kind !== "local");
          return row ? { id: row.id, role: row.role ?? null } : null;
        }),
      UI_WAIT_MS,
    ).catch(() => null);
    record("The remote host is online in the client", server !== null, true);
    record("The client joins the remote host as owner", server?.role ?? null, "owner");
    if (server) {
      await page.evaluate((serverId) => window.openbot.servers.select(serverId), server.id);
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const agent of options.expectedAgents) {
        const visible = await page
          .getByText(agent, { exact: true })
          .first()
          .waitFor({ state: "visible", timeout: UI_WAIT_MS })
          .then(
            () => true,
            () => false,
          );
        record(`The client lists the agent "${agent}"`, visible, true);
      }
      const reads = await page.evaluate(async (serverId) => {
        const agents = await window.openbot.agent.listAgents(serverId);
        const failures: string[] = [];
        for (const agent of agents) {
          const calls = {
            "agent:list-queue": () => window.openbot.agent.listQueue(agent.id, serverId),
            "agent:list-waits": () => window.openbot.agent.listWaits(agent.id, serverId),
            "agent:tasks:list": () => window.openbot.agent.listTasks(agent.id, serverId),
          };
          for (const [channel, call] of Object.entries(calls)) {
            await call().catch((error: unknown) =>
              failures.push(`${agent.name} ${channel}: ${error instanceof Error ? error.message : String(error)}`),
            );
          }
        }
        return { agents: agents.length, failures };
      }, server.id);
      record("The client reads the agents of the host", reads.agents >= options.expectedAgents.length, true);
      record(
        "The client reads the queue, waits and tasks of every agent",
        reads.failures.join("; ") || "no failures",
        "no failures",
      );
      const chatAgent = options.expectedAgents[0];
      if (chatAgent) {
        await page.getByText(chatAgent, { exact: true }).first().click();
        const chatOpen = await page
          .getByLabel(`Message ${chatAgent}`, { exact: true })
          .first()
          .waitFor({ state: "visible", timeout: UI_WAIT_MS })
          .then(
            () => true,
            () => false,
          );
        record(`The client opens the chat with "${chatAgent}"`, chatOpen, true);
      }
      const versions = await page.evaluate(async (serverId) => {
        const row = (await window.openbot.servers.list()).find((candidate) => candidate.id === serverId);
        return { client: row?.compatibility?.localAppVersion ?? "", host: row?.compatibility?.hostAppVersion ?? "" };
      }, server.id);
      const versionWarning = page.getByText(VERSION_WARNING).first();
      if (options.clientCommit) {
        record(
          "The client reports the commit it was given",
          versions.client.endsWith(`+${options.clientCommit}`),
          true,
        );
        const warned = await versionWarning.waitFor({ state: "visible", timeout: UI_WAIT_MS }).then(
          () => true,
          () => false,
        );
        record("The client warns that the host runs a different version", warned, true);
        await page.getByRole("button", { name: "Update host", exact: true }).first().click();
      } else {
        record("The client reports the host's version", versions.client, versions.host);
        record(
          "The client never shows a version warning",
          await page.evaluate(() => document.documentElement.dataset.versionWarningSeen === "true"),
          false,
        );
        await page.locator(".sidebar-server-name:visible, .window-rail-server:visible").first().click();
        await page.getByRole("menuitem", { name: "Server settings" }).first().click();
      }
      const settingsHeading = page.locator("h2.settings-page-heading");
      const settingsOpen = await settingsHeading
        .first()
        .waitFor({ state: "visible", timeout: UI_WAIT_MS })
        .then(
          () => true,
          () => false,
        );
      record("The client opens Server settings", settingsOpen, true);
      await page.getByRole("tab", { name: "Members", exact: true }).first().click();
      const switched = await page
        .waitForFunction(
          () => document.querySelector("h2.settings-page-heading")?.textContent?.trim() === "Members",
          undefined,
          { timeout: UI_WAIT_MS },
        )
        .then(
          () => true,
          () => false,
        );
      record("Server settings switch to Members", switched, true);
      record(
        "The window keeps responding after Server settings open",
        haltedRenderer.join(" | ") || "responding",
        "responding",
      );
      await page.keyboard.press("Escape");
      const issue = await page.evaluate(async (serverId) => {
        const row = (await window.openbot.servers.list()).find((candidate) => candidate.id === serverId);
        return row?.issue?.code ?? "no issue";
      }, server.id);
      record("The host connection has no protocol_error", issue, "no issue");
      const finalAuth = await page.evaluate(async () => (await window.openbot.auth.getState()).status);
      record("The client stays signed in after the host connects", finalAuth, "signed_in");
      screenshot = resolve(outputDirectory, "client-owner-agents.png");
      await page.screenshot({ path: screenshot });
    }
  } catch (error) {
    record("The client app runs the whole check", error instanceof Error ? error.message : String(error), "done");
    screenshot = resolve(outputDirectory, "client-failure.png");
    await session?.page.screenshot({ path: screenshot }).catch(() => undefined);
  } finally {
    await session?.close().catch(() => undefined);
    stopPeer(devRemote, instance);
    await Promise.race([exitOf(devRemote), new Promise((settled) => setTimeout(settled, 30_000))]);
  }
  const text = Buffer.concat(output).toString("utf8");
  writeFileSync(logPath, text, { mode: 0o600 });
  for (const forbidden of FORBIDDEN_OUTPUT) {
    record(`The client output has no "${forbidden}"`, text.includes(forbidden), false);
  }
  return { checks, screenshot, logPath };
}

const MISMATCHED_CLIENT_COMMIT = "0000000";
const VERSION_WARNING_TEXT = "Different RoBots versions on ";
const VERSION_WARNING = new RegExp(`^${VERSION_WARNING_TEXT}`, "u");
const REACTIVITY_CRASH = /REACTIVITY_HALTED|PRIMITIVE_IN_EFFECT_CALLBACK/u;

function readList(args: readonly string[], name: string): string[] {
  const value = args.find((argument) => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length) ?? "";
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const ownArgs = new Set(["expect-agents", "instance-id"]);
  const devRemoteArgs = args.filter((argument) => !ownArgs.has(argument.replace(/^--/u, "").replace(/=.*$/u, "")));
  const checks: DevRemoteCheck[] = [];
  for (const scenario of [
    { name: "same version", clientCommit: undefined },
    { name: "different version", clientCommit: MISMATCHED_CLIENT_COMMIT },
  ]) {
    const result = await runDevRemoteCheck({
      devRemoteArgs: [...devRemoteArgs, ...(scenario.clientCommit ? ["--no-sync"] : [])],
      expectedAgents: readList(args, "expect-agents"),
      instanceId: readList(args, "instance-id")[0],
      outputDirectory: resolve(projectRoot, `.openbot-build/${NAME}/${scenario.name.replaceAll(" ", "-")}`),
      clientCommit: scenario.clientCommit,
    });
    for (const check of result.checks)
      logger.info(`${check.passed ? "PASS" : "FAIL"} [${scenario.name}] ${check.name} (observed: ${check.observed})`);
    logger.info(`[${scenario.name}] Screenshot: ${result.screenshot ?? "none"}. Log: ${result.logPath}`);
    checks.push(...result.checks);
  }
  assert.ok(
    checks.every((check) => check.passed),
    `${checks.filter((check) => !check.passed).length} of ${checks.length} checks failed.`,
  );
}
