import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ServerSummary } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import {
  TEAM_APP_VERSION_HEADER,
  TEAM_CAPABILITIES_HEADER,
  TEAM_PROTOCOL_V8,
  TEAM_PROTOCOL_VERSION_HEADER,
  teamCapabilitiesForProtocol,
} from "@openbot/contracts/team-protocol";
import { plugin } from "bun";
import { Effect } from "effect";
import type { AgentBrowserHost } from "../src/backend/agent/turn-lifecycle";
import { AgentService } from "../src/backend/agent-service";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { MailboxStore } from "../src/backend/mailbox-store";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { SidebarLayoutStore } from "../src/backend/sidebar-layout-store";
import type { TeamApiBrowser } from "../src/main/team-api/dependencies";

const OUT = resolve(import.meta.dirname, "../.openbot-build/remote-event-silence-e2e");
const APP_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const HEALTHY_WATCH_MS = 50_000;
const RECOVERY_DEADLINE_MS = 150_000;
const STEP_DEADLINE_MS = 180_000;
const CASES = ["healthy", "silent"] as const;
const FREEZES = ["both", "from-host"] as const;
type Case = (typeof CASES)[number];
type Freeze = (typeof FREEZES)[number];

function argument<T extends string>(name: string, allowed: readonly T[]): T | null {
  const value = process.argv.find((candidate) => candidate.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (value === undefined) return null;
  const match = allowed.find((candidate) => candidate === value);
  assert.ok(match, `--${name} must be one of ${allowed.join(", ")}.`);
  return match;
}

const onlyCase: Case | null = argument("case", CASES);
const freezeMode: Freeze = argument("freeze", FREEZES) ?? "both";
const runs = (name: Case) => onlyCase === null || onlyCase === name;
const observations: string[] = [];

delete process.env.ELECTRON_RENDERER_URL;

plugin({
  name: "remote-event-silence-electron-boundary",
  setup(build) {
    class Inert {}
    build.module("electron", () => ({
      loader: "object",
      exports: {
        app: { getPath: () => tmpdir(), getVersion: () => APP_VERSION, isPackaged: false, on: () => undefined },
        BrowserWindow: Object.assign(class extends Inert {}, { getAllWindows: () => [] }),
        MessageChannelMain: class extends Inert {},
        Notification: Object.assign(class extends Inert {}, { isSupported: () => false }),
        clipboard: {},
        desktopCapturer: {},
        dialog: {},
        ipcMain: { handle: () => undefined, removeHandler: () => undefined, on: () => undefined },
        nativeImage: {},
        net: {},
        powerMonitor: { on: () => undefined },
        safeStorage: { isEncryptionAvailable: () => false },
        screen: { getAllDisplays: () => [] },
        session: {},
        shell: { openExternal: async () => undefined },
        systemPreferences: {},
        webContents: { getAllWebContents: () => [] },
      },
    }));
  },
});
const { RemoteServerManager } = await import("../src/main/remote-server-manager");
const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");

interface Step {
  name: string;
  passed: boolean;
  detail?: unknown;
  error?: string;
}

const report: { passed: boolean; unverified: string[]; steps: Step[] } = {
  passed: false,
  unverified: [
    "A real Mac going to sleep. The proxy stands in for it: it keeps the connection open and stops passing bytes both ways.",
    "Servers on the WebRTC transport. They reconnect through a different path.",
  ],
  steps: [],
};

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  process.stdout.write(`- ${name}\n`);
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error(`No result within ${STEP_DEADLINE_MS} ms.`)), STEP_DEADLINE_MS);
      }),
    ]);
    report.steps.push({ name, passed: true, detail: value });
    return value;
  } catch (error) {
    report.steps.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    clearTimeout(deadline);
  }
}

interface ProxiedConnection {
  openedAt: number;
  webSocket: boolean;
  frozen: Freeze | null;
  client: Socket;
  upstream: Socket;
}

function startFreezableProxy(targetPort: number): Promise<{
  server: Server;
  port: number;
  connections: ProxiedConnection[];
  freeze: (mode: Freeze) => number;
}> {
  const connections: ProxiedConnection[] = [];
  const server = createServer((client) => {
    const upstream = new Socket();
    const connection: ProxiedConnection = { openedAt: Date.now(), webSocket: false, frozen: null, client, upstream };
    connections.push(connection);
    upstream.connect(targetPort, "127.0.0.1");
    client.on("data", (chunk: Buffer) => {
      if (connection.frozen === "both") return;
      if (!connection.webSocket && /^upgrade:\s*websocket/imu.test(chunk.toString("latin1")))
        connection.webSocket = true;
      upstream.write(chunk);
    });
    upstream.on("data", (chunk: Buffer) => {
      if (connection.frozen === null) client.write(chunk);
    });
    const end = () => {
      if (connection.frozen !== null) return;
      client.destroy();
      upstream.destroy();
    };
    client.on("close", end);
    upstream.on("close", end);
    client.on("error", () => undefined);
    upstream.on("error", () => undefined);
  });
  return new Promise((resolveProxy) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      resolveProxy({
        server,
        port: address.port,
        connections,
        freeze: (mode) => {
          let frozen = 0;
          for (const connection of connections) {
            if (connection.client.destroyed || connection.frozen !== null) continue;
            connection.frozen = mode;
            frozen += 1;
          }
          return frozen;
        },
      });
    });
  });
}

const liveWebSockets = (connections: ProxiedConnection[]) =>
  connections.filter(
    (connection) => connection.webSocket && connection.frozen === null && !connection.client.destroyed,
  );

async function waitFor<T>(label: string, deadlineMs: number, read: () => T | null): Promise<T> {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    const value = read();
    if (value !== null) return value;
    await Bun.sleep(250);
  }
  throw new Error(`${label} did not happen within ${deadlineMs} ms.`);
}

const root = await mkdtemp(join(tmpdir(), "openbot-event-silence-"));
const hostData = join(root, "host");
const clientData = join(root, "client");
mkdirSync(clientData, { recursive: true });
const unused = () => Effect.die(new Error("Not used by this check."));
const agentBrowser: AgentBrowserHost = {
  listTabs: () => [],
  toolCanUseTab: () => false,
  beginTakeover: unused,
  endTakeover: () => {},
  userControlTabFor: () => null,
  awaitUserControlRelease: unused,
  resolveUploadTarget: unused,
  handleDynamicTool: unused,
  onChanged: () => () => {},
  onControlChanged: () => () => {},
  onDocumentChanged: () => () => {},
  clearControls: () => {},
  endControl: () => {},
  close: () => Effect.void,
  clearAgentSession: () => Effect.void,
  shareTab: () => undefined,
  unshareThread: () => undefined,
  agentTab: () => null,
};
const teamBrowser: TeamApiBrowser = {
  listTabs: () => [],
  getControlState: () => ({ sessions: [] }),
  open: unused,
  activate: unused,
  navigate: unused,
  reload: unused,
  stop: unused,
  answerPermission: unused,
  takeUserControl: unused,
  startTeach: unused,
  stopTeach: () => [],
  releaseUserControl: () => {},
  releaseUserControlHeldBy: () => {},
  releaseUserControlRefused: () => {},
  close: unused,
  capturePreview: unused,
  setVisible: unused,
  getDisplayState: () => ({ tabs: [], activeTabId: null }),
  loadUrl: unused,
  isPrivate: () => false,
  startView: unused,
  dispatchViewInput: unused,
  copyViewSelection: unused,
  answerViewDialog: unused,
  importSignIn: unused,
  answerHttpSignIn: unused,
};
const cipher = {
  encrypt: (value: string) => Buffer.from(value, "utf8"),
  decrypt: (value: Buffer) => value.toString("utf8"),
};
const centralAccount = { createTeamAuthTicket: unused, getEmail: () => "e2e@example.invalid" };

const database = new OpenBotDatabase(hostData);
const agentStore = new AgentStore(hostData, join(root, "home"), database);
const mailbox = new MailboxStore(hostData, agentStore.sharedRoot, agentStore.database);
const sidebar = new SidebarLayoutStore(join(hostData, "sidebar-layout.json"));
const team = new TeamStore(join(hostData, "openbot-team-server-v2.json"));
const manager = new RemoteServerManager(join(clientData, "remote-servers.json"), cipher, centralAccount, {
  appVersion: APP_VERSION,
});
let agents: AgentService | undefined;
let host: InstanceType<typeof TeamApiServer> | undefined;
let proxy: Awaited<ReturnType<typeof startFreezableProxy>> | undefined;

function serverState(serverId: string): ServerSummary["state"] | null {
  return manager.list().find((server) => server.id === serverId)?.state ?? null;
}

try {
  const setup = await step("Start a real host, a proxy in front of it, and the app's connection manager", async () => {
    await runCauseEffect(sidebar.initialize());
    await runCauseEffect(agentStore.initialize());
    await runCauseEffect(mailbox.initialize());
    await runCauseEffect(team.initialize());
    await runCauseEffect(team.configure("Silence E2E Host", OWNER.username, OWNER.password));
    agents = new AgentService({ store: agentStore, mailbox, browser: agentBrowser, sidebarLayout: sidebar });
    host = new TeamApiServer({
      store: team,
      agents,
      mailbox,
      browser: teamBrowser,
      sidebarLayout: sidebar,
      appVersion: APP_VERSION,
    });
    const hostPort = await Effect.runPromise(host.start());
    proxy = await startFreezableProxy(hostPort);
    const login = await fetch(`http://127.0.0.1:${hostPort}${TEAM_API_ROUTES.auth.login}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V8),
        [TEAM_APP_VERSION_HEADER]: APP_VERSION,
        [TEAM_CAPABILITIES_HEADER]: teamCapabilitiesForProtocol(TEAM_PROTOCOL_V8).join(","),
      },
      body: JSON.stringify(OWNER),
    });
    const body = await login.json();
    assert.equal(login.status, 200, `Login failed: ${JSON.stringify(body)}`);
    assert.ok(isDynamicRecord(body) && typeof body.sessionToken === "string");
    const identity = team.getIdentity();
    assert.ok(identity, "The host has no identity.");
    await runCauseEffect(manager.initialize());
    await runCauseEffect(manager.startEventConnections());
    await runCauseEffect(
      manager.connectDevelopmentServer({
        serverId: identity.serverId,
        serverName: identity.serverName,
        apiUrl: `http://127.0.0.1:${proxy.port}`,
        fingerprint: identity.fingerprint,
        publicKey: identity.publicKey,
        username: OWNER.username,
        sessionToken: body.sessionToken,
        role: "owner",
      }),
    );
    const connections = proxy.connections;
    await waitFor("The first live link", 15_000, () =>
      liveWebSockets(connections).length === 1 && serverState(identity.serverId) === "online" ? true : null,
    );
    return { serverId: identity.serverId, hostPort, proxyPort: proxy.port };
  });
  const connections = proxy?.connections ?? [];

  if (runs("healthy"))
    await step("Control: a healthy link stays up and is not redialled", async () => {
      const before = connections.filter((connection) => connection.webSocket).length;
      const watchUntil = Date.now() + HEALTHY_WATCH_MS;
      let offlineSeen = 0;
      while (Date.now() < watchUntil) {
        if (serverState(setup.serverId) !== "online") offlineSeen += 1;
        await Bun.sleep(500);
      }
      const after = connections.filter((connection) => connection.webSocket).length;
      assert.equal(after, before, "The app opened a new live link while the old one was healthy.");
      assert.equal(offlineSeen, 0, "The server left the online state while the link was healthy.");
      observations.push(`healthy: ${after - before} new links in ${HEALTHY_WATCH_MS / 1_000} s, stayed online`);
      return { watchedSeconds: HEALTHY_WATCH_MS / 1_000, liveLinksOpened: after - before, offlineSamples: offlineSeen };
    });

  if (runs("silent"))
    await step("A link that goes silent without closing is dropped and redialled", async () => {
      const frozenAt = Date.now();
      const frozen = proxy?.freeze(freezeMode) ?? 0;
      assert.ok(frozen >= 1, "Nothing was frozen.");
      const fresh = await waitFor(
        "A new live link after the old one went silent",
        RECOVERY_DEADLINE_MS,
        () => liveWebSockets(connections).find((connection) => connection.openedAt > frozenAt) ?? null,
      );
      await waitFor("The server is online again", 15_000, () =>
        serverState(setup.serverId) === "online" ? true : null,
      );
      observations.push(
        `silent (${freezeMode}): new link after ${Math.round((fresh.openedAt - frozenAt) / 1_000)} s, back online`,
      );
      return {
        freeze: freezeMode,
        frozenConnections: frozen,
        secondsToNewLink: Math.round((fresh.openedAt - frozenAt) / 1_000),
        state: serverState(setup.serverId),
      };
    });

  report.passed = true;
} catch {
  process.exitCode = 1;
} finally {
  await runCauseEffect(manager.stop()).catch(() => undefined);
  for (const connection of proxy?.connections ?? []) {
    connection.client.destroy();
    connection.upstream.destroy();
  }
  proxy?.server.close();
  if (host) await Effect.runPromise(host.stop()).catch(() => undefined);
  if (agents) await runCauseEffect(agents.stop()).catch(() => undefined);
  database.close();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
  const failed = report.steps.find((candidate) => !candidate.passed);
  process.stdout.write(`${failed ? `failed: ${failed.error}` : observations.join("; ")}\n`);
}
