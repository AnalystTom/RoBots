import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { DEVELOPMENT_CODE_KEY_HEADER } from "@openbot/contracts/development-sign-in";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { chromium } from "playwright-core";
import { z } from "zod";
import { devRuntimeDirectory } from "../src/main/development-runtime-directory";
import { runDevRemoteCheck } from "./dev-remote-e2e";
import {
  DEFAULT_ROBOTS_SERVER_CONFIG,
  DEVELOPMENT_CODE_KEY,
  ensureRobotsServerIdentity,
  ROBOTS_SERVER_REPO_ROOT,
  ROBOTS_SERVER_SERVICES,
  type RobotsServerConfig,
  type RobotsServerService,
  readRobotsServerConfig,
  robotsServerUnitName,
  robotsServerUrls,
  writeRobotsServerConfig,
} from "./robots-server/config";
import {
  createOwnerConnection,
  listAccountHosts,
  type OwnerConnection,
  readServerIdentity,
  signInWithPassword,
  teamHeaders,
} from "./robots-server/owner-connection";
import {
  localRobotsServerUrls,
  moveServerOwnership,
  ownerSignInOnServer,
  retryUntil,
  waitForOwnerConnection,
} from "./robots-server/owner-migration";
import { ROBOTS_SERVER_BUILD_DIRECTORY } from "./robots-server/services";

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

const errorSchema = z.object({ error: z.object({ code: z.string() }) });
const methodsSchema = z.object({ robotsAccount: z.boolean() });

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  const json = text ? z.unknown().parse(JSON.parse(text)) : null;
  return { status: response.status, json, code: errorSchema.safeParse(json).data?.error.code ?? "none" };
}

async function startEmailCode(accountUrl: string, email: string, key?: string) {
  const reply = await postJson(
    `${accountUrl}/v1/auth/email/start`,
    { email },
    { "Idempotency-Key": crypto.randomUUID(), ...(key ? { [DEVELOPMENT_CODE_KEY_HEADER]: key } : {}) },
  );
  const developmentCode = z.object({ developmentCode: z.string() }).safeParse(reply.json).data?.developmentCode;
  return { status: reply.status, revealed: developmentCode !== undefined };
}

function probeEmail(): string {
  return `robots-server-probe-${randomBytes(4).toString("hex")}@example.com`;
}

async function checkSignInRules(input: {
  label: string;
  accountUrl: string;
  ownerEmail: string;
  strangerEmail: string;
  strangerPassword: string;
  wrongPassword: string;
}) {
  await step(`${input.label}: the methods endpoint offers RoBots sign-in`, async () => {
    const response = await fetch(`${input.accountUrl}/v1/auth/methods`, { signal: AbortSignal.timeout(10_000) });
    assert.equal(methodsSchema.parse(await response.json()).robotsAccount, true);
  });
  await step(`${input.label}: a caller without the server key gets no sign-in code`, async () => {
    const reply = await startEmailCode(input.accountUrl, probeEmail());
    assert.equal(reply.status, 200);
    assert.equal(reply.revealed, false, "The account service revealed a sign-in code.");
  });
  await step(`${input.label}: a caller with a wrong server key gets no sign-in code`, async () => {
    const reply = await startEmailCode(input.accountUrl, probeEmail(), randomBytes(32).toString("hex"));
    assert.equal(reply.status, 200);
    assert.equal(reply.revealed, false, "The account service revealed a sign-in code.");
  });
  await step(`${input.label}: a wrong owner password answers 401`, async () => {
    const reply = await postJson(`${input.accountUrl}/v1/auth/robots/sign-in`, {
      email: input.ownerEmail,
      password: input.wrongPassword,
    });
    assert.equal(`${reply.status} ${reply.code}`, "401 robots_account_invalid_credentials");
  });
  await step(`${input.label}: a RoBots account that is not the owner answers 403`, async () => {
    const reply = await postJson(`${input.accountUrl}/v1/auth/robots/sign-in`, {
      email: input.strangerEmail,
      password: input.strangerPassword,
    });
    assert.equal(`${reply.status} ${reply.code}`, "403 robots_account_not_allowed");
  });
}

async function createAndDeleteAgent(connection: OwnerConnection) {
  const before = await step("the owner lists agents", () => listAgents(connection));
  const name = `Always-on check ${Date.now().toString(36)}`;
  const created = await step("the owner creates an agent", () => createAgentOnReadyHost(connection, name));
  try {
    await step("the new agent is in the list", async () => {
      const agents = await listAgents(connection);
      assert.ok(agents.some((agent) => agent.id === created.id));
      assert.equal(agents.length, before.length + 1);
    });
  } finally {
    await step("the owner deletes the agent", () => deleteAgent(connection, created.id));
  }
  await step("the agent is gone from the list", async () => {
    assert.ok(!(await listAgents(connection)).some((agent) => agent.id === created.id));
  });
}

const DEV_REMOTE_INSTANCE_ID = "47314";

async function checkDevRemoteClient(input: {
  work: string;
  run: string;
  local: { account: string; host: string };
  signalPort: number;
  owner: { email: string; password: string };
  expectedAgent: string;
}) {
  const serverHost = `robots-server-e2e-${input.run}.invalid.ts.net`;
  const passwordFile = join(input.work, "owner-password");
  writeFileSync(passwordFile, input.owner.password, { mode: 0o600 });
  const tokenCache = join(devRuntimeDirectory(), "remote-servers", `${serverHost}.account-token`);
  const devRemoteArgs = [
    `--server=${serverHost}`,
    `--email=${input.owner.email}`,
    `--password-file=${passwordFile}`,
    `--account-url=${input.local.account}`,
    `--host-url=${input.local.host}`,
    `--signal-url=wss://127.0.0.1:${input.signalPort}/v1/signal`,
  ];
  const clientRun = async (label: string, keepProfile: boolean) => {
    const result = await runDevRemoteCheck({
      devRemoteArgs,
      expectedAgents: [input.expectedAgent],
      instanceId: DEV_REMOTE_INSTANCE_ID,
      keepProfile,
      outputDirectory: join(input.work, `dev-remote-${label}`),
    });
    for (const check of result.checks) {
      await step(`dev:remote ${label}: ${check.name}`, async () =>
        assert.ok(check.passed, `observed ${check.observed}`),
      ).catch(() => undefined);
    }
    assert.ok(
      result.checks.every((check) => check.passed),
      `dev:remote ${label} failed. Client log: ${result.logPath}`,
    );
    return result;
  };
  try {
    await clientRun("fresh profile", false);
    await step("the stored client session is ended on the account service", async () => {
      const token = readFileSync(tokenCache, "utf8").trim();
      const reply = await postJson(`${input.local.account}/v1/auth/logout`, {}, { Authorization: `Bearer ${token}` });
      assert.ok(reply.status >= 200 && reply.status < 300, `logout answered ${reply.status}`);
    });
    await clientRun("stale stored session", true);
  } finally {
    rmSync(tokenCache, { force: true });
    rmSync(passwordFile, { force: true });
  }
}

const children = new Map<string, ChildProcess>();
const childOutput: string[] = [];

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return fail(new Error("No free port."));
      server.close(() => done(address.port));
    });
  });
}

function startChild(name: string, args: string[], env: NodeJS.ProcessEnv, ready?: string): Promise<void> {
  const child = spawn(process.execPath, args, {
    cwd: ROBOTS_SERVER_REPO_ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  children.set(name, child);
  let output = "";
  return new Promise((done, fail) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      childOutput.push(chunk.toString());
      if (ready && output.includes(ready)) done();
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.once("exit", (code) => fail(new Error(`${name} stopped with ${String(code)}.\n${output.slice(-2000)}`)));
    if (!ready) done();
  });
}

function stopChild(name: string): Promise<void> {
  const child = children.get(name);
  children.delete(name);
  if (!child || child.exitCode !== null || child.pid === undefined) return Promise.resolve();
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  process.kill(-child.pid, "SIGTERM");
  return exited;
}

function serviceArgs(service: RobotsServerService, dataDir: string): string[] {
  return [join(ROBOTS_SERVER_REPO_ROOT, "scripts", "robots-server", "cli.ts"), "run", service, `--data-dir=${dataDir}`];
}

async function isolated(): Promise<void> {
  const work = resolve(ROBOTS_SERVER_REPO_ROOT, ".openbot-build", "robots-server-e2e");
  rmSync(work, { recursive: true, force: true });
  const dataDir = join(work, "data");
  const home = join(work, "home");
  mkdirSync(home, { recursive: true });
  const run = randomBytes(4).toString("hex");
  const firstOwner = `robots-server-${run}-first@example.com`;
  const owner = { email: `robots-server-${run}-owner@example.com`, password: `pw-${randomBytes(12).toString("hex")}` };
  const stranger = {
    email: `robots-server-${run}-stranger@example.com`,
    password: `pw-${randomBytes(12).toString("hex")}`,
  };
  const wrongPassword = `pw-${randomBytes(12).toString("hex")}`;

  if (!process.argv.includes("--reuse-build")) {
    await step(`build the host into ${ROBOTS_SERVER_BUILD_DIRECTORY}/`, async () => {
      const result = spawnSync(
        join(ROBOTS_SERVER_REPO_ROOT, "node_modules", ".bin", "electron-vite"),
        ["build", "--outDir", ROBOTS_SERVER_BUILD_DIRECTORY],
        { cwd: ROBOTS_SERVER_REPO_ROOT, encoding: "utf8" },
      );
      assert.equal(result.status, 0, (result.stderr || result.stdout).slice(-2000));
    });
  }

  const fixturePort = await freePort();
  await step("a throwaway RoBots account service starts with the owner and a stranger", () =>
    startChild(
      "robots-account",
      [
        join(ROBOTS_SERVER_REPO_ROOT, "apps", "auth-api", "scripts", "robots-account-server.ts"),
        join(work, "robots-account.sqlite"),
        String(fixturePort),
        JSON.stringify([
          { ...owner, name: "Owner", emailVerified: true },
          { ...stranger, name: "Stranger", emailVerified: true },
        ]),
      ],
      process.env,
      "robots-account ready",
    ),
  );

  const config: RobotsServerConfig = {
    ...DEFAULT_ROBOTS_SERVER_CONFIG,
    publish: "loopback",
    repoRoot: ROBOTS_SERVER_REPO_ROOT,
    dataDir,
    tailnetHost: "robots-server-e2e.invalid.ts.net",
    ownerEmail: firstOwner,
    allowedEmails: [],
    robotsAccountUrl: `http://127.0.0.1:${fixturePort}`,
    localPorts: {
      account: await freePort(),
      signal: await freePort(),
      signalHealth: await freePort(),
      teamApi: await freePort(),
      hostDebug: await freePort(),
    },
    tailnetPorts: { ...DEFAULT_ROBOTS_SERVER_CONFIG.tailnetPorts },
  };
  writeRobotsServerConfig(config);
  const identity = ensureRobotsServerIdentity(dataDir);
  const key = identity[DEVELOPMENT_CODE_KEY] ?? "";
  const local = localRobotsServerUrls(config);
  const hostEnvironment = { ...process.env, HOME: home };
  const startService = (service: RobotsServerService) =>
    startChild(service, serviceArgs(service, dataDir), service === "host" ? hostEnvironment : process.env);

  await step("the account service, signal and host start on loopback ports", async () => {
    await startService("account");
    await startService("signal");
    await startService("host");
    await retryUntil("the host Team API", () => readServerIdentity(local.host), 300_000);
  });

  const firstToken = await step("the first owner signs in with the server key on loopback", () =>
    ownerSignInOnServer(config, identity, firstOwner),
  );
  const firstConnection = await step("the first owner is the host owner", () =>
    waitForOwnerConnection(config, firstToken),
  );
  const kept = await step("the first owner creates an agent that must survive the owner change", () =>
    createAgentOnReadyHost(firstConnection, `Kept ${run}`),
  );

  const ownedConfig: RobotsServerConfig = { ...config, ownerEmail: owner.email };
  writeRobotsServerConfig(ownedConfig);
  await step("the server moves to the configured owner", async () => {
    await stopChild("account");
    await stopChild("host");
    await startService("account");
    await startService("host");
    const moved = await moveServerOwnership({
      config: ownedConfig,
      identity,
      previousOwnerEmail: firstOwner,
      restartHost: async () => {
        await stopChild("host");
        await startService("host");
      },
    });
    assert.equal(moved, "moved");
  });

  await checkSignInRules({
    label: "loopback",
    accountUrl: local.account,
    ownerEmail: owner.email,
    strangerEmail: stranger.email,
    strangerPassword: stranger.password,
    wrongPassword,
  });
  await step("only the server key reveals a sign-in code", async () => {
    assert.equal((await startEmailCode(local.account, probeEmail(), key)).revealed, true);
  });

  const ownerToken = await step("the owner signs in with the RoBots email and password", () =>
    signInWithPassword(local.account, owner.email, owner.password),
  );
  const connection = await step("the owner gets an owner Team API session", async () => {
    const created = await createOwnerConnection({
      accountUrl: local.account,
      hostUrl: local.host,
      accountToken: ownerToken,
    });
    assert.equal(created.role, "owner");
    assert.equal(created.username, owner.email);
    return created;
  });
  await step("the agent from before the owner change is still there", async () => {
    assert.ok((await listAgents(connection)).some((agent) => agent.id === kept.id));
  });
  await createAndDeleteAgent(connection);
  await checkDevRemoteClient({
    work,
    run,
    local,
    signalPort: config.localPorts.signal,
    owner,
    expectedAgent: `Kept ${run}`,
  });
  await step("the owner deletes the kept agent", () => deleteAgent(connection, kept.id));
  await step("no password appears in any service output", async () => {
    const output = childOutput.join("");
    for (const secret of [owner.password, stranger.password, wrongPassword, key]) assert.ok(!output.includes(secret));
  });
}

async function live(): Promise<void> {
  const restart = process.argv.includes("--restart");
  const config: RobotsServerConfig = readRobotsServerConfig();
  const identity = ensureRobotsServerIdentity(config.dataDir);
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
  await checkSignInRules({
    label: "tailnet",
    accountUrl: urls.account,
    ownerEmail: config.ownerEmail,
    strangerEmail: `robots-server-stranger-${randomBytes(4).toString("hex")}@example.com`,
    strangerPassword: `pw-${randomBytes(12).toString("hex")}`,
    wrongPassword: `pw-${randomBytes(12).toString("hex")}`,
  });
  const accountToken = await step("the owner signs in with the server key on loopback", () =>
    ownerSignInOnServer(config, identity, config.ownerEmail),
  );
  const connection = await step("the owner gets an owner Team API session over the tailnet", async () => {
    const created = await createOwnerConnection({
      accountUrl: urls.localAccount,
      hostUrl: urls.host,
      accountToken,
    });
    assert.equal(created.role, "owner");
    return created;
  });
  await step("the agents are listed", async () => {
    const agents = await listAgents(connection);
    process.stdout.write(`  ${agents.length} agents: ${agents.map((agent) => agent.name).join(", ")}\n`);
  });
  if (process.argv.includes("--agent-roundtrip")) await createAndDeleteAgent(connection);
  if (restart) {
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
    await step("the account session and the server survive the restart", async () => {
      const hosts = await listAccountHosts(urls.localAccount, accountToken);
      assert.equal(hosts.find((host) => host.hostId === connection.serverId)?.role, "owner");
    });
  }
}

async function main(): Promise<void> {
  try {
    if (process.argv.includes("--live")) await live();
    else await isolated();
  } finally {
    await Promise.all([...children.keys()].map(stopChild));
    if (childOutput.length > 0) {
      const log = resolve(ROBOTS_SERVER_REPO_ROOT, ".openbot-build", "robots-server-e2e-services.log");
      writeFileSync(log, childOutput.join(""));
      process.stdout.write(`Service output: ${log}\n`);
    }
  }
  process.stdout.write(`\n${failures === 0 ? "All checks passed." : `${failures} checks failed.`}\n`);
}

main().catch((error: unknown) => {
  process.stdout.write(`ERROR ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
