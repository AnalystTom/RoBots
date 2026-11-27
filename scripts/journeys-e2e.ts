import { type SpawnOptions, spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { chromium } from "playwright-core";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { devBrowserPages, verifyBrowserOwnership } from "./dev-automation/cdp-client";
import { createDevelopmentDefaults } from "./development-secrets";
import { createRoutine, firstChat } from "./e2e-desktop-journeys";
import { resolvePackageBin } from "./package-bin";

const root = fileURLToPath(new URL("../", import.meta.url));
const suite = join(root, "scripts/e2e");
const record = process.argv.includes("--record");
const webOnly = record || process.argv.includes("--web-only");
const desktopOnly = process.argv.includes("--desktop-only");
const output = resolve(process.env.OPENBOT_E2E_OUTPUT ?? join(root, ".openbot-build/e2e-journeys"));

function start(command: string, args: string[], options: SpawnOptions) {
  const child = spawn(command, args, { stdio: "inherit", ...options });
  const exit = new Promise<number>((resolveExit, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolveExit(code ?? 1));
  });
  return { child, exit };
}

async function ready(
  url: string,
  processExit: Promise<number>,
  validate = async (response: Response) => {
    await response.arrayBuffer();
    return true;
  },
) {
  const stopPolling = new AbortController();
  const deadline = AbortSignal.timeout(180_000);
  const signal = AbortSignal.any([stopPolling.signal, deadline]);
  const poll = async () => {
    while (!signal.aborted) {
      const response = await fetch(url, { signal }).catch(() => null);
      if (response?.ok && (await validate(response))) return;
      if (response && !response.bodyUsed) await response.body?.cancel();
      await delay(250, undefined, { signal }).catch(() => undefined);
    }
    throw new Error(`Timed out waiting for ${url}.`);
  };
  try {
    await Promise.race([
      poll(),
      processExit.then((code) => {
        throw new Error(`The local service exited with status ${code} before ${url} was ready.`);
      }),
    ]);
  } finally {
    stopPolling.abort();
  }
}

function availablePort(): number {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = listener.port;
  listener.stop();
  return port;
}

function isMainWindow(url: string): boolean {
  return url.startsWith("openbot-app://app/index.html");
}

async function hasMainWindow(response: Response): Promise<boolean> {
  const targets = await response.json();
  return (
    Array.isArray(targets) &&
    targets.some((target) => {
      return isDynamicRecord(target) && typeof target.url === "string" && isMainWindow(target.url);
    })
  );
}

async function runDesktop(profile: string, origin: string, env: NodeJS.ProcessEnv): Promise<void> {
  const fake = await writeFakeCodex(join(profile, "fake-codex"), { deltaMs: 5, deltas: 8, corpus: "markdown" });
  const port = availablePort();
  const endpoint = `http://127.0.0.1:${port}`;
  const electron = join(root, "node_modules/electron");
  const executable = (await readFile(join(electron, "path.txt"), "utf8")).trim();
  const desktop = start(
    join(electron, "dist", executable),
    ["--ozone-platform=headless", "--disable-gpu", `--user-data-dir=${join(profile, "desktop")}`, root],
    {
      cwd: root,
      env: {
        ...env,
        ...fake.environment,
        SHELL: "/bin/false",
        OPENBOT_APP_VARIANT: "preview",
        OPENBOT_AUTH_API_URL: origin,
        OPENBOT_DEV_PROFILE: "app",
        OPENBOT_DEV_REMOTE_DEBUGGING_PORT: String(port),
        OPENBOT_DEV_WINDOW_FOCUS: "background",
      },
    },
  );
  const stop = () => desktop.child.kill("SIGTERM");
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const passed: string[] = [];
  try {
    await ready(`${endpoint}/json/list`, desktop.exit, hasMainWindow);
    const browser = await chromium.connectOverCDP(endpoint);
    try {
      if (!desktop.child.pid || !(await verifyBrowserOwnership(browser, desktop.child.pid))) {
        throw new Error("The CDP endpoint does not belong to the Electron process for this run.");
      }
      const page = devBrowserPages(browser).find((candidate) => isMainWindow(candidate.url()));
      if (!page) throw new Error("Playwright did not attach to the Electron main window.");
      process.stdout.write("Playwright attached to the Electron main window.\n");
      page.setDefaultTimeout(45_000);
      await firstChat(page);
      passed.push("desktop onboarding and first agent chat");
      await createRoutine(page);
      passed.push("desktop creates a routine");
    } finally {
      await browser.close();
    }
  } finally {
    stop();
    await desktop.exit;
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await writeFile(join(output, "desktop.json"), JSON.stringify({ passed, total: 2 }, null, 2));
    process.stdout.write(`Desktop journeys: ${passed.length}/2 passed\n`);
  }
}

async function main() {
  if (record && process.env.CI) throw new Error("Recording is available only for local runs.");
  const node = Bun.which("node");
  if (!node) throw new Error("Node 24 is required for e2e.");
  const profile = await mkdtemp(join(tmpdir(), "openbot-e2e-"));
  try {
    const home = join(profile, "home");
    const bin = join(profile, "bin");
    await mkdir(home);
    await mkdir(bin);
    await symlink(node, join(bin, "node"));
    await symlink(process.execPath, join(bin, "bun"));
    await mkdir(output, { recursive: true });

    const port = availablePort();
    const origin = `http://127.0.0.1:${port}`;
    const webUrl = `${origin}/app`;
    const env = {
      HOME: home,
      PATH: bin,
      LANG: "en_US.UTF-8",
      TZ: "UTC",
      CI: "1",
      E2E_TELEMETRY_DISABLED: "1",
      PLAYWRIGHT_BROWSERS_PATH: resolve(
        process.env.PLAYWRIGHT_BROWSERS_PATH ??
          join(process.env.CI_CACHE_DIR ?? join(homedir(), ".cache"), "ms-playwright"),
      ),
    };
    if (process.argv.includes("--install-browser")) {
      const installation = await start(
        node,
        [join(suite, "node_modules/playwright-core/cli.js"), "install", "--only-shell", "chromium"],
        { cwd: suite, env },
      ).exit;
      if (installation !== 0) throw new Error("Could not install the Chromium headless shell.");
    }
    const apiDirectory = join(root, "apps/auth-api");
    const apiState = join(profile, "api");
    const migration = await start(
      resolvePackageBin(root, "wrangler"),
      ["d1", "migrations", "apply", "openbot-auth", "--local", "--persist-to", apiState],
      { cwd: apiDirectory, env: { ...env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "ignore", "inherit"] },
    ).exit;
    if (migration !== 0) throw new Error("Could not initialize the isolated account database.");
    process.stdout.write("Applied migrations to the local test database.\n");

    const api = start(resolvePackageBin(root, "vite"), ["dev"], {
      cwd: apiDirectory,
      env: {
        ...env,
        ...createDevelopmentDefaults(),
        OPENBOT_API_PORT: String(port),
        OPENBOT_AUTH_API_URL: origin,
        OPENBOT_DEV_API_STATE_PATH: apiState,
        REMOTE_SIGNAL_URL: "ws://127.0.0.1:9/v1/signal",
        REMOTE_SIGNAL_HOMES: "",
        REMOTE_SIGNAL_HOME_LOCATIONS: "",
        REMOTE_SIGNAL_HOME_COUNTRIES: "",
        VITE_CONFIG_NATIVE_IGNORE_WARNING: "true",
      },
    });
    const stopApi = () => api.child.kill("SIGTERM");
    process.once("SIGINT", stopApi);
    process.once("SIGTERM", stopApi);
    try {
      await ready(`${origin}/health/live`, api.exit);
      if (desktopOnly) {
        await runDesktop(profile, origin, env);
        return;
      }
      await ready(webUrl, api.exit);
      const webArtifacts = join(suite, ".e2e/results", basename(profile));
      const result = start(
        node,
        [
          join(suite, "node_modules/e2e/dist/cli/bin.js"),
          "run",
          "--output",
          webArtifacts,
          "--debug",
          ...(record ? [] : ["--strict-cache"]),
        ],
        {
          cwd: suite,
          env: {
            ...env,
            OPENBOT_E2E_WEB_URL: webUrl,
            ...(record ? { CI: "", OPENBOT_E2E_CLAUDE_HOME: homedir() } : {}),
          },
        },
      );
      const stopRun = () => result.child.kill("SIGTERM");
      process.once("SIGINT", stopRun);
      process.once("SIGTERM", stopRun);
      try {
        process.exitCode = await result.exit;
      } finally {
        process.removeListener("SIGINT", stopRun);
        process.removeListener("SIGTERM", stopRun);
        try {
          await cp(webArtifacts, join(output, "web"), { recursive: true });
        } finally {
          await rm(webArtifacts, { recursive: true, force: true });
        }
      }
      if (!webOnly && process.exitCode === 0) await runDesktop(profile, origin, env);
    } finally {
      stopApi();
      await api.exit;
      process.removeListener("SIGINT", stopApi);
      process.removeListener("SIGTERM", stopApi);
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

await main();
