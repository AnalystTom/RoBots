import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import type { Page } from "playwright-core";
import { developmentUserDataName } from "../src/main/development-profile";
import { developmentRemoteConnectionPath } from "../src/main/development-runtime-directory";
import { type AutomationSession, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";
import { type DevStackRecord, readDevStackRecords } from "./dev-automation/stack-registry";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";

const NAME = "dev-peer-owner-e2e";
const OUT = resolve(import.meta.dirname, `../.openbot-build/${NAME}`);
const projectRoot = resolve(import.meta.dirname, "..");
const logger = createOpenBotLogger(NAME);
const HOST_INSTANCE_ID = "47212";
const PEER_INSTANCE_ID = "47213";
const STACK_START_MS = 300_000;
const UI_WAIT_MS = 120_000;
const THROWAWAY_AGENT = `Owner Dock Throwaway ${Date.now().toString(36)}`;

interface ShareConnection {
  serverId: string;
  username: string;
  role?: string;
}

function freshProfile(instanceId: string): void {
  const profile = resolve(resolveDevelopmentAppDataRoot(), developmentUserDataName("app", instanceId));
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });
}

function startStack(target: "share" | "peer", environment: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(process.execPath, [resolve(projectRoot, "scripts/dev-services.ts"), target, "--force"], {
    cwd: projectRoot,
    env: environment,
    stdio: ["ignore", "ignore", "inherit"],
  });
  assert.ok(child.pid, `The ${target} stack did not start.`);
  return child;
}

function stopStack(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  spawnSync(process.execPath, [resolve(projectRoot, "scripts/dev-stack.ts"), "stop", `--pid=${child.pid}`], {
    cwd: projectRoot,
    stdio: "ignore",
  });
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

function stackRecord(child: ChildProcess): DevStackRecord | null {
  return readDevStackRecords().find((record) => record.supervisorPid === child.pid) ?? null;
}

function portOf(record: DevStackRecord, name: string): number {
  const port = record.ports.find((candidate) => candidate.name === name)?.port;
  assert.ok(port, `The stack has no ${name} port.`);
  return port;
}

function readConnection(child: ChildProcess): string | null {
  const path = developmentRemoteConnectionPath({ ...process.env, OPENBOT_DEV_STACK_ID: String(child.pid) });
  return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
}

const sessions: AutomationSession[] = [];

async function openApp(record: DevStackRecord): Promise<Page> {
  const debugPort = portOf(record, "app-debug");
  const instance = await poll(
    "the app instance record",
    () => readDevInstanceRecords().find((candidate) => candidate.remoteDebuggingPort === debugPort) ?? null,
    STACK_START_MS,
  );
  const session = await poll(
    "the app window",
    () =>
      connectToDevApp(debugPort, logger, {
        expectedRendererPort: instance.rendererPort,
        ownerPid: instance.pid,
      }).catch(() => null),
    STACK_START_MS,
  );
  sessions.push(session);
  await session.page.waitForFunction(() => window.openbot?.servers !== undefined, undefined, { timeout: UI_WAIT_MS });
  return session.page;
}

async function shot(page: Page, name: string): Promise<string> {
  const path = resolve(OUT, name);
  await page.screenshot({ path });
  return path;
}

interface Check {
  name: string;
  passed: boolean;
  observed: string;
}

const checks: Check[] = [];

function record(name: string, observed: unknown, expected: unknown): void {
  checks.push({ name, passed: observed === expected, observed: String(observed) });
}

async function attempt(name: string, step: () => Promise<unknown>): Promise<boolean> {
  const outcome = await step().then(
    () => "done",
    (error: unknown) => (error instanceof Error ? (error.message.split("\n")[0] ?? error.name) : String(error)),
  );
  checks.push({ name, passed: outcome === "done", observed: outcome });
  return outcome === "done";
}

mkdirSync(OUT, { recursive: true });
freshProfile(PEER_INSTANCE_ID);
const share = startStack("share", { ...process.env, OPENBOT_DEV_INSTANCE_ID: HOST_INSTANCE_ID });
let peer: ChildProcess | null = null;
const screenshots: string[] = [];
try {
  const connectionText = await poll("the share connection file", () => readConnection(share), STACK_START_MS);
  const connection: ShareConnection = JSON.parse(connectionText);
  record("The share stack hands out an owner session", connection.role, "owner");
  const shareRecord = await poll("the share stack record", () => stackRecord(share), STACK_START_MS);

  peer = startStack("peer", {
    ...process.env,
    OPENBOT_DEV_INSTANCE_ID: PEER_INSTANCE_ID,
    OPENBOT_AUTH_API_URL: `http://127.0.0.1:${portOf(shareRecord, "api")}`,
    OPENBOT_DEV_PEER_CONNECTION: connectionText,
  });
  const peerStack = peer;
  const peerRecord = await poll("the peer stack record", () => stackRecord(peerStack), STACK_START_MS);
  const host = await openApp(shareRecord);
  const client = await openApp(peerRecord);
  await client.setViewportSize({ width: 1440, height: 900 });

  const ownerEmail = await host.evaluate(async () => {
    const state = await window.openbot.auth.getState();
    return state.status === "signed_in" ? state.user.email : null;
  });
  const peerEmail = await poll(
    "the peer account",
    () =>
      client.evaluate(async () => {
        const state = await window.openbot.auth.getState();
        return state.status === "signed_in" ? state.user.email : null;
      }),
    UI_WAIT_MS,
  );
  record("The peer signs in as the host owner", peerEmail, ownerEmail);

  const remote = await poll(
    "the shared server online on the peer",
    () =>
      client.evaluate(async (serverId) => {
        const servers = await window.openbot.servers.list();
        const row = servers.find((server) => server.id === serverId);
        return row?.state === "online" ? row : null;
      }, connection.serverId),
    UI_WAIT_MS,
  );
  record("The peer joins the shared server as its owner", remote.role, "owner");

  const throwaway = await host.evaluate(
    (name) =>
      window.openbot.agent.createAgent({
        name,
        description: "Disposable agent for the dev peer owner check",
        avatarSeed: "owner-dock-throwaway",
        avatarHue: null,
        initialMessage: "Hello.",
      }),
    THROWAWAY_AGENT,
  );
  await client.evaluate((serverId) => window.openbot.servers.select(serverId), connection.serverId);

  await attempt("The peer shows the agent dock", () =>
    client.locator(".agent-dock").first().waitFor({ state: "visible", timeout: 30_000 }),
  );
  screenshots.push(await shot(client, "peer-agent-dock.png"));

  const row = client.getByText(THROWAWAY_AGENT, { exact: true }).first();
  await row.waitFor({ state: "visible", timeout: UI_WAIT_MS });
  await row.click({ button: "right" });
  const deleted = await attempt("The peer deletes a host agent from the sidebar", async () => {
    await client.getByRole("menuitem", { name: "Delete agent" }).click({ timeout: 10_000 });
    screenshots.push(await shot(client, "peer-delete-confirm.png"));
    await client
      .getByRole("alertdialog")
      .or(client.getByRole("dialog"))
      .getByRole("button", { name: "Delete" })
      .click();
    await poll(
      "the host to drop the deleted agent",
      async () => {
        const agents: { id: string }[] = await host.evaluate(() => window.openbot.agent.listAgents());
        return agents.some((agent) => agent.id === throwaway.id) ? null : true;
      },
      UI_WAIT_MS,
    );
  });
  if (deleted) screenshots.push(await shot(client, "peer-after-delete.png"));
} finally {
  await Promise.all(sessions.map((session) => session.close().catch(() => undefined)));
  if (peer) stopStack(peer);
  stopStack(share);
}
for (const check of checks)
  logger.info(`${check.passed ? "PASS" : "FAIL"} ${check.name} (observed: ${check.observed})`);
logger.info(`Screenshots: ${screenshots.join(", ")}`);
assert.ok(
  checks.length > 0 && checks.every((check) => check.passed),
  `${checks.filter((check) => !check.passed).length} of ${checks.length} checks failed.`,
);
