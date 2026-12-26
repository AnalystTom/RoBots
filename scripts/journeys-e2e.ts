import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { chromium } from "playwright-core";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { devBrowserPages, verifyBrowserOwnership } from "./dev-automation/cdp-client";
import { backgroundRuntimeFailureLeavesSetupFree, createRoutine, firstChat } from "./e2e-desktop-journeys";
import {
  availablePort,
  buildWebClient,
  ready,
  start,
  startBuiltWebClient,
  startLocalAuthApi,
} from "./e2e-local-auth-api";

const root = fileURLToPath(new URL("../", import.meta.url));
const suite = join(root, "scripts/e2e");
const record = process.argv.includes("--record");
const webOnly = record || process.argv.includes("--web-only");
const samplesOnly = process.argv.includes("--sample-prompt-only");
const samplesSurface = process.argv.find((argument) => argument.startsWith("--sample-surface="))?.split("=")[1];
const repeat = process.argv.includes("--repeat-sample-prompt") ? 10 : 1;
const output = resolve(process.env.OPENBOT_E2E_OUTPUT ?? join(root, ".openbot-build/e2e-journeys"));
const installBrowser = process.argv.includes("--install-browser");
const servesWebClient = !samplesOnly || samplesSurface === undefined || ["browser", "phone"].includes(samplesSurface);
const isolatedNetwork = process.env.OPENBOT_E2E_NETWORK === "isolated";
const browsers = resolve(
  process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.CI_CACHE_DIR ?? join(homedir(), ".cache"), "ms-playwright"),
);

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

async function launchDesktop(profile: string, origin: string, env: NodeJS.ProcessEnv, rtc = false) {
  const port = availablePort();
  const endpoint = `http://127.0.0.1:${port}`;
  const electron = join(root, "node_modules/electron");
  const executable = (await readFile(join(electron, "path.txt"), "utf8")).trim();
  const process = start(
    join(electron, "dist", executable),
    [
      "--ozone-platform=headless",
      "--disable-gpu",
      ...(rtc ? ["--disable-features=WebRtcHideLocalIpsWithMdns"] : []),
      `--user-data-dir=${profile}`,
      root,
    ],
    {
      cwd: root,
      env: {
        ...env,
        SHELL: "/bin/false",
        OPENBOT_APP_VARIANT: "preview",
        OPENBOT_AUTH_API_URL: origin,
        OPENBOT_DEV_PROFILE: "app",
        OPENBOT_DEV_REMOTE_DEBUGGING_PORT: String(port),
        OPENBOT_DEV_WINDOW_FOCUS: "background",
      },
    },
  );
  return { ...process, endpoint };
}

async function runDesktop(profile: string, origin: string, env: NodeJS.ProcessEnv, surface?: string): Promise<void> {
  const samples = surface !== undefined;
  const joined = surface === "joined";
  const turnInputPath = join(profile, "turn-inputs.jsonl");
  const failTurnsPath = join(profile, "fail-turns");
  const questionPath = join(profile, "welcome-question");
  const questionAnswersPath = join(profile, "question-answers.jsonl");
  const fake = await writeFakeCodex(join(profile, "fake-codex"), {
    deltaMs: 5,
    deltas: 8,
    corpus: "markdown",
    ...(samples
      ? { turnInputPath, failTurnsPath, signedOutPath: join(profile, "signed-out"), questionPath, questionAnswersPath }
      : {}),
  });
  if (samples) {
    await writeFile(turnInputPath, "");
    await writeFile(questionAnswersPath, "");
  }
  const registry = join(profile, "registry");
  const desktop = await launchDesktop(
    join(profile, "desktop"),
    origin,
    {
      ...env,
      ...fake.environment,
      ...(joined
        ? {
            OPENBOT_DEV_REMOTE_ROLE: "host",
            OPENBOT_DEV_TEST_CLIENT_ENABLED: "1",
            OPENBOT_DEV_CONNECTION_ACCOUNT: "owner",
            OPENBOT_DEV_REGISTRY_DIR: registry,
          }
        : {}),
    },
    surface === "browser" || surface === "phone",
  );
  const { endpoint } = desktop;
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
      if (samples) {
        const surfaceOutput = join(output, basename(join(profile, "..")), surface);
        await mkdir(surfaceOutput, { recursive: true });
        const runSample = (peerEndpoint?: string) =>
          runWeb(
            profile,
            origin,
            {
              ...env,
              OPENBOT_E2E_DESKTOP_ENDPOINT: endpoint,
              OPENBOT_E2E_PEER_ENDPOINT: peerEndpoint,
              OPENBOT_E2E_TURN_INPUTS: turnInputPath,
              OPENBOT_E2E_FAIL_TURNS: failTurnsPath,
              OPENBOT_E2E_QUESTION: questionPath,
              OPENBOT_E2E_QUESTION_ANSWERS: questionAnswersPath,
              OPENBOT_E2E_OUTPUT: surfaceOutput,
              OPENBOT_E2E_PEER_CONNECTION: joined ? join(registry, "remote", "connection-default.json") : undefined,
              OPENBOT_E2E_CAPTURE: process.env.OPENBOT_E2E_CAPTURE,
            },
            "sample-prompt",
            surface,
          );
        const status = joined ? await withJoinedDesktop(profile, origin, env, registry, runSample) : await runSample();
        if (status !== 0) throw new Error("The sample prompt journeys did not pass.");
        return;
      }
      const step = async (name: string, run: () => Promise<void>) => {
        try {
          await run();
          passed.push(name);
        } catch (error) {
          await page
            .screenshot({ path: join(output, `desktop-failed-${passed.length + 1}.png`) })
            .catch(() => undefined);
          throw error;
        }
      };
      await step("desktop onboarding and first agent chat", () => firstChat(page));
      await step("background runtime failure leaves setup free", () => backgroundRuntimeFailureLeavesSetupFree(page));
      await step("desktop creates a routine", () => createRoutine(page));
    } finally {
      await browser.close();
    }
  } finally {
    stop();
    await desktop.exit;
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    if (!samples) {
      await writeFile(join(output, "desktop.json"), JSON.stringify({ passed, total: 3 }, null, 2));
      process.stdout.write(`Desktop journeys: ${passed.length}/3 passed\n`);
    }
  }
}

async function withJoinedDesktop(
  profile: string,
  origin: string,
  env: NodeJS.ProcessEnv,
  registry: string,
  runSample: (peerEndpoint: string) => Promise<number>,
) {
  const connection = await readFile(join(registry, "remote", "connection-default.json"), "utf8");
  const peer = await launchDesktop(join(profile, "peer"), origin, {
    ...env,
    OPENBOT_DEV_REMOTE_ROLE: "client",
    OPENBOT_DEV_REGISTRY_DIR: registry,
    OPENBOT_DEV_PEER_CONNECTION: connection,
  });
  const stop = () => peer.child.kill("SIGTERM");
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await ready(`${peer.endpoint}/json/list`, peer.exit, hasMainWindow);
    const browser = await chromium.connectOverCDP(peer.endpoint);
    try {
      if (!peer.child.pid || !(await verifyBrowserOwnership(browser, peer.child.pid))) {
        throw new Error("The joined desktop endpoint does not belong to this run.");
      }
      return await runSample(peer.endpoint);
    } finally {
      await browser.close();
    }
  } finally {
    stop();
    await peer.exit;
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

async function runWeb(
  profile: string,
  origin: string,
  env: NodeJS.ProcessEnv,
  name: "web" | "sample-prompt",
  surface?: string,
) {
  const node = Bun.which("node");
  if (!node) throw new Error("Node 24 is required for e2e.");
  const profileId = surface ? basename(join(profile, "..")) : basename(profile);
  const webArtifacts = join(suite, ".e2e/results", `${profileId}-${surface ?? "web"}-${name}`);
  const result = start(
    node,
    [
      join(suite, "node_modules/e2e/dist/cli/bin.js"),
      "run",
      "--output",
      webArtifacts,
      "--debug",
      ...(record ? [] : ["--strict-cache"]),
      ...(surface ? ["--retries", "0", "--grep", `^${surface} `] : []),
      name === "web" ? "tests/web-sign-in.e2e.ts" : "tests/sample-prompt.e2e.ts",
    ],
    {
      cwd: suite,
      env: {
        ...env,
        OPENBOT_E2E_WEB_URL: `${origin}/app`,
        ...(record ? { CI: "", OPENBOT_E2E_CLAUDE_HOME: homedir() } : {}),
      },
    },
  );
  const stopRun = () => result.child.kill("SIGTERM");
  process.once("SIGINT", stopRun);
  process.once("SIGTERM", stopRun);
  try {
    return await result.exit;
  } finally {
    process.removeListener("SIGINT", stopRun);
    process.removeListener("SIGTERM", stopRun);
    try {
      if (existsSync(webArtifacts))
        await cp(webArtifacts, join(output, profileId, surface ?? "web", "playwright-results"), { recursive: true });
    } finally {
      await rm(webArtifacts, { recursive: true, force: true });
    }
  }
}

async function run(round: number) {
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

    const env = {
      HOME: home,
      PATH: bin,
      LANG: "en_US.UTF-8",
      TZ: "UTC",
      CI: "1",
      E2E_TELEMETRY_DISABLED: "1",
      DBUS_SESSION_BUS_ADDRESS: "disabled:",
      PLAYWRIGHT_BROWSERS_PATH: browsers,
    };
    const standaloneSample = samplesOnly && samplesSurface === "desktop";
    const web = servesWebClient ? await startBuiltWebClient(root, profile, env) : null;
    const api = await startLocalAuthApi(
      root,
      profile,
      web ? { ...env, OPENBOT_DEV_WEB_CLIENT_URL: web.origin } : env,
      "inherit",
      !webOnly && !standaloneSample,
    ).catch(async (error) => {
      web?.stop();
      await web?.exit;
      throw error;
    });
    const origin = api.origin;
    const stopServers = () => {
      api.stop();
      web?.stop();
    };
    process.once("SIGINT", stopServers);
    process.once("SIGTERM", stopServers);
    try {
      if (!standaloneSample) await ready(`${origin}/app`, api.exit);
      if (!samplesOnly) {
        process.exitCode = await runWeb(profile, origin, env, "web");
        if (!webOnly && process.exitCode === 0) await runDesktop(join(profile, "existing-desktop"), origin, env);
      }
      if (!webOnly && !process.exitCode) {
        process.stdout.write(`Sample prompt journey round ${round + 1}/${repeat}\n`);
        for (const surface of samplesSurface ? [samplesSurface] : ["desktop", "browser", "phone", "joined"]) {
          await runDesktop(join(profile, surface), origin, env, surface);
        }
      }
    } finally {
      stopServers();
      await Promise.all([api.exit, web?.exit]);
      process.removeListener("SIGINT", stopServers);
      process.removeListener("SIGTERM", stopServers);
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

async function installChromium() {
  const node = Bun.which("node");
  if (!node) throw new Error("Node 24 is required for e2e.");
  const installation = await start(
    node,
    [join(suite, "node_modules/playwright-core/cli.js"), "install", "--only-shell", "chromium"],
    { cwd: suite, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsers } },
  ).exit;
  if (installation !== 0) throw new Error("Could not install the Chromium headless shell.");
}

async function replayInIsolatedNetwork(): Promise<number> {
  const journey = start(
    "bash",
    [
      join(suite, "local-network.sh"),
      process.execPath,
      fileURLToPath(import.meta.url),
      ...process.argv.slice(2).filter((argument) => argument !== "--install-browser"),
    ],
    { cwd: root },
  );
  const stopJourney = () => journey.child.kill("SIGTERM");
  process.once("SIGINT", stopJourney);
  process.once("SIGTERM", stopJourney);
  try {
    return await journey.exit;
  } finally {
    process.removeListener("SIGINT", stopJourney);
    process.removeListener("SIGTERM", stopJourney);
  }
}

if (isolatedNetwork && !relative(tmpdir(), output).startsWith("..")) {
  throw new Error(
    `Write the journey reports outside ${tmpdir()}: it is in memory and is discarded when the journeys end.`,
  );
}
if (installBrowser && !isolatedNetwork) await installChromium();
if (record || isolatedNetwork) {
  if (servesWebClient) await buildWebClient(root);
  for (let round = 0; round < repeat && !process.exitCode; round += 1) await run(round);
} else {
  process.exitCode = await replayInIsolatedNetwork();
}
