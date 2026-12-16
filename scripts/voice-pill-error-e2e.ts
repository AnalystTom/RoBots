import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../.openbot-build/voice-pill-error-e2e");
const storybook = process.argv
  .find((arg) => arg.startsWith("--storybook="))
  ?.slice("--storybook=".length)
  .replace(/\/$/, "");
const browserExecutable = process.argv
  .find((arg) => arg.startsWith("--browser-executable="))
  ?.slice("--browser-executable=".length);
assert.ok(storybook, "Pass --storybook=<url> with the URL that `bun run storybook` reports.");

const STORY_ID = "conversation-voicepill--server-offline";
const ERROR = "The server is not connected. The conversation continues when it connects again.";
const WIDTHS = [
  { name: "wide", width: 1100 },
  { name: "narrow", width: 360 },
];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Report {
  cases: string[];
  error?: string;
  passed: boolean;
}

const report: Report = { cases: [], passed: false };

const DIVIDER_CLASS = "voice-pill-error-e2e-divider";

async function waitUntilSettled(alert: Locator): Promise<void> {
  await alert.evaluate(async (element) => {
    let previous = "";
    let current = JSON.stringify(element.getBoundingClientRect());
    while (current !== previous) {
      previous = current;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      current = JSON.stringify(element.getBoundingClientRect());
    }
  });
}

async function addDividerUnder(page: Page, dividerClass: string): Promise<void> {
  await page.evaluate((className) => {
    const alert = document.querySelector('[role="alert"]');
    const panel = document.querySelector(".conversation-panel");
    if (!alert || !(panel instanceof HTMLElement)) throw new Error("The story has no error line or panel.");
    const alertBox = alert.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    const top = alertBox.top - panelBox.top - panel.clientTop + alertBox.height / 2 - 8;
    const divider = document.createElement("div");
    divider.className = className;
    divider.textContent = "NEW";
    divider.style.cssText = `position:absolute;inset-inline:0;top:${top}px;height:16px;border-top:2px solid rgb(0,120,255);color:rgb(0,120,255);font:600 12px/14px sans-serif;text-align:center`;
    panel.append(divider);
  }, dividerClass);
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(
  browserExecutable ? { executablePath: resolve(browserExecutable), args: ["--no-sandbox"] } : { channel: "chrome" },
);
try {
  for (const { name, width } of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 720 } });
    await page.goto(`${storybook}/iframe.html?id=${STORY_ID}&viewMode=story`);
    const alert = page.getByRole("alert");
    await alert.waitFor({ timeout: 180_000 });
    assert.equal((await alert.textContent())?.trim(), ERROR);
    await waitUntilSettled(alert);

    const box = await alert.boundingBox();
    assert.ok(box, "The error line has no box.");
    assert.ok(
      box.x >= 0 && box.x + box.width <= width,
      `The error line leaves the ${name} view: ${JSON.stringify(box)}`,
    );

    const radius = await alert.evaluate(
      (element) => Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0,
    );
    const clip = { x: box.x + radius, y: box.y, width: box.width - 2 * radius, height: box.height };
    const alone = await page.screenshot({ clip, animations: "disabled", caret: "hide" });
    await addDividerUnder(page, DIVIDER_CLASS);
    const divider = await page.locator(`.${DIVIDER_CLASS}`).boundingBox();
    assert.ok(divider, "The divider line has no box.");
    assert.ok(
      overlaps(divider, box),
      `At the ${name} width the divider line misses the error line: ${JSON.stringify({ divider, box })}`,
    );
    const covered = await page.screenshot({ clip, animations: "disabled", caret: "hide" });
    await page.screenshot({ path: resolve(OUT, `${name}.png`), animations: "disabled" });
    assert.ok(
      alone.equals(covered),
      `At the ${name} width, a divider line behind the error shows through it. See ${name}.png.`,
    );
    report.cases.push(`At ${width} px the error line stays in view and hides a divider line behind it.`);
    await page.close();
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}
