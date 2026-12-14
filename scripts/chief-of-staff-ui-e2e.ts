import { closeSync, existsSync, openSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeChiefOfStaffSnapshot } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { type Browser, chromium, type Page } from "playwright-core";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { devBrowserPages, verifyBrowserOwnership } from "./dev-automation/cdp-client";
import { firstChat } from "./e2e-desktop-journeys";
import { availablePort, ready, start, startLocalAuthApi } from "./e2e-local-auth-api";

const root = fileURLToPath(new URL("../", import.meta.url));

function optionalArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((entry) => entry.startsWith(prefix))?.slice(prefix.length);
  return resolve(found ?? fallback);
}

const candidate = optionalArg("candidate", join(root, "dist/linux-unpacked/openbot"));
const outDir = optionalArg("out", join(root, ".openbot-build/chief-of-staff-ui-e2e"));
const beforeShot = optionalArg("before", join(root, ".openbot-build/robots-upgrade/1-previous-first-run.png"));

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
      throw new Error("The CDP endpoint does not belong to the RoBots process.");
    }
    const page = devBrowserPages(browser).find((candidatePage) => isMainWindow(candidatePage.url()));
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

await mkdir(outDir, { recursive: true });
if (existsSync(beforeShot)) {
  await copyFile(beforeShot, join(outDir, "before-0.89.0.png"));
}

const sandbox = await mkdtemp(join(tmpdir(), "robots-cos-ui-"));
const home = join(sandbox, "home");
await mkdir(home, { recursive: true });
const auth = await startLocalAuthApi(root, sandbox, process.env, ["ignore", "ignore", "inherit"]);

try {
  await ready(`${auth.origin}/app`, auth.exit);
  const fake = await writeFakeCodex(join(sandbox, "fake-codex"), { deltaMs: 5, deltas: 8, corpus: "markdown" });
  const env = isolatedEnvironment(home, auth.origin, fake.environment);

  await withApp(candidate, env, join(sandbox, "run1.log"), async (page) => {
    await firstChat(page);
    await page.getByRole("button", { name: "Chief of Staff", exact: true }).click();
    await page.getByRole("heading", { name: "Chief of Staff", exact: true }).waitFor();
    await page.getByRole("button", { name: "Look now", exact: true }).click();
    await page.waitForTimeout(800);
  });

  const configRoot = join(home, ".config");
  const configEntries = existsSync(configRoot) ? await readdir(configRoot) : [];
  const appConfigName = configEntries.find((entry) => /robots|openbot/iu.test(entry)) ?? "RoBots";
  const userDataDir = join(configRoot, appConfigName);
  const cosPath = join(userDataDir, "openbot-chief-of-staff-v1.json");
  const rawSaved = JSON.parse(await readFile(cosPath, "utf8"));
  const { version: _v, ...restSaved } = rawSaved;
  const saved = decodeChiefOfStaffSnapshot(restSaved);
  const firstReport = saved.reports[0];
  const primaryAgent = firstReport
    ? { id: firstReport.agentId, name: firstReport.agentName }
    : { id: "agent-1", name: "Test Agent" };
  const now = new Date().toISOString();
  const seeded = {
    version: 1,
    revision: 2,
    config: {
      reportingMode: "all",
      reportingAgentIds: [],
      chiefAgentId: null,
      intervalMinutes: 240,
    },
    lastLookedAt: now,
    nextLookAt: new Date(Date.now() + 240 * 60_000).toISOString(),
    reports: [],
    items: [
      {
        id: "seed-opp-1",
        kind: "opportunity",
        title: "Three enterprise leads requested self-hosted SSO this week",
        summary: "Northstar, Halcyon, and Vektor all asked about SAML SSO before signing annual seats.",
        recommendation: "Reply with the Q1 timeline and offer early pilot access.",
        status: "needs_you",
        feedback: null,
        sourceAgents: [{ agentId: primaryAgent.id, agentName: primaryAgent.name }],
        actionLabel: "Work on it",
        actionPrompt: "Draft pilot outreach for the three enterprise teams asking for self-hosted SSO.",
        origin: "agent",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "seed-dec-1",
        kind: "decision",
        title: "Approve shifting eu-west backup window by 45 minutes",
        summary: "Backup jobs collided with analytics exports at 02:00 UTC.",
        recommendation: "Approve moving the routine to 02:45 UTC.",
        status: "needs_you",
        feedback: null,
        sourceAgents: [{ agentId: primaryAgent.id, agentName: primaryAgent.name }],
        actionLabel: "Work on it",
        actionPrompt: "Move eu-west backup routine to 02:45 UTC.",
        origin: "agent",
        createdAt: now,
        updatedAt: now,
      },
    ],
    heldBackCount: 1,
    heldBackSummary: "1 reporting agent had nothing needing you.",
  };
  await writeFile(join(userDataDir, "openbot-chief-of-staff-v1.json"), JSON.stringify(seeded, null, 2));

  await withApp(candidate, env, join(sandbox, "run2.log"), async (page) => {
    const railButton = page.getByRole("button", { name: "Chief of Staff", exact: true });
    await railButton.waitFor();
    await railButton.click();
    await page.getByRole("heading", { name: "Chief of Staff", exact: true }).waitFor();
    await page.getByText("Three enterprise leads requested self-hosted SSO this week").waitFor();
    await page.getByText(`From ${primaryAgent.name}`).first().waitFor();
    await page.screenshot({ path: join(outDir, "after-briefing.png") });

    await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("heading", { name: "Chief of Staff settings", exact: true }).waitFor();
    await page.screenshot({ path: join(outDir, "after-settings.png") });

    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Look now", exact: true }).click();
    await page.waitForTimeout(800);

    await page.getByRole("button", { name: "Useful", exact: true }).first().click();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Done", exact: true }).first().click();
    await page.waitForTimeout(400);

    await page.getByRole("tab", { name: /Tasks/u }).click();
    await page.getByRole("heading", { name: "Done", exact: true }).waitFor();
    await page.screenshot({ path: join(outDir, "after-tasks.png") });
  });

  process.stdout.write(`${JSON.stringify({ ok: true, outDir })}\n`);
} finally {
  auth.stop();
  await auth.exit.catch(() => undefined);
  await rm(sandbox, { recursive: true, force: true });
}
