import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "e2e";
import { chromium, type Locator, type Page } from "playwright-core";
import { agentWelcomeMessage } from "../../../packages/contracts/src/agent-welcome";
import type { CreateAgentInput } from "../../../packages/contracts/src/ipc-agents";
import { AGENT_WELCOME_ITEM_TYPE } from "../../../packages/contracts/src/ipc-conversation-messages";
import { isDynamicRecord, isString } from "../../../packages/contracts/src/runtime-values";
import { TEAM_API_ROUTES } from "../../../packages/contracts/src/team-api-routes";
import { teamCapabilityHeaders } from "../../../packages/contracts/src/team-protocol/current";
import {
  TEAM_APP_VERSION_HEADER,
  TEAM_PROTOCOL_VERSION_HEADER,
} from "../../../packages/contracts/src/team-protocol/v1";
import { TEAM_PROTOCOL_V10 } from "../../../packages/contracts/src/team-protocol/v10";
import { messages as frenchAgent } from "../../../packages/i18n/src/messages/fr/agent";

type Surface = "desktop" | "browser" | "phone" | "joined";

const TRIP_PROMPT = "Plan a 3-day trip to Lisbon, one idea for each day.";
const TRIP_EDIT = "Plan a 3-day trip to Lisbon, one idea for each day. Include one free activity.";
const WRITING_PROMPT = "Help me write an email to ask for a day off.";
const WRITING_EDIT = "Help me write an email to ask for Friday off.";
const EXPECTED_FAILURE = "The provider could not complete the request.";
const CHANNEL = "Lisbon itinerary";
const LOCK_AGENT = "Writing Partner for lock test";
const QUESTION_AGENT = "Trip Planner with a welcome question";
const WELCOME_QUESTION = "What would you like to plan?";
const LEGACY_AGENT = "Trip Planner from an older server";

function fixture(name: string): string {
  const value = process.env[name];
  assert.ok(value, `The sample prompt journey needs ${name}.`);
  return value;
}

function composer(page: Page, agent: string): Locator {
  return page.getByRole("textbox", { name: `Message ${agent}`, exact: true });
}

function sample(page: Page, text: string): Locator {
  return page.getByRole("button", { name: text, exact: true });
}

function conversation(page: Page): Locator {
  return page.getByRole("main", { name: "Conversation", exact: true });
}

async function signIn(page: Page, email: string, sharedAccount = false) {
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  const sendCode = page.getByRole("button", { name: "Send sign-in code", exact: true });
  if (sharedAccount) {
    const requested = page.waitForResponse((response) => response.url().endsWith("/api/browser/email/start"));
    await sendCode.click();
    const response = await requested;
    if (response.status() === 429) {
      await page.getByRole("button", { name: /^Try again in/u }).waitFor();
      await sendCode.click({ timeout: 70_000 });
    } else {
      assert.ok(response.ok(), `Local sign-in code request returned ${response.status()}.`);
    }
  } else {
    await sendCode.click();
  }
  const shown = await page.getByText(/^Development code:/u).textContent();
  const code = shown?.match(/Development code: ([\w-]+)/u)?.[1]?.replaceAll("-", "");
  assert.ok(code, "The local service shows a development code.");
  const telemetry = page.getByRole("checkbox", { name: "Help make RoBots better" });
  if ((await telemetry.isVisible()) && (await telemetry.isChecked())) await telemetry.uncheck();
  await page.getByRole("textbox", { name: "One-time code" }).fill(code);
}

async function onboard(page: Page, email: string) {
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await signIn(page, email);
  const telemetry = page.getByRole("checkbox", { name: "Help make RoBots better" });
  const usePlan = page.getByRole("button", { name: "Use my AI subscription" });
  await usePlan.waitFor();
  if ((await telemetry.isVisible()) && (await telemetry.isChecked())) await telemetry.uncheck();
  await usePlan.click();
  await page.getByRole("button", { name: "Open RoBots" }).click();
}

async function createAgent(page: Page, role: string, name = role, welcome = "Request flow") {
  await page
    .getByRole("region", { name: "Suggestions", exact: true })
    .getByRole("button", { name: new RegExp(`^${role}\\.`, "u") })
    .click();
  if (name !== role) await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("button", { name: "Create agent", exact: true }).click();
  await composer(page, name).waitFor();
  await (welcome === WELCOME_QUESTION
    ? conversation(page).getByText(welcome, { exact: true }).first().waitFor()
    : conversation(page).getByRole("heading", { name: welcome, exact: true }).first().waitFor());
}

async function providerTurns(): Promise<string[]> {
  const text = await readFile(fixture("OPENBOT_E2E_TURN_INPUTS"), "utf8");
  return text.trim() ? text.trimEnd().split("\n") : [];
}

type UserMessage = { text: string; sender: { id: string; name: string } | null };

function textOf(messages: UserMessage[]): string[] {
  return messages.map((message) => message.text);
}

function providerTextBlocks(turn: string): string[] {
  const blocks = JSON.parse(turn);
  assert.ok(Array.isArray(blocks) && blocks.every(isString), "The fake provider records a list of text blocks.");
  return blocks;
}

function assertAttributedTurns(turns: string[], message: UserMessage | undefined, text: string) {
  assert.ok(message?.sender?.id, "The host records who sent the accepted message.");
  const { id } = message.sender;
  const [turn] = turns;
  assert.ok(turns.length === 1 && turn !== undefined, "The provider receives one turn.");
  const blocks = providerTextBlocks(turn);
  const [block] = blocks;
  assert.ok(blocks.length === 1 && block !== undefined, "The provider turn is one text block.");
  assert.ok(block.endsWith(`\n${text}`), "The provider turn ends with the exact edited sample.");
  const line = block.slice(0, block.length - text.length - 1);
  const prefix = "This message is from ";
  const suffix = ` (member ${id}).`;
  const quotedName = line.slice(prefix.length, line.length - suffix.length);
  const attributed =
    !line.includes("\n") &&
    (line === `${prefix}member ${id}.` ||
      (line.startsWith(prefix) && line.endsWith(suffix) && /^"(?:[^"\\\n]|\\.)*"$/u.test(quotedName)));
  assert.ok(attributed, `The provider learns that member ${id} sent the message.`);
}

async function visibleUserMessages(host: Page, name: string): Promise<UserMessage[]> {
  return host.evaluate(
    async ({ agentName, welcome }) => {
      const agent = (await window.openbot.agent.listAgents()).find((candidate) => candidate.name === agentName);
      if (!agent) throw new Error(`The test agent ${agentName} is not on the host.`);
      const snapshot = await window.openbot.agent.readConversation(agent.id);
      return snapshot.messages
        .filter((message) => message.author === "user" && message.itemType !== welcome)
        .map((message) => ({
          text: message.text,
          sender: message.senderMember ? { id: message.senderMember.id, name: message.senderMember.name } : null,
        }));
    },
    { agentName: name, welcome: AGENT_WELCOME_ITEM_TYPE },
  );
}

async function verifyUnsent(host: Page, agent: string, welcomeTurns: number) {
  const messages = textOf(await visibleUserMessages(host, agent));
  const turns = (await providerTurns()).length - welcomeTurns;
  assert.deepEqual(messages, [], "A sample activation must not produce a user message.");
  assert.equal(turns, 0, "A sample activation must not start a provider turn.");
  return { messages, turns };
}

async function waitForDraft(page: Page, box: Locator, value: string) {
  await page.waitForFunction(
    ([label, text]) =>
      Array.from(document.querySelectorAll('[role="textbox"]')).some(
        (node) => node.getAttribute("aria-label") === label && node.textContent === text,
      ),
    [await box.getAttribute("aria-label"), value] as const,
  );
}

async function capture(page: Page, surface: string, stage: string) {
  if (process.env.OPENBOT_E2E_CAPTURE !== "1" || surface === "phone") return;
  await page.screenshot({
    path: join(fixture("OPENBOT_E2E_OUTPUT"), `${surface}-after-${stage}.png`),
    animations: "disabled",
  });
}

async function runFirstMessage(host: Page, page: Page, surface: Surface) {
  const agent = "Trip Planner";
  const box = composer(page, agent);
  const offer = sample(page, TRIP_PROMPT);
  const baseline = (await providerTurns()).length;
  await offer.waitFor();
  assert.equal(await offer.count(), 1, "A first chat offers one sample for the selected setup role.");
  await waitForDraft(page, box, "");
  await capture(page, surface, "empty");

  await box.fill("Keep this draft.");
  await offer.waitFor({ state: "hidden" });
  assert.equal(await box.textContent(), "Keep this draft.");
  await box.fill("");
  await offer.waitFor();
  if (surface === "phone") await offer.tap();
  else await offer.click();
  await waitForDraft(page, box, TRIP_PROMPT);
  const caret = await box.evaluate((editor) => {
    const selection = editor.ownerDocument.getSelection();
    const position = selection?.rangeCount && selection.getRangeAt(0);
    if (editor !== editor.ownerDocument.activeElement || !position || !position.collapsed) return null;
    const before = position.cloneRange();
    before.selectNodeContents(editor);
    before.setEnd(position.endContainer, position.endOffset);
    return before.toString().length;
  });
  assert.equal(caret, TRIP_PROMPT.length, "The sample focuses the draft with the caret at its end.");
  const afterPress = await verifyUnsent(host, agent, baseline);
  await capture(page, surface, "draft");

  await page.reload({ waitUntil: "domcontentloaded" });
  await box.waitFor();
  if (surface === "desktop" || surface === "joined") {
    await waitForDraft(page, box, TRIP_PROMPT);
  } else {
    await offer.waitFor();
    await waitForDraft(page, box, "");
  }
  const afterReload = await verifyUnsent(host, agent, baseline);
  if (surface === "phone") await offer.tap();
  if (surface === "browser") await offer.click();

  await box.fill(TRIP_EDIT);
  if (surface === "desktop" || surface === "joined") await box.press("Enter");
  else await page.getByRole("button", { name: "Send message", exact: true }).click();
  await conversation(page).getByText(TRIP_EDIT, { exact: true }).waitFor();
  await conversation(page).getByRole("heading", { name: "Request flow", exact: true }).nth(1).waitFor();
  const sent = await visibleUserMessages(host, agent);
  const messages = textOf(sent);
  const providerInputs = (await providerTurns()).slice(baseline);
  assert.deepEqual(messages, [TRIP_EDIT], "Only the edited sample reaches the chat.");
  assertAttributedTurns(providerInputs, sent[0], TRIP_EDIT);
  await offer.waitFor({ state: "hidden" });
  await capture(page, surface, "sent");
  await page.reload({ waitUntil: "domcontentloaded" });
  await conversation(page).getByText(TRIP_EDIT, { exact: true }).waitFor();
  await offer.waitFor({ state: "hidden" });
  return { afterPress, afterReload, messages, providerInputs, caret };
}

async function verifyWelcomeQuestion(host: Page, page: Page, surface: Surface) {
  await writeFile(fixture("OPENBOT_E2E_QUESTION"), "");
  await openCreateMenu(host, "New agent");
  await createAgent(host, "Trip Planner", QUESTION_AGENT, WELCOME_QUESTION);
  if (host !== page) await openAgentChat(page, QUESTION_AGENT);
  const question = conversation(page).getByText(WELCOME_QUESTION, { exact: true }).first();
  await question.waitFor();
  const baseline = (await providerTurns()).length;
  const answers = () => readFile(fixture("OPENBOT_E2E_QUESTION_ANSWERS"), "utf8");
  const offer = sample(page, TRIP_PROMPT);
  if (surface === "phone") await offer.tap();
  else await offer.click();
  const box = composer(page, QUESTION_AGENT);
  await waitForDraft(page, box, TRIP_PROMPT);
  await question.waitFor();
  const beforeSend = await verifyUnsent(host, QUESTION_AGENT, baseline);
  assert.equal(await answers(), "", "Filling the sample does not answer the open welcome question.");
  await box.fill(TRIP_EDIT);
  await page.getByRole("button", { name: "Send answer", exact: true }).click();
  await conversation(page).getByRole("heading", { name: "Request flow", exact: true }).first().waitFor();
  const response = (await answers()).trim();
  const newTurns = (await providerTurns()).slice(baseline);
  assert.equal(response, JSON.stringify([TRIP_EDIT]), "Send responds to the question with the edited draft once.");
  assert.deepEqual(newTurns, [], "An answer to the welcome question does not start a new provider turn.");
  return { beforeSend, response, newTurns };
}

async function withDesktopPage(endpoint: string, run: (page: Page) => Promise<void>) {
  const browser = await chromium.connectOverCDP(endpoint);
  try {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith("openbot-app://app/index.html"));
    assert.ok(page, "The journey runner exposes only its isolated desktop window.");
    page.setDefaultTimeout(15_000);
    await run(page);
  } finally {
    await browser.close();
  }
}

async function withHost(run: (page: Page, email: string) => Promise<void>) {
  await withDesktopPage(fixture("OPENBOT_E2E_DESKTOP_ENDPOINT"), async (host) => {
    const email = `openbot-e2e-${randomUUID()}@example.test`;
    await onboard(host, email);
    await createAgent(host, "Trip Planner");
    await run(host, email);
  });
}

type JourneyObservations = {
  first: Awaited<ReturnType<typeof runFirstMessage>>;
  welcomeQuestion?: Awaited<ReturnType<typeof verifyWelcomeQuestion>>;
  scopes?: Awaited<ReturnType<typeof verifyScopes>>;
  legacySetup?: Awaited<ReturnType<typeof verifyLegacySetup>>;
  setupLanguage?: "French";
  clientLanguage?: "English";
};

async function writeReport(surface: Surface, observations: JourneyObservations) {
  await writeFile(
    join(fixture("OPENBOT_E2E_OUTPUT"), `sample-prompt-${surface}.json`),
    `${JSON.stringify(observations, null, 2)}\n`,
  );
}

async function openCreateMenu(page: Page, name: "New agent" | "New channel") {
  await page.getByRole("button", { name: /^New agent(?:, channel)? or folder$/u }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function createChannel(host: Page, agent: string) {
  await openCreateMenu(host, "New channel");
  const dialog = host.getByRole("dialog", { name: "New channel", exact: true });
  await dialog.getByRole("textbox", { name: "Channel name", exact: true }).fill(CHANNEL);
  await dialog.getByRole("checkbox", { name: new RegExp(`^${agent}`, "u") }).check();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await host.getByRole("textbox", { name: "Message to channel", exact: true }).waitFor();
}

function workspacePaneButton(page: Page) {
  return page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name: "Workspace", exact: true });
}

async function openWorkspacePane(page: Page) {
  const button = workspacePaneButton(page);
  if (await button.isVisible()) await button.click();
}

async function verifyChannelScope(host: Page, page: Page) {
  const agent = "Writing Partner";
  const offer = sample(page, WRITING_PROMPT);
  await offer.waitFor();
  await createChannel(host, agent);
  if (host !== page) {
    await openWorkspacePane(page);
    await page.getByRole("button", { name: new RegExp(`^${CHANNEL}`, "u") }).click();
    await page.getByRole("textbox", { name: "Message to channel", exact: true }).waitFor();
  }
  await offer.waitFor({ state: "hidden" });
  const offers = await offer.count();
  await openAgentChat(page, agent);
  await offer.waitFor();
  return offers;
}

async function verifyLockedComposer(host: Page, page: Page) {
  const offer = sample(page, WRITING_PROMPT);
  await offer.waitFor();
  await host.evaluate(() => window.openbot.signOutProvider("codex"));
  await composer(page, LOCK_AGENT).and(page.locator('[aria-disabled="true"]')).waitFor();
  await offer.waitFor({ state: "hidden" });
  return offer.count();
}

async function verifyThreadScope(page: Page, name: string, text: string, surface: Surface) {
  await page.getByRole("button", { name: "New thread", exact: true }).click();
  await page.getByRole("textbox", { name: `New thread with ${name}`, exact: true }).waitFor();
  await sample(page, text).waitFor({ state: "hidden" });
  if (surface === "phone") {
    await workspacePaneButton(page).tap();
    await sidebarAgent(page, name).tap();
  } else {
    await page.getByRole("tab", { name: "New thread", exact: true }).press("Delete");
  }
  await sample(page, text).waitFor();
}

async function recoverRejectedSend(host: Page, page: Page) {
  const box = composer(page, "Writing Partner");
  const chat = conversation(page);
  const name = "leave-handover.txt";
  const attachment = box.getByRole("button", { name: `Open attached file ${name}`, exact: true });
  const baseline = (await providerTurns()).length;
  await sample(page, WRITING_PROMPT).click();
  await box.fill(WRITING_EDIT);
  await box.press("End");
  await box.evaluate((editor, name) => {
    const clipboard = new DataTransfer();
    clipboard.items.add(
      new File(["Friday leave: hand over the client replies on Thursday."], name, { type: "text/plain" }),
    );
    editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: clipboard }));
  }, name);
  const draftId = await attachment.getAttribute("data-attachment-reference-id");
  assert.ok(draftId, "The editor attached a real draft from the disposable host.");
  await host.evaluate((id) => window.openbot.agent.discardDraftAttachment(id), draftId);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await chat.getByRole("status").filter({ hasText: "Not sent" }).waitFor();
  const retry = chat.getByRole("button", { name: "Retry", exact: true });
  await retry.waitFor();
  const rejected = await verifyUnsent(host, "Writing Partner", baseline);
  await chat.getByRole("button", { name: "Edit", exact: true }).click();
  await attachment.waitFor();
  await attachment.press("Delete");
  const remove = page.getByRole("button", { name: `Remove ${name}`, exact: true });
  await remove.press("Enter");
  await remove.waitFor({ state: "hidden" });
  const draft = (await box.textContent())?.trim();
  assert.equal(draft, WRITING_EDIT, "Editing a rejected send restores the edited sample.");
  const afterEdit = await verifyUnsent(host, "Writing Partner", baseline);
  return { rejected, recovery: "Retry and Edit", draft, afterEdit };
}

async function verifyProviderFailureAfterDelivery(host: Page, page: Page) {
  const baseline = (await providerTurns()).length;
  const fail = fixture("OPENBOT_E2E_FAIL_TURNS");
  await writeFile(fail, "");
  try {
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.getByText(EXPECTED_FAILURE, { exact: false }).first().waitFor();
    const chat = conversation(page);
    await chat.getByText(WRITING_EDIT, { exact: true }).waitFor();
    const sent = await visibleUserMessages(host, "Writing Partner");
    const messages = textOf(sent);
    assert.deepEqual(messages, [WRITING_EDIT], "The host keeps the one accepted message.");
    const providerInputs = (await providerTurns()).slice(baseline);
    assertAttributedTurns(providerInputs, sent[0], WRITING_EDIT);
    await sample(page, WRITING_PROMPT).waitFor({ state: "hidden" });
    const draft = await composer(page, "Writing Partner").textContent();
    assert.equal(draft, "", "Delivery clears the draft before the provider error.");
    const retryCount = await chat.getByRole("button", { name: "Retry", exact: true }).count();
    assert.equal(retryCount, 0, "An accepted message does not offer to retry delivery.");
    return { messages, providerInputs, draft, retryCount };
  } finally {
    await rm(fail);
  }
}

async function verifyScopes(host: Page, page: Page, surface: Surface) {
  await openCreateMenu(host, "New agent");
  await createAgent(host, "Writing Partner");
  if (host !== page) await openAgentChat(page, "Writing Partner");
  await verifyThreadScope(page, "Writing Partner", WRITING_PROMPT, surface);
  const channelSampleOffers = await verifyChannelScope(host, page);
  const rejectedSend = await recoverRejectedSend(host, page);
  const providerFailure = await verifyProviderFailureAfterDelivery(host, page);
  await openCreateMenu(host, "New agent");
  await createAgent(host, "Writing Partner", LOCK_AGENT);
  if (host !== page) await openAgentChat(page, LOCK_AGENT);
  const lockedSampleOffers = await verifyLockedComposer(host, page);
  return { surface, channelSampleOffers, rejectedSend, providerFailure, lockedSampleOffers };
}

test("desktop sample prompt follows the first-message plan", async () => {
  await withHost(async (host) => {
    const first = await runFirstMessage(host, host, "desktop");
    await writeReport("desktop", { first });
    const welcomeQuestion = await verifyWelcomeQuestion(host, host, "desktop");
    await writeReport("desktop", { first, welcomeQuestion });
    await writeReport("desktop", { first, welcomeQuestion, scopes: await verifyScopes(host, host, "desktop") });
  });
});

function sidebarAgent(page: Page, name: string) {
  return page
    .getByRole("complementary", { name: "Agent navigation", exact: true })
    .getByRole("button", { name: new RegExp(`^${name}(?:[.,]|$)`, "u") })
    .first();
}

async function openAgentChat(page: Page, name: string) {
  const box = composer(page, name);
  const agent = sidebarAgent(page, name);
  await box.or(agent).or(workspacePaneButton(page)).filter({ visible: true }).first().waitFor();
  if (await box.isVisible()) return;
  if (!(await agent.isVisible())) await openWorkspacePane(page);
  if (!(await box.isVisible())) await agent.click();
  await box.waitFor();
}

for (const surface of ["browser", "phone"] as const) {
  test(`${surface} sample prompt follows the first-message plan`, async ({ app }) => {
    await withHost(async (host, email) => {
      await host.evaluate(async () => {
        await window.openbot.host.configure({ serverName: "Trip planning test server" });
        const status = await window.openbot.host.start();
        if (status.phase !== "online") throw new Error("The isolated host did not publish.");
      });
      const browser = await chromium.launch({ args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
      try {
        const phone = surface === "phone";
        const page = await browser.newPage({
          viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
          isMobile: phone,
          hasTouch: phone,
        });
        page.setDefaultTimeout(15_000);
        await page.goto(app.baseUrl ?? fixture("OPENBOT_E2E_WEB_URL"));
        if (phone) await page.getByRole("button", { name: "Continue in browser", exact: true }).tap();
        await signIn(page, email, true);
        await openAgentChat(page, "Trip Planner");
        const first = await runFirstMessage(host, page, surface);
        await writeReport(surface, { first });
        const welcomeQuestion = await verifyWelcomeQuestion(host, page, surface);
        await writeReport(surface, { first, welcomeQuestion });
        await writeReport(surface, { first, welcomeQuestion, scopes: await verifyScopes(host, page, surface) });
      } finally {
        await browser.close();
      }
    });
  });
}

async function verifyLegacySetup(host: Page, peer: Page, agent: CreateAgentInput) {
  const connection = JSON.parse(await readFile(fixture("OPENBOT_E2E_PEER_CONNECTION"), "utf8"));
  assert.ok(isDynamicRecord(connection));
  const { apiUrl, sessionToken } = connection;
  assert.ok(typeof apiUrl === "string" && typeof sessionToken === "string");
  assert.equal(new URL(apiUrl).hostname, "localhost", "The compatibility request targets the disposable host.");
  const manifest = JSON.parse(await readFile(new URL("../../../package.json", import.meta.url), "utf8"));
  assert.ok(isDynamicRecord(manifest) && typeof manifest.version === "string");
  const text = `Your ongoing role is: ${agent.description}`;
  const response = await fetch(new URL(TEAM_API_ROUTES.agents.all, apiUrl), {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      "Content-Type": "application/json",
      [TEAM_APP_VERSION_HEADER]: manifest.version,
      [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
      ...teamCapabilityHeaders(TEAM_PROTOCOL_V10, []),
    },
    body: JSON.stringify({ ...agent, name: LEGACY_AGENT, initialMessage: text }),
  });
  await response.body?.cancel();
  assert.equal(response.status, 201, "The Team API creates an agent for a client without the welcome capability.");
  await openAgentChat(peer, LEGACY_AGENT);
  await conversation(peer).getByText(text, { exact: true }).waitFor();
  await sample(peer, TRIP_PROMPT).waitFor({ state: "hidden" });
  assert.deepEqual(
    textOf(await visibleUserMessages(host, LEGACY_AGENT)),
    [text],
    "The legacy setup is a visible user message.",
  );
  return { text, offers: await sample(peer, TRIP_PROMPT).count() };
}

test("joined desktop sample prompt follows the first-message plan", async () => {
  await withDesktopPage(fixture("OPENBOT_E2E_DESKTOP_ENDPOINT"), async (host) => {
    const agent: CreateAgentInput = {
      name: "Trip Planner",
      description: frenchAgent["agent.setup.suggestion.tripPlanner.purpose"],
      avatarSeed: "e2e-trip-planner",
      avatarHue: 215,
      provider: "codex",
      initialMessage: agentWelcomeMessage({ language: "English" }),
    };
    const serverId = await host.evaluate(async (input) => {
      const status = await window.openbot.host.getStatus();
      await window.openbot.saveSetup({ preferredProvider: "codex", preferredModel: null });
      await window.openbot.agent.createAgent(input);
      return status.serverId;
    }, agent);
    assert.ok(serverId, "The isolated host configures a server.");
    await host.reload({ waitUntil: "domcontentloaded" });
    await withDesktopPage(fixture("OPENBOT_E2E_PEER_ENDPOINT"), async (peer) => {
      await peer.waitForFunction(
        async (id) =>
          (await window.openbot.servers.list()).some(
            (candidate) => candidate.id === id && candidate.kind === "remote" && candidate.state === "online",
          ),
        serverId,
      );
      await peer.evaluate((id) => window.openbot.servers.select(id), serverId);
      await openAgentChat(peer, "Trip Planner");
      await conversation(peer).getByRole("heading", { name: "Request flow", exact: true }).first().waitFor();
      const first = await runFirstMessage(host, peer, "joined");
      await writeReport("joined", { first, setupLanguage: "French", clientLanguage: "English" });
      const legacySetup = await verifyLegacySetup(host, peer, agent);
      await writeReport("joined", { first, legacySetup });
      const welcomeQuestion = await verifyWelcomeQuestion(host, peer, "joined");
      await writeReport("joined", { first, legacySetup, welcomeQuestion });
      await writeReport("joined", {
        first,
        legacySetup,
        welcomeQuestion,
        scopes: await verifyScopes(host, peer, "joined"),
      });
    });
  });
});
