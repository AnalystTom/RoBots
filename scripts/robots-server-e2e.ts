import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { chromium } from "playwright-core";
import { z } from "zod";
import {
  ROBOTS_SERVER_SERVICES,
  type RobotsServerConfig,
  readRobotsServerConfig,
  robotsServerUnitName,
  robotsServerUrls,
} from "./robots-server/config";
import {
  createOwnerConnection,
  listAccountHosts,
  type OwnerConnection,
  signInAccount,
  teamHeaders,
} from "./robots-server/owner-connection";

const RESTART_READY_MS = 300_000;
const AGENT_STOP_MS = 90_000;
const agentSchema = z.object({ id: z.string(), name: z.string() });
const agentListSchema = z.array(agentSchema);
const queueSchema = z.object({
  deliveries: z.array(z.object({ id: z.string(), status: z.string(), turnId: z.string().nullish() })),
});

let failures = 0;
async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const value = await run();
    process.stdout.write(`PASS ${name} (${Date.now() - started} ms)\n`);
    return value;
  } catch (error) {
    failures += 1;
    process.stdout.write(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}\n`);
    throw error;
  }
}

async function teamCall(connection: OwnerConnection, method: string, path: string, body?: unknown) {
  const response = await fetch(`${connection.apiUrl}${path}`, {
    method,
    headers: {
      ...teamHeaders(connection.sessionToken),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

async function listAgents(connection: OwnerConnection) {
  const reply = await teamCall(connection, "GET", TEAM_API_ROUTES.agents.all);
  assert.equal(reply.status, 200, `GET /v1/agents answered ${reply.status}.`);
  return agentListSchema.parse(reply.json);
}

async function createAgent(connection: OwnerConnection, name: string) {
  const reply = await teamCall(connection, "POST", TEAM_API_ROUTES.agents.all, {
    name,
    description: "Always-on server check. Deleted by the check.",
    avatarSeed: "robots-server-e2e",
    avatarHue: null,
    initialMessage: "Reply with OK.",
  });
  assert.equal(reply.status, 201, `POST /v1/agents answered ${reply.status}: ${JSON.stringify(reply.json)}`);
  return agentSchema.parse(reply.json);
}

async function createAgentOnReadyHost(connection: OwnerConnection, name: string) {
  const deadline = Date.now() + AGENT_STOP_MS;
  for (;;) {
    try {
      return await createAgent(connection, name);
    } catch (error) {
      if (Date.now() > deadline || !String(error).includes("answered 500")) throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 5_000));
    }
  }
}

async function deleteAgent(connection: OwnerConnection, agentId: string): Promise<void> {
  const deadline = Date.now() + AGENT_STOP_MS;
  for (;;) {
    const queue = await teamCall(connection, "GET", TEAM_API_ROUTES.agent.queue(agentId));
    for (const delivery of queue.status === 200 ? queueSchema.parse(queue.json).deliveries : []) {
      if (delivery.status === "queued") {
        await teamCall(connection, "POST", TEAM_API_ROUTES.agent.queueCancel(agentId), { deliveryId: delivery.id });
      }
      if ((delivery.status === "running" || delivery.status === "starting") && delivery.turnId) {
        await teamCall(connection, "POST", TEAM_API_ROUTES.agent.interrupt(agentId), { turnId: delivery.turnId });
      }
    }
    const reply = await teamCall(connection, "DELETE", TEAM_API_ROUTES.agent.one(agentId));
    if (reply.status >= 200 && reply.status < 300) return;
    if (reply.status !== 409 || Date.now() > deadline) {
      throw new Error(`DELETE /v1/agents/${agentId} answered ${reply.status}: ${JSON.stringify(reply.json)}`);
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_000));
  }
}

function unitStartedAt(service: string): string {
  return spawnSync("systemctl", ["--user", "show", service, "-p", "ActiveEnterTimestampMonotonic", "--value"], {
    encoding: "utf8",
  }).stdout.trim();
}

async function waitUntil(label: string, check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000));
  }
  throw new Error(`Timed out: ${label}.`);
}

function openWebSocket(url: string): Promise<string> {
  return new Promise((resolveOpen) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => resolveOpen("timeout"), 10_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      socket.close();
      resolveOpen("open");
    });
    socket.addEventListener("close", (event) => {
      clearTimeout(timer);
      resolveOpen(`closed ${event.code}`);
    });
  });
}

async function hostPhase(debugPort: number): Promise<string> {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  try {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().endsWith("/index.html"));
    assert.ok(page, "The host has no main window.");
    return z.object({ phase: z.string() }).parse(await page.evaluate("window.openbot.host.getStatus()")).phase;
  } finally {
    await browser.close();
  }
}

async function ok(url: string): Promise<boolean> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  return response.ok;
}

async function main(): Promise<void> {
  const skipRestart = process.argv.includes("--skip-restart");
  const config: RobotsServerConfig = readRobotsServerConfig();
  const urls = robotsServerUrls(config);
  process.stdout.write(`Account ${urls.account}\nHost    ${urls.host}\nSignal  ${urls.signal}\n`);

  await step("account service answers /health/live over the tailnet", async () => {
    assert.ok(await ok(`${urls.account}/health/live`));
  });
  await step("host Team API answers /v1/compatibility over the tailnet", async () => {
    assert.ok(await ok(`${urls.host}/v1/compatibility`));
  });
  await step("signal accepts a WebSocket over the tailnet", async () => {
    assert.equal(await openWebSocket(urls.signal), "open");
  });
  await step("the host is online on signal for WebRTC clients", async () => {
    assert.equal(await hostPhase(config.localPorts.hostDebug), "online");
  });
  const accountToken = await step(`${config.ownerEmail} signs in to the account service`, () =>
    signInAccount(urls.account, config.ownerEmail),
  );
  const connection = await step("the owner gets a Team API session through an account ticket", async () => {
    const created = await createOwnerConnection({ accountUrl: urls.account, hostUrl: urls.host, accountToken });
    assert.equal(created.role, "owner");
    return created;
  });
  const before = await step("the owner lists agents", () => listAgents(connection));
  const name = `Always-on check ${Date.now().toString(36)}`;
  const created = await step("the owner creates an agent", () => createAgentOnReadyHost(connection, name));
  await step("the new agent is in the list", async () => {
    assert.ok((await listAgents(connection)).some((agent) => agent.id === created.id));
    assert.equal((await listAgents(connection)).length, before.length + 1);
  });

  let deleted = false;
  try {
    if (!skipRestart) {
      const units = ROBOTS_SERVER_SERVICES.map(robotsServerUnitName);
      const startedBefore = units.map(unitStartedAt);
      await step(`systemctl --user restart ${units.join(" ")}`, async () => {
        const result = spawnSync("systemctl", ["--user", "restart", ...units], { encoding: "utf8" });
        assert.equal(result.status, 0, result.stderr);
        assert.ok(
          units.every((unit, index) => unitStartedAt(unit) !== startedBefore[index]),
          "A unit did not restart.",
        );
      });
      await step("the services answer again after the restart", () =>
        waitUntil(
          "account and host after restart",
          async () => (await ok(`${urls.account}/health/live`)) && (await ok(`${urls.host}/v1/compatibility`)),
          RESTART_READY_MS,
        ),
      );
      await step("the host is online on signal again", () =>
        waitUntil(
          "host online after restart",
          async () => (await hostPhase(config.localPorts.hostDebug)) === "online",
          RESTART_READY_MS,
        ),
      );
      await step("the account session and the server survive the restart", async () => {
        const hosts = await listAccountHosts(urls.account, accountToken);
        assert.equal(hosts.find((host) => host.hostId === connection.serverId)?.role, "owner");
      });
      await step("the owner Team API session and the agent survive the restart", () =>
        waitUntil(
          "agent list after restart",
          async () => (await listAgents(connection)).some((agent) => agent.id === created.id),
          RESTART_READY_MS,
        ),
      );
    }

    await step("the owner deletes the agent", () => deleteAgent(connection, created.id));
    await step("the agent is gone from the list", async () => {
      assert.ok(!(await listAgents(connection)).some((agent) => agent.id === created.id));
    });
    deleted = true;
  } finally {
    if (!deleted) await deleteAgent(connection, created.id).catch(() => undefined);
  }
  process.stdout.write(`\n${failures === 0 ? "All checks passed." : `${failures} checks failed.`}\n`);
}

main().catch(() => {
  process.exitCode = 1;
});
