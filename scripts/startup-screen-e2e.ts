import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".openbot-build/startup-screen-e2e");
const SETTLE_MS = 2_500;
const FIRST_COMPILE_MS = 180_000;

const STARTUP_STORIES = [
  { id: "auth-apploadingscreen--loading", what: "the startup screen" },
  { id: "auth-apploadingscreen--starting-server", what: "the screen while the server starts" },
  { id: "auth-apploadingscreen--quiet-loading", what: "the quiet loading screen" },
] as const;

interface StartupObservation {
  story: string;
  what: string;
  robotLogo: boolean;
  openBotPlushies: number;
  pileScene: boolean;
  statusText: string;
  pageErrors: string[];
  screenshot: string;
  passed: boolean;
}

function argument(name: string): string | undefined {
  return process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
}

async function observe(page: Page, storybook: string, story: (typeof STARTUP_STORIES)[number]) {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${storybook}/iframe.html?id=${story.id}&viewMode=story`, { waitUntil: "load" });
  await page.locator(".app-loading").first().waitFor({ state: "visible" });
  await page.waitForTimeout(SETTLE_MS);
  const seen = await page.evaluate(() => ({
    robotLogo: document.querySelector(".app-loading .app-logo") !== null,
    openBotPlushies: document.querySelectorAll(".app-loading .app-loading-plush, .app-loading .ui-plush-mascot").length,
    pileScene: document.querySelector('.app-loading[data-scene="pile"]') !== null,
    statusText: document.querySelector(".app-loading-status")?.textContent?.trim() ?? "",
  }));
  const screenshot = resolve(OUT, `${story.id}.png`);
  await page.screenshot({ path: screenshot });
  const observation: StartupObservation = {
    story: story.id,
    what: story.what,
    ...seen,
    pageErrors,
    screenshot,
    passed: seen.robotLogo && seen.openBotPlushies === 0 && !seen.pileScene && pageErrors.length === 0,
  };
  return observation;
}

async function main(): Promise<void> {
  const storybook = argument("storybook") ?? "http://127.0.0.1:6006";
  mkdirSync(OUT, { recursive: true });
  let browser: Browser | undefined;
  const observations: StartupObservation[] = [];
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true });
    for (const story of STARTUP_STORIES) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      page.setDefaultTimeout(FIRST_COMPILE_MS);
      page.setDefaultNavigationTimeout(FIRST_COMPILE_MS);
      try {
        observations.push(await observe(page, storybook, story));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
  }
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(observations, null, 2)}\n`);
  const failed = observations.filter((observation) => !observation.passed);
  const shown = observations
    .map(
      (observation) =>
        `${observation.what}: ${observation.robotLogo ? "robot logo" : "no robot logo"}, ${observation.openBotPlushies} OpenBot plushies`,
    )
    .join("; ");
  if (failed.length > 0) {
    process.exitCode = 1;
    process.stdout.write(`FAIL ${shown}\n`);
    return;
  }
  process.stdout.write(`PASS ${shown}\n`);
}

await main().catch((error: unknown) => {
  process.exitCode = 1;
  process.stdout.write(`FAIL ${error instanceof Error ? error.message : String(error)}\n`);
});
