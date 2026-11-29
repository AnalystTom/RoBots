import { strict as assert } from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createOpenBotLogger } from "@openbot/logging";
import { Schema } from "effect";
import { chromium } from "playwright-core";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { startLocalAuthApi } from "./e2e-local-auth-api";
import { ROOT, UPSTREAM_NAME } from "./robots-brand-overlay";

const logger = createOpenBotLogger("robots-brand-live-e2e");
const upstreamName = new RegExp(UPSTREAM_NAME, "i");
const MAIN_UI_HEADING = "Choose your language";
function isMainUi(visibleText: string): boolean {
  return visibleText.includes(MAIN_UI_HEADING);
}

const ARTIFACT_DIR = join(ROOT, ".openbot-build/robots-brand/live");
const ELECTRON = join(ROOT, "node_modules/electron/dist/electron");
const APP_ENTRY = join(ROOT, "out/main/start.js");
const DEADLINE_MS = 180_000;

const MainProbeSchema = Schema.Struct({
  windows: Schema.Array(Schema.Struct({ title: Schema.String, visible: Schema.Boolean })),
  appName: Schema.String,
  menuLabels: Schema.Array(Schema.String),
});
type MainProbe = typeof MainProbeSchema.Type;

const InspectorTargetsSchema = Schema.Array(
  Schema.Struct({
    type: Schema.optional(Schema.String),
    webSocketDebuggerUrl: Schema.optional(Schema.String),
  }),
);

const CdpMessageSchema = Schema.Struct({
  id: Schema.optional(Schema.Number),
  result: Schema.optional(
    Schema.Struct({
      result: Schema.optional(Schema.Struct({ value: Schema.optional(Schema.String) })),
      exceptionDetails: Schema.optional(
        Schema.Struct({
          text: Schema.optional(Schema.String),
          exception: Schema.optional(Schema.Struct({ description: Schema.optional(Schema.String) })),
        }),
      ),
    }),
  ),
});

const decodeMainProbe = Schema.decodeUnknownSync(Schema.fromJsonString(MainProbeSchema));
const decodeInspectorTargets = Schema.decodeUnknownSync(Schema.fromJsonString(InspectorTargetsSchema));
const decodeCdpMessage = Schema.decodeUnknownSync(Schema.fromJsonString(CdpMessageSchema));

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        address && typeof address === "object" ? resolve(address.port) : reject(new Error("no port")),
      );
    });
  });
}

async function waitFor<T>(label: string, read: () => Promise<T | undefined>): Promise<T> {
  const started = Date.now();
  let lastError: unknown;
  for (;;) {
    try {
      const value = await read();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > DEADLINE_MS)
      throw new Error(`Timed out waiting for ${label}: ${String(lastError ?? "no value")}`);
    await delay(1000);
  }
}

async function inspectorSocketUrl(port: number): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = decodeInspectorTargets(await response.text());
  const url = targets.find((target) => target.type === "node" && target.webSocketDebuggerUrl)?.webSocketDebuggerUrl;
  if (!url) throw new Error("no main-process inspector target yet");
  return url;
}

function evaluateInMain(socketUrl: string, expression: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 0, method: "Runtime.enable" })));
    socket.addEventListener("message", (event) => {
      const message = decodeCdpMessage(String(event.data));
      if (message.id === 0) {
        socket.send(
          JSON.stringify({
            id: 1,
            method: "Runtime.evaluate",
            params: { expression, returnByValue: true, awaitPromise: true },
          }),
        );
        return;
      }
      if (message.id !== 1) return;
      socket.close();
      const details = message.result?.exceptionDetails;
      if (details) {
        reject(new Error(details.exception?.description ?? details.text ?? "main evaluation failed"));
        return;
      }
      const value = message.result?.result?.value;
      if (value === undefined) {
        reject(new Error("main evaluation returned no value"));
        return;
      }
      resolve(value);
    });
    socket.addEventListener("error", () => reject(new Error("inspector socket error")));
  });
}

const MAIN_PROBE = `(() => {
  const electron = process.mainModule.require("electron");
  const labels = [];
  const collect = (menu) => {
    if (!menu) return;
    for (const item of menu.items) {
      if (item.label) labels.push(item.label);
      if (item.submenu) collect(item.submenu);
    }
  };
  collect(electron.Menu.getApplicationMenu());
  return JSON.stringify({
    windows: electron.BrowserWindow.getAllWindows().map((window) => ({
      title: window.getTitle(),
      visible: window.isVisible(),
    })),
    appName: electron.app.getName(),
    menuLabels: labels,
  });
})()`;

async function probeMain(socketUrl: string): Promise<MainProbe> {
  return decodeMainProbe(await evaluateInMain(socketUrl, MAIN_PROBE));
}

async function stopProcessGroup(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  process.kill(-child.pid, "SIGTERM");
  const stopped = await Promise.race([exited.then(() => true), delay(5000).then(() => false)]);
  if (!stopped) process.kill(-child.pid, "SIGKILL");
  await exited;
}

async function main(): Promise<void> {
  await mkdir(ARTIFACT_DIR, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), "robots-live-"));
  const home = join(profile, "home");
  const bin = join(profile, "bin");
  await mkdir(home);
  await mkdir(bin);
  const node = Bun.which("node");
  if (!node) throw new Error("Node is required for the local auth API.");
  await symlink(node, join(bin, "node"));
  await symlink(process.execPath, join(bin, "bun"));
  const env = {
    HOME: home,
    PATH: bin,
    LANG: "en_US.UTF-8",
    TZ: "UTC",
    CI: "1",
    E2E_TELEMETRY_DISABLED: "1",
  };
  const fake = await writeFakeCodex(join(profile, "fake-codex"), { deltaMs: 5, deltas: 8, corpus: "markdown" });
  const api = await startLocalAuthApi(ROOT, profile, env, "ignore");
  const cdpPort = await freePort();
  const inspectPort = await freePort();
  const child: ChildProcess = spawn(
    ELECTRON,
    [
      "--no-sandbox",
      "--ozone-platform=headless",
      "--disable-gpu",
      `--remote-debugging-port=${cdpPort}`,
      `--inspect=127.0.0.1:${inspectPort}`,
      APP_ENTRY,
    ],
    {
      cwd: ROOT,
      detached: true,
      env: {
        ...process.env,
        ...env,
        ...fake.environment,
        OPENBOT_AUTH_API_URL: api.origin,
        OPENBOT_MOBILE_AUTH_API_URL: api.origin,
        XDG_CONFIG_HOME: join(home, ".config"),
        XDG_DATA_HOME: join(home, ".local/share"),
        XDG_CACHE_HOME: join(home, ".cache"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  try {
    const socketUrl = await waitFor("main-process inspector", () => inspectorSocketUrl(inspectPort));
    const probe = await waitFor("the main RoBots window", async () => {
      const current = await probeMain(socketUrl);
      return current.windows.some((window) => window.title === "RoBots") ? current : undefined;
    });

    const hiddenBeforeShow = probe.windows.every((window) => !window.visible);
    await evaluateInMain(
      socketUrl,
      `(() => { process.mainModule.require("electron").BrowserWindow.getAllWindows().forEach((window) => window.show()); return "shown"; })()`,
    );

    const browser = await waitFor("renderer over CDP", () => chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`));
    const page = await waitFor("a rendered page", async () => {
      const pages = browser
        .contexts()
        .flatMap((context) => context.pages())
        .filter((item) => !item.url().startsWith("devtools://"));
      for (const candidate of pages) {
        const visibleText = await candidate.evaluate(() => document.body?.innerText ?? "").catch(() => "");
        if (isMainUi(visibleText)) return candidate;
      }
      return undefined;
    });
    await delay(2000);
    const visibleText = await page.evaluate(() => document.body.innerText);
    const screenshotPath = join(ARTIFACT_DIR, "main-window.png");
    await page.screenshot({ path: screenshotPath });
    const documentTitle = await page.title();

    const report = {
      electronExitCode: child.exitCode,
      windows: probe.windows,
      hiddenBeforeShow,
      appName: probe.appName,
      menuLabels: probe.menuLabels,
      documentTitle,
      visibleTextSample: visibleText.slice(0, 1500),
      visibleUpstreamMatches: visibleText.split("\n").filter((line) => upstreamName.test(line)),
      mainUiRendered: isMainUi(visibleText),
      screenshot: screenshotPath,
      stderrTail: stderr.slice(-2000),
    };
    await writeFile(join(ARTIFACT_DIR, "live-e2e.json"), `${JSON.stringify(report, null, 2)}\n`);

    assert.ok(probe.windows.length > 0, "The app must open a window.");
    for (const window of probe.windows) {
      assert.match(window.title, /RoBots/, "Every window title must say RoBots.");
      assert.doesNotMatch(window.title, upstreamName, `No window title may say ${UPSTREAM_NAME}.`);
    }
    assert.equal(probe.appName, "RoBots", "The app name must be RoBots.");
    assert.deepEqual(
      probe.menuLabels.filter((label) => upstreamName.test(label)),
      [],
      `No menu label may say ${UPSTREAM_NAME}.`,
    );
    assert.deepEqual(report.visibleUpstreamMatches, [], `No visible line may say ${UPSTREAM_NAME}.`);
    assert.ok(report.mainUiRendered, "The rendered page must show the onboarding heading, not the loading splash.");
    assert.match(visibleText, /RoBots/, "The rendered main UI must show the RoBots name.");

    await browser.close();
    logger.info(JSON.stringify(report, null, 2));
  } finally {
    await stopProcessGroup(child);
    api.stop();
    await api.exit;
    await rm(profile, { recursive: true, force: true });
  }
}

await main();
