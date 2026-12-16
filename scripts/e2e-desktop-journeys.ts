import { randomUUID } from "node:crypto";
import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";
import type { Page } from "playwright-core";

declare global {
  interface Window {
    openbot: OpenBotDesktopApi;
  }
}

const agent = "Test Agent";
const message = "Summarize the test request.";

export async function firstChat(page: Page): Promise<void> {
  await page.getByRole("heading", { name: "Choose your language" }).waitFor();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(`openbot-e2e-${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Send sign-in code", exact: true }).click();
  const developmentCode = await page.getByText(/^Development code:/u).textContent();
  const code = developmentCode?.match(/Development code: ([\w-]+)/u)?.[1]?.replaceAll("-", "");
  if (!code) throw new Error("The local account service did not show a development code.");
  await page.getByRole("textbox", { name: "One-time code" }).fill(code);

  const telemetry = page.getByRole("checkbox", { name: "Help make RoBots better" });
  const usePlan = page.getByRole("button", { name: "Use my AI subscription" });
  await usePlan.waitFor();
  if ((await telemetry.isVisible()) && (await telemetry.isChecked())) await telemetry.uncheck();
  await usePlan.click();
  await page.getByRole("button", { name: "Open RoBots" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(agent);
  await page.getByRole("button", { name: "Create agent", exact: true }).click();

  const composer = page.getByRole("textbox", { name: `Message ${agent}` });
  const conversation = page.getByRole("main", { name: "Conversation", exact: true });
  const reply = conversation.getByRole("heading", { name: "Request flow", exact: true });
  const repliesBeforeSend = await reply.count();
  await composer.fill(message);
  await composer.press("Enter");
  await conversation.getByText(message, { exact: true }).waitFor();
  await reply.nth(repliesBeforeSend).waitFor();
}

const RUNTIME_FAILURE_NOTICE = /RoBots could not download| setup failed/u;
const NOTICE_SELF_CLOSE_MS = 20_000;

export async function backgroundRuntimeFailureLeavesSetupFree(page: Page): Promise<void> {
  await page.waitForFunction(
    async () => {
      const snapshot = await window.openbot.providerRuntimes.getStatus();
      return Object.values(snapshot.providers).some((runtime) => runtime?.phase === "download-error");
    },
    undefined,
    { polling: 500 },
  );
  const notice = page.getByRole("listitem").filter({ hasText: RUNTIME_FAILURE_NOTICE }).first();
  await notice.waitFor({ state: "visible" });
  await notice.waitFor({ state: "hidden", timeout: NOTICE_SELF_CLOSE_MS });
}

export async function createRoutine(page: Page): Promise<void> {
  const name = "Morning brief";
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Schedule", exact: true }).click();
  await page.getByRole("button", { name: "Create Routine", exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("textbox", { name: "Instruction", exact: true }).fill("Prepare the morning brief.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: `Open routine ${name}`, exact: true }).waitFor();
}

export async function helpLinksStayOnRobotsDestinations(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Help", exact: true });
  for (const item of ["Full changelog", "Guides", "Report a problem"]) {
    await menu.getByRole("menuitem", { name: item, exact: true }).waitFor();
  }
  if ((await menu.getByRole("menuitem", { name: /discord/iu }).count()) !== 0) {
    throw new Error("The Help menu still has a Discord item.");
  }
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  if ((await page.getByText("Join the Discord", { exact: true }).count()) !== 0) {
    throw new Error("The Discord community prompt is still visible.");
  }
  for (const destination of ["discord", "message"]) {
    const error = await page.evaluate(async (name) => {
      const bridge: { openExternal(destination: string): Promise<void> } = window.openbot;
      try {
        await bridge.openExternal(name);
        return "";
      } catch (caught) {
        return caught instanceof Error ? caught.message : String(caught);
      }
    }, destination);
    if (!error.includes("Unknown external destination")) {
      throw new Error(`The removed destination "${destination}" was not rejected: ${error}`);
    }
  }
}
