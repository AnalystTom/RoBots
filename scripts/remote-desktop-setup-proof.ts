import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { chromium } from "playwright-core";

const logger = createOpenBotLogger("remote-desktop-setup-proof");
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const port = Number(option("port"));
const serverName = option("server") ?? "RoBots Dev Host";
const out = resolve(option("out") ?? ".pr-proof/remote-desktop-setup");
if (!Number.isInteger(port) || port <= 0)
  throw new Error("Usage: bun scripts/remote-desktop-setup-proof.ts --port=<cdp> [--server=<name>] [--out=<prefix>]");

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
try {
  const page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((candidate) => /^http:\/\/localhost:\d+\/$/.test(candidate.url()));
  if (!page) throw new Error(`No RoBots window answers on CDP port ${port}.`);
  await page.setViewportSize({ width: 1280, height: 860 });
  const setup = await page.evaluate(async (name) => {
    const api = window.openbot;
    const server = (await api.servers.list()).find(
      (candidate) => candidate.name === name && candidate.state === "online",
    );
    if (!server) throw new Error(`No server named ${name}.`);
    return { server, setup: await api.remoteDesktop.checkSetup(server.id) };
  }, serverName);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(`${out}.json`, `${JSON.stringify(setup, null, 2)}\n`);
  logger.info(`checkSetup for ${serverName}: ${JSON.stringify(setup.setup)}`);
  const desktopTab = page.getByRole("tab", { name: "Remote desktop" });
  if (!(await desktopTab.count())) {
    await page.getByRole("button", { name: `Open server menu for ${serverName}` }).click();
    await page.getByRole("menuitem", { name: "Server settings" }).click();
    await page.getByRole("tab", { name: "General" }).waitFor({ timeout: 15_000 });
  }
  if (await desktopTab.count()) {
    await desktopTab.click();
    await page.getByRole("button", { name: "Check again" }).waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => !document.body.innerText.includes("Checking"), undefined, { timeout: 60_000 });
  }
  await page.screenshot({ path: `${out}.png` });
  const shots = [`${out}.png`];
  if (process.argv.includes("--test")) {
    await page.getByRole("button", { name: "Test remote desktop" }).click();
    await page
      .getByRole("button", { name: "I can see my desktop" })
      .and(page.locator(":enabled"))
      .waitFor({ timeout: 90_000 });
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: `${out}-session.png` });
    shots.push(`${out}-session.png`);
    await page.getByRole("button", { name: "I can see my desktop" }).click();
    await page.getByRole("button", { name: "Finish test" }).click();
  }
  process.stdout.write(`${JSON.stringify({ json: `${out}.json`, screenshots: shots })}\n`);
} finally {
  await browser.close().catch(() => undefined);
}
