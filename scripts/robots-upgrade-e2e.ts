import { closeSync, existsSync, openSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { type Browser, chromium, type Page } from "playwright-core";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { devBrowserPages, verifyBrowserOwnership } from "./dev-automation/cdp-client";
import { firstChat } from "./e2e-desktop-journeys";
import { availablePort, ready, start, startLocalAuthApi } from "./e2e-local-auth-api";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(process.env.OPENBOT_E2E_OUTPUT ?? join(root, ".openbot-build/robots-upgrade"));
const AGENT = "Test Agent";
const FIRST_MESSAGE = "Summarize the test request.";
const UPGRADE_MESSAGE = "Summarize the upgrade request.";

function argument(name: string): string {
  const value = process.argv.find((entry) => entry.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (!value) throw new Error(`Pass --${name}=<path to the unpacked RoBots executable>.`);
  return resolve(value);
}

const previousExecutable = argument("previous");
const candidateExecutable = argument("candidate");

type Step = { name: string; passed: boolean; detail: string; screenshot: string };

function isMainWindow(url: string): boolean {
  return url.startsWith("openbot-app://app/index.html");
}

async function hasMainWindow(response: Response): Promise<boolean> {
  const targets = await response.json();
  return (
    Array.isArray(targets) &&
    targets.some((target) => isDynamicRecord(target) && typeof target.url === "string" && isMainWindow(target.url))
  );
}

function isolatedEnvironment(home: string, origin: string, fake: Record<string, string>): NodeJS.ProcessEnv {
  const { DBUS_SESSION_BUS_ADDRESS: _bus, ...inherited } = process.env;
  return {
    ...inherited,
    ...fake,
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_STATE_HOME: join(home, ".local/state"),
    PATH: "/usr/bin:/bin",
    SHELL: "/bin/false",
    OPENBOT_AUTH_API_URL: origin,
  };
}

async function withApp<T>(
  executable: string,
  env: NodeJS.ProcessEnv,
  logPath: string,
  use: (page: Page) => Promise<T>,
): Promise<T> {
  const log = openSync(logPath, "w");
  const port = availablePort();
  const endpoint = `http://127.0.0.1:${port}`;
  const app = start(
    executable,
    [
      "--ozone-platform=headless",
      "--disable-gpu",
      "--no-sandbox",
      "--password-store=basic",
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
    ],
    { env, stdio: ["ignore", log, log] },
  );
  let browser: Browser | null = null;
  try {
    await ready(`${endpoint}/json/list`, app.exit, hasMainWindow);
    browser = await chromium.connectOverCDP(endpoint);
    if (!app.child.pid || !(await verifyBrowserOwnership(browser, app.child.pid))) {
      throw new Error("The CDP endpoint does not belong to the RoBots process of this run.");
    }
    const page = devBrowserPages(browser).find((candidate) => isMainWindow(candidate.url()));
    if (!page) throw new Error("Playwright did not attach to the RoBots main window.");
    page.setDefaultTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    return await use(page);
  } finally {
    await browser?.close().catch(() => undefined);
    app.child.kill("SIGTERM");
    await app.exit;
    closeSync(log);
  }
}

async function openAgent(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: `Message ${AGENT}` }).waitFor();
}

async function dismissWhatsNew(page: Page): Promise<string> {
  const dialog = page.getByRole("dialog").filter({ hasText: /What.s new in RoBots/u });
  await dialog.waitFor();
  const updated =
    (await dialog
      .getByText(/^Updated from /u)
      .first()
      .textContent()) ?? "";
  await dialog.getByRole("button", { name: "Got it", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  return `"What's new" shows "${updated.trim()}"`;
}

function conversation(page: Page) {
  return page.getByRole("main", { name: "Conversation", exact: true });
}

async function expectHistory(page: Page, messages: readonly string[]): Promise<string> {
  await openAgent(page);
  for (const message of messages) await conversation(page).getByText(message, { exact: true }).first().waitFor();
  const replies = await conversation(page).getByRole("heading", { name: "Request flow", exact: true }).count();
  if (replies < messages.length) throw new Error(`Expected ${messages.length} replies, found ${replies}.`);
  return `agent "${AGENT}" shows ${messages.length} sent messages and ${replies} replies`;
}

async function sendUpgradeMessage(page: Page): Promise<string> {
  await openAgent(page);
  const reply = conversation(page).getByRole("heading", { name: "Request flow", exact: true });
  const before = await reply.count();
  const composer = page.getByRole("textbox", { name: `Message ${AGENT}` });
  await composer.fill(UPGRADE_MESSAGE);
  await composer.press("Enter");
  await conversation(page).getByText(UPGRADE_MESSAGE, { exact: true }).waitFor();
  await reply.nth(before).waitFor();
  return `new reply arrived (${before} -> ${before + 1} replies)`;
}

async function signedIn(page: Page): Promise<string> {
  const onboarding = page.getByRole("heading", { name: "Choose your language" });
  if (await onboarding.isVisible().catch(() => false)) throw new Error("The app shows onboarding again.");
  const signIn = page.getByRole("button", { name: "Send sign-in code", exact: true });
  if (await signIn.isVisible().catch(() => false)) throw new Error("The app asks for sign-in again.");
  return "no onboarding and no sign-in prompt";
}

async function main(): Promise<void> {
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const work = await mkdtemp(join(tmpdir(), "robots-upgrade-"));
  const home = join(work, "home");
  await mkdir(home, { recursive: true });
  const steps: Step[] = [];
  const api = await startLocalAuthApi(root, work, process.env, ["ignore", "ignore", "inherit"]);
  try {
    await ready(`${api.origin}/app`, api.exit);
    const fake = await writeFakeCodex(join(work, "fake-codex"), { deltaMs: 5, deltas: 8, corpus: "markdown" });
    const env = isolatedEnvironment(home, api.origin, fake.environment);
    const configFolder = join(home, ".config");
    const run = async (name: string, executable: string, check: (page: Page) => Promise<string>) => {
      const screenshot = join(output, `${steps.length + 1}-${name}.png`);
      const logPath = join(output, `${steps.length + 1}-${name}.log`);
      try {
        const detail = await withApp(executable, env, logPath, async (page) => {
          try {
            return await check(page);
          } finally {
            await page.screenshot({ path: screenshot }).catch(() => undefined);
            const text = await page
              .evaluate(
                () =>
                  `${window.innerWidth}x${window.innerHeight} ${document.visibilityState}\n${document.body.innerText}`,
              )
              .catch(() => "");
            await writeFile(screenshot.replace(/\.png$/u, ".txt"), text);
          }
        });
        steps.push({ name, passed: true, detail, screenshot: basename(screenshot) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const startFailure = (await readFile(logPath, "utf8").catch(() => "")).match(
          /failed to start: (\{.*?"message":"([^"]*)")/u,
        )?.[2];
        const detail = startFailure ? `${message} The app said: ${startFailure}` : message;
        steps.push({ name, passed: false, detail, screenshot: basename(screenshot) });
      }
      process.stdout.write(`${steps.at(-1)?.passed ? "PASS" : "FAIL"} ${name}: ${steps.at(-1)?.detail}\n`);
    };

    await run("previous-first-run", previousExecutable, async (page) => {
      await firstChat(page);
      return "signed in, created the agent, first reply arrived";
    });
    const configFolders = existsSync(configFolder) ? (await readdir(configFolder)).sort() : [];
    const profileFiles = configFolders.includes("OpenBot") ? (await readdir(join(configFolder, "OpenBot"))).sort() : [];
    await run("candidate-upgrade", candidateExecutable, async (page) => {
      const notice = await dismissWhatsNew(page);
      const session = await signedIn(page);
      const history = await expectHistory(page, [FIRST_MESSAGE]);
      const reply = await sendUpgradeMessage(page);
      return `${notice}; ${session}; ${history}; ${reply}`;
    });
    await run("candidate-restart", candidateExecutable, async (page) => {
      const session = await signedIn(page);
      return `${session}; ${await expectHistory(page, [FIRST_MESSAGE, UPGRADE_MESSAGE])}`;
    });
    await run("previous-rollback", previousExecutable, async (page) => {
      const session = await signedIn(page);
      return `${session}; ${await expectHistory(page, [FIRST_MESSAGE, UPGRADE_MESSAGE])}`;
    });
    await writeFile(
      join(output, "report.json"),
      `${JSON.stringify(
        {
          previous: basename(dirname(previousExecutable)),
          candidate: basename(dirname(candidateExecutable)),
          configFolders,
          profileFiles,
          steps,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    api.stop();
    await api.exit.catch(() => undefined);
    await rm(work, { recursive: true, force: true });
  }
  const passed = steps.filter((step) => step.passed).length;
  process.stdout.write(`Upgrade journey: ${passed}/${steps.length} passed. Report: ${join(output, "report.json")}\n`);
  if (passed !== 4) process.exitCode = 1;
}

await main();
