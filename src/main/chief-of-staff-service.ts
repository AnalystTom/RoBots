import type {
  AgentRuntimeSnapshot,
  AgentSummary,
  ChiefOfStaffAction,
  ChiefOfStaffAgentReport,
  ChiefOfStaffConfig,
  ChiefOfStaffItem,
  ChiefOfStaffSnapshot,
  ConversationReadState,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import type { AgentChiefOfStaff } from "../backend/agent/chief-of-staff-tools";
import {
  ChiefOfStaffChangeRefused,
  type ChiefOfStaffCheckInResult,
  type ChiefOfStaffStore,
} from "../backend/chief-of-staff-store";
import { type StoredStateFailure, storedIO, storedSync } from "../backend/stored-state-effects";

export interface ChiefOfStaffRuntimeSources {
  listAgents: () => readonly Pick<AgentSummary, "id" | "name" | "title">[];
  runtimeSnapshot: () => AgentRuntimeSnapshot;
  listConversationReads: () => Readonly<Record<string, ConversationReadState>>;
  sendToAgent: (agentId: string, text: string) => Promise<void>;
}

export interface ChiefOfStaffSources extends Partial<ChiefOfStaffRuntimeSources> {
  store: ChiefOfStaffStore;
  now?: () => number;
}

function nextLookIso(nowMs: number, intervalMinutes: number): string | null {
  if (intervalMinutes <= 0) return null;
  return new Date(nowMs + intervalMinutes * 60_000).toISOString();
}

function isReportingAgent(agentId: string, config: ChiefOfStaffConfig): boolean {
  if (config.chiefAgentId === agentId) return false;
  if (config.reportingMode === "all") return true;
  return config.reportingAgentIds.includes(agentId);
}

function cleanSnippet(text: string, maxLength = 240): string {
  const collapsed = text.replace(/\s+/gu, " ").trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1)}…`;
}

function workPromptForItem(item: ChiefOfStaffItem, note?: string): string {
  const sourceList = item.sourceAgents.map((source) => source.agentName).join(", ");
  const lines = [
    item.actionPrompt || `Handle this Chief of Staff item: ${item.title}`,
    sourceList ? `Source agents: ${sourceList}` : "",
    item.summary ? `Context: ${item.summary}` : "",
    item.recommendation ? `Recommended next step: ${item.recommendation}` : "",
    note?.trim() ? `User note: ${note.trim()}` : "",
  ].filter((line) => line.length > 0);
  return lines.join("\n\n");
}

export class ChiefOfStaffService {
  readonly #sources: ChiefOfStaffSources;
  #runtime: ChiefOfStaffRuntimeSources | null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running = false;

  constructor(sources: ChiefOfStaffSources) {
    this.#sources = sources;
    this.#runtime =
      sources.listAgents && sources.runtimeSnapshot && sources.listConversationReads && sources.sendToAgent
        ? {
            listAgents: sources.listAgents,
            runtimeSnapshot: sources.runtimeSnapshot,
            listConversationReads: sources.listConversationReads,
            sendToAgent: sources.sendToAgent,
          }
        : null;
  }

  bindRuntime(runtime: ChiefOfStaffRuntimeSources): void {
    this.#runtime = runtime;
  }

  #listAgents(): readonly Pick<AgentSummary, "id" | "name" | "title">[] {
    return this.#runtime ? this.#runtime.listAgents() : [];
  }

  #runtimeSnapshot(): AgentRuntimeSnapshot {
    return this.#runtime
      ? this.#runtime.runtimeSnapshot()
      : {
          agents: [],
          activeTurns: [],
          work: [],
          latestMessages: [],
          attentionComplete: true,
          pendingPrompts: [],
          pendingApprovals: [],
          pendingBrowserTakeovers: [],
          failedTurns: [],
        };
  }

  #listConversationReads(): Readonly<Record<string, ConversationReadState>> {
    return this.#runtime ? this.#runtime.listConversationReads() : {};
  }

  #sendToAgent(agentId: string, text: string): Promise<void> {
    if (!this.#runtime) return Promise.reject(new ChiefOfStaffChangeRefused("no-target-agent"));
    return this.#runtime.sendToAgent(agentId, text);
  }

  start(): void {
    this.#running = true;
    this.#scheduleNext();
  }

  stop(): void {
    this.#running = false;
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  snapshot(): ChiefOfStaffSnapshot {
    const stored = this.#sources.store.getSnapshot();
    const agents = this.#listAgents();
    const reportsById = new Map(stored.reports.map((report) => [report.agentId, report]));
    const reports: ChiefOfStaffAgentReport[] = agents.map((agent) => {
      const reporting = isReportingAgent(agent.id, stored.config);
      const existing = reportsById.get(agent.id);
      if (!reporting) {
        return {
          agentId: agent.id,
          agentName: agent.name,
          reporting: false,
          status: "direct",
          signalCount: 0,
          summary: existing?.summary ?? "",
          checkedAt: existing?.checkedAt ?? null,
        };
      }
      return (
        existing ?? {
          agentId: agent.id,
          agentName: agent.name,
          reporting: true,
          status: "checked",
          signalCount: 0,
          summary: "",
          checkedAt: stored.lastLookedAt,
        }
      );
    });
    return { ...stored, reports };
  }

  needsYouCount(keep?: (agentId: string) => boolean): number {
    return this.#sources.store.needsYouCount(keep);
  }

  readonly lookNow = Effect.fn("ChiefOfStaff.lookNow")(function* (this: ChiefOfStaffService) {
    const nowMs = (this.#sources.now ?? Date.now)();
    const checkedAt = new Date(nowMs).toISOString();
    const current = this.#sources.store.getSnapshot();
    const agents = this.#listAgents();
    const runtime = this.#runtimeSnapshot();
    const reads = this.#listConversationReads();

    const approvalsByAgent = new Map<string, AgentRuntimeSnapshot["pendingApprovals"]>();
    for (const approval of runtime.pendingApprovals) {
      const list = approvalsByAgent.get(approval.agentId) ?? [];
      list.push(approval);
      approvalsByAgent.set(approval.agentId, list);
    }

    const promptsByAgent = new Map<string, AgentRuntimeSnapshot["pendingPrompts"]>();
    for (const prompt of runtime.pendingPrompts) {
      const list = promptsByAgent.get(prompt.agentId) ?? [];
      list.push(prompt);
      promptsByAgent.set(prompt.agentId, list);
    }

    const takeoversByAgent = new Map<string, AgentRuntimeSnapshot["pendingBrowserTakeovers"]>();
    for (const takeover of runtime.pendingBrowserTakeovers) {
      const list = takeoversByAgent.get(takeover.agentId) ?? [];
      list.push(takeover);
      takeoversByAgent.set(takeover.agentId, list);
    }

    const failedByAgent = new Map<string, string>();
    for (const failed of runtime.failedTurns) {
      failedByAgent.set(failed.agentId, failed.turnId);
    }

    const latestByAgent = new Map<string, AgentRuntimeSnapshot["latestMessages"][number]>();
    for (const latest of runtime.latestMessages) {
      latestByAgent.set(latest.agentId, latest);
    }

    const reports: ChiefOfStaffAgentReport[] = [];
    const discoveredItems: ChiefOfStaffCheckInResult["discoveredItems"] = [];
    let heldBackCount = 0;

    for (const agent of agents) {
      const reporting = isReportingAgent(agent.id, current.config);
      if (!reporting) {
        reports.push({
          agentId: agent.id,
          agentName: agent.name,
          reporting: false,
          status: "direct",
          signalCount: 0,
          summary: "",
          checkedAt,
        });
        continue;
      }

      const source = { agentId: agent.id, agentName: agent.name };
      let signals = 0;
      const summaryParts: string[] = [];

      const agentApprovals = approvalsByAgent.get(agent.id) ?? [];
      for (const approval of agentApprovals) {
        signals += 1;
        const reason = cleanSnippet(
          approval.reason || approval.command || approval.kind || "Waiting for your approval",
        );
        summaryParts.push(reason);
        discoveredItems.push({
          id: `checkin:approval:${agent.id}:${String(approval.requestId)}`,
          kind: "decision",
          title: `${agent.name} needs your approval`,
          summary: reason,
          recommendation: `Review and decide on ${agent.name}'s pending approval.`,
          sourceAgents: [source],
          actionLabel: "Work on it",
          actionPrompt: `Review the pending approval from ${agent.name}: ${reason}`,
          origin: "check_in",
        });
      }

      const agentTakeovers = takeoversByAgent.get(agent.id) ?? [];
      for (const takeover of agentTakeovers) {
        signals += 1;
        const reason = cleanSnippet(takeover.reason || "Waiting for browser takeover");
        summaryParts.push(reason);
        discoveredItems.push({
          id: `checkin:takeover:${agent.id}:${String(takeover.requestId)}`,
          kind: "needs_input",
          title: `${agent.name} needs you in the browser`,
          summary: reason,
          recommendation: `Complete the browser handoff for ${agent.name} so it can proceed.`,
          sourceAgents: [source],
          actionLabel: "Work on it",
          actionPrompt: `Check on ${agent.name}'s browser takeover request: ${reason}`,
          origin: "check_in",
        });
      }

      const agentPrompts = promptsByAgent.get(agent.id) ?? [];
      for (const prompt of agentPrompts) {
        signals += 1;
        const question = cleanSnippet(
          prompt.questions.map((entry) => entry.question).join(" ") || "Waiting for your answer",
        );
        summaryParts.push(question);
        discoveredItems.push({
          id: `checkin:prompt:${agent.id}:${String(prompt.requestId)}`,
          kind: "needs_input",
          title: `${agent.name} has a question for you`,
          summary: question,
          recommendation: `Answer ${agent.name} so it can continue its work.`,
          sourceAgents: [source],
          actionLabel: "Work on it",
          actionPrompt: `Help resolve ${agent.name}'s open question: ${question}`,
          origin: "check_in",
        });
      }

      const failedTurnId = failedByAgent.get(agent.id);
      if (failedTurnId) {
        signals += 1;
        const latest = latestByAgent.get(agent.id);
        const detail = cleanSnippet(latest?.text || `${agent.name}'s last turn failed and needs recovery.`);
        summaryParts.push("Last run failed");
        discoveredItems.push({
          id: `checkin:failed:${agent.id}:${failedTurnId}`,
          kind: "risk",
          title: `${agent.name} hit an error`,
          summary: detail,
          recommendation: `Inspect why ${agent.name} failed and retry or fix the blocker.`,
          sourceAgents: [source],
          actionLabel: "Work on it",
          actionPrompt: `Investigate the failed run on ${agent.name} and propose or run a fix.`,
          origin: "check_in",
        });
      }

      const readState = reads[agent.id];
      const latest = latestByAgent.get(agent.id);
      if (readState && readState.unreadCount > 0 && latest?.text.trim()) {
        signals += 1;
        const snippet = cleanSnippet(latest.text);
        summaryParts.push(snippet);
        discoveredItems.push({
          id: `checkin:unread:${agent.id}:${latest.id}`,
          kind: "opportunity",
          title: `Update from ${agent.name}`,
          summary: snippet,
          recommendation: `Review ${agent.name}'s latest update and choose the next step.`,
          sourceAgents: [source],
          actionLabel: "Work on it",
          actionPrompt: `Follow up on ${agent.name}'s latest update: ${snippet}`,
          origin: "check_in",
        });
      }

      if (signals === 0) heldBackCount += 1;

      reports.push({
        agentId: agent.id,
        agentName: agent.name,
        reporting: true,
        status: "checked",
        signalCount: signals,
        summary: summaryParts[0] ?? "",
        checkedAt,
      });
    }

    const heldBackSummary =
      heldBackCount > 0
        ? heldBackCount === 1
          ? "1 reporting agent had nothing needing you."
          : `${heldBackCount} reporting agents had nothing needing you.`
        : "";

    const next = yield* this.#sources.store.applyCheckIn({
      checkedAt,
      nextLookAt: nextLookIso(nowMs, current.config.intervalMinutes),
      reports,
      discoveredItems,
      heldBackCount,
      heldBackSummary,
    });
    this.#scheduleNext();
    return next;
  }).bind(this);

  readonly change = Effect.fn("ChiefOfStaff.change")(function* (
    this: ChiefOfStaffService,
    action: ChiefOfStaffAction,
    authorize?: (snapshot: ChiefOfStaffSnapshot) => void,
  ) {
    const nowMs = (this.#sources.now ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    if (authorize) {
      const current = this.snapshot();
      yield* storedSync(() => authorize(current));
    }
    switch (action.type) {
      case "look_now":
        return yield* this.lookNow();
      case "configure": {
        const next = yield* this.#sources.store.configure(
          {
            reportingMode: action.reportingMode,
            reportingAgentIds: action.reportingAgentIds,
            chiefAgentId: action.chiefAgentId,
            intervalMinutes: action.intervalMinutes,
          },
          nextLookIso(nowMs, action.intervalMinutes),
        );
        this.#scheduleNext();
        return next;
      }
      case "set_status":
        return yield* this.#sources.store.setStatus(action.itemId, action.status, nowIso);
      case "set_feedback":
        return yield* this.#sources.store.setFeedback(action.itemId, action.feedback, nowIso);
      case "remove_item":
        return yield* this.#sources.store.removeItem(action.itemId);
      case "work_on_item": {
        const current = this.#sources.store.getSnapshot();
        const item = current.items.find((candidate) => candidate.id === action.itemId);
        if (!item)
          return yield* storedSync(() => {
            throw new ChiefOfStaffChangeRefused("unknown-item");
          });
        const targetAgentId = current.config.chiefAgentId ?? item.sourceAgents[0]?.agentId ?? null;
        if (!targetAgentId)
          return yield* storedSync(() => {
            throw new ChiefOfStaffChangeRefused("no-target-agent");
          });
        const updated = yield* this.#sources.store.setStatus(action.itemId, "working", nowIso);
        yield* storedIO(() => this.#sendToAgent(targetAgentId, workPromptForItem(item, action.note)));
        return updated;
      }
    }
  }).bind(this);

  removeAgent(agentId: string): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#sources.store.removeAgent(agentId);
  }

  forAgents(): AgentChiefOfStaff {
    return {
      snapshot: () => this.snapshot(),
      lookNow: () => this.lookNow(),
      upsertItem: (draft) =>
        this.#sources.store.upsertAgentItem(draft, new Date((this.#sources.now ?? Date.now)()).toISOString()),
      setStatus: (itemId, status) =>
        this.#sources.store.setStatus(itemId, status, new Date((this.#sources.now ?? Date.now)()).toISOString()),
      removeAgent: (agentId) => this.#sources.store.removeAgent(agentId),
      resolveAgentNames: (agentIds) => {
        const byId = new Map(this.#listAgents().map((agent) => [agent.id, agent.name]));
        return agentIds.flatMap((agentId) => {
          const agentName = byId.get(agentId);
          return agentName ? [{ agentId, agentName }] : [];
        });
      },
    };
  }

  #scheduleNext(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (!this.#running) return;
    const intervalMinutes = this.#sources.store.getSnapshot().config.intervalMinutes;
    if (intervalMinutes <= 0) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (!this.#running) return;
      void Effect.runPromise(this.lookNow()).catch(() => undefined);
    }, intervalMinutes * 60_000);
  }
}
