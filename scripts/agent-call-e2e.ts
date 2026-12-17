import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { createOpenBotLogger } from "@openbot/logging";
import type { Page } from "playwright-core";
import { assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

declare global {
  interface Window {
    openbot: OpenBotDesktopApi;
    agentCallE2E?: { microphoneOpens: () => number; liveTracks: () => number };
  }
}

const OUT = resolve(process.env.AGENT_CALL_E2E_OUT ?? join(import.meta.dirname, "../.openbot-build/agent-call"));
const AGENT = process.env.AGENT_CALL_E2E_AGENT ?? "Chief";
const LISTENING_TIMEOUT_MS = 120_000;

interface Check {
  name: string;
  passed: boolean;
  detail: unknown;
}

const record = readDevInstanceRecords().find(
  (candidate) => candidate.service === "app" && resolve(candidate.projectRoot) === resolve(process.cwd()),
);
assert.ok(record, "Start `bun scripts/dev-services.ts app` for this worktree first.");
assertMutationAllowed({
  command: "agent-call-e2e",
  allowMutations: process.argv.includes("--allow-mutations"),
  instanceNamed: true,
  target: record.instanceId,
});

const logger = createOpenBotLogger("agent-call-e2e");
const session = await connectToDevApp(record.remoteDebuggingPort, logger, {
  expectedRendererPort: record.rendererPort,
  ownerPid: record.pid,
});
const page = session.page;
page.setDefaultTimeout(30_000);
mkdirSync(OUT, { recursive: true });

const checks: Check[] = [];
const check = (name: string, passed: boolean, detail: unknown = null) => {
  checks.push({ name, passed, detail });
  logger.info(`${passed ? "Passed" : "Failed"}: ${name}.`);
};

async function installMicrophone(target: Page): Promise<void> {
  await target.evaluate(() => {
    const context = new AudioContext();
    const streams: MediaStream[] = [];
    navigator.mediaDevices.getUserMedia = async () => {
      await context.resume();
      const destination = context.createMediaStreamDestination();
      streams.push(destination.stream);
      return destination.stream;
    };
    window.agentCallE2E = {
      microphoneOpens: () => streams.length,
      liveTracks: () =>
        streams.flatMap((stream) => stream.getTracks()).filter((track) => track.readyState === "live").length,
    };
  });
}

const pillState = (target: Page) =>
  target.evaluate(() => {
    const pill = document.querySelector(".voice-pill-dock");
    return {
      open: pill !== null,
      phase: pill?.querySelector(".voice-pill-phase")?.textContent?.trim() ?? null,
      error: pill?.querySelector(".voice-pill-error")?.textContent?.trim() ?? null,
    };
  });

async function waitForListening(target: Page): Promise<string[]> {
  const phases: string[] = [];
  const started = Date.now();
  while (Date.now() - started < LISTENING_TIMEOUT_MS) {
    const state = await pillState(target);
    const label = `${state.phase}${state.error ? ` | ${state.error}` : ""}`;
    if (phases.at(-1) !== label) phases.push(label);
    if (state.phase === "Listening" || state.error) break;
    await target.waitForTimeout(100);
  }
  return phases;
}

try {
  await installMicrophone(page);
  await page.getByRole("button", { name: new RegExp(`^${AGENT},`) }).click();
  await page.getByRole("heading", { name: AGENT, level: 1 }).waitFor();
  const speech = await page.evaluate(() => window.openbot.voice.getSpeechSettings());

  const header = page.locator(".conversation-header");
  const callButton = header.getByRole("button", { name: `Call ${AGENT}`, exact: true });
  await callButton.waitFor();
  check("header: the agent chat header shows a Call button", true, {
    pressed: await callButton.getAttribute("aria-pressed"),
  });
  await page.screenshot({ path: join(OUT, "call-button.png") });

  await callButton.click();
  const pill = page.locator(".voice-pill-dock");
  await pill.waitFor();
  await pill.getByRole("tab", { name: "Open microphone", exact: true }).click();
  const phases = await waitForListening(page);
  const opened = await pillState(page);
  await page.screenshot({ path: join(OUT, "call-open.png") });
  const endButton = header.getByRole("button", { name: "End call", exact: true });
  check("call: Call opens the voice conversation for the agent", opened.open, opened);
  check("call: the call reaches the listening state without an error", opened.phase === "Listening" && !opened.error, {
    phases,
    mode: speech.codexLive ? "codex-live" : "transcribed",
  });
  check(
    "call: the microphone is open during the call",
    (await page.evaluate(() => window.agentCallE2E?.liveTracks() ?? 0)) > 0,
  );
  check(
    "header: the Call button becomes End call while the call runs",
    (await endButton.getAttribute("aria-pressed")) === "true",
  );

  await endButton.click();
  await page.locator(".voice-pill-dock").waitFor({ state: "detached" });
  await callButton.waitFor();
  check("end: End call closes the conversation", true);
  check(
    "end: End call releases the microphone",
    (await page.evaluate(() => window.agentCallE2E?.liveTracks() ?? -1)) === 0,
  );
} finally {
  writeFileSync(join(OUT, "agent-call-e2e.json"), `${JSON.stringify({ agent: AGENT, checks }, null, 2)}\n`);
  await session.close();
}

const failed = checks.filter((entry) => !entry.passed);
logger.info(`${checks.length - failed.length} of ${checks.length} checks passed. Report: ${OUT}`);
if (failed.length > 0) process.exit(1);
