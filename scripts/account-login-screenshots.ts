import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(ROOT, ".openbot-build", "account-login-screenshots");
const STORIES = [
  "auth-accountlogin--sign-in",
  "auth-accountlogin--robots-account",
  "auth-accountlogin--robots-account-wrong-password",
];

const args = process.argv.slice(2);
const storybook = args[args.indexOf("--storybook") + 1];
if (!args.includes("--storybook") || !storybook) throw new Error("Pass --storybook <Storybook origin>.");
const executablePath = process.env.OPENBOT_BROWSER_EXECUTABLE;

mkdirSync(OUTPUT, { recursive: true });
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, colorScheme: "dark" });
  for (const story of STORIES) {
    await page.goto(new URL(`/iframe.html?id=${story}&viewMode=story`, storybook).toString(), {
      waitUntil: "commit",
    });
    await page.locator(".account-login-form").waitFor({ timeout: 180_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
    });
    const path = join(OUTPUT, `${story}.png`);
    await page.screenshot({ path });
    process.stdout.write(`${path}\n`);
  }
} finally {
  await browser.close();
}
