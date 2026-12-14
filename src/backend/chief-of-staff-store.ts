import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  CHIEF_OF_STAFF_LIMITS,
  type ChiefOfStaffAgentReport,
  type ChiefOfStaffConfig,
  type ChiefOfStaffItem,
  type ChiefOfStaffItemFeedback,
  type ChiefOfStaffItemKind,
  type ChiefOfStaffItemStatus,
  type ChiefOfStaffSnapshot,
  type ChiefOfStaffSourceAgent,
  chiefOfStaffNeedsYouCount,
  decodeChiefOfStaffSnapshot,
  emptyChiefOfStaffSnapshot,
} from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Semaphore } from "effect";
import { writeFileAtomically } from "./atomic-json-file";
import { StoredStateFailure, storedIO, storedSync } from "./stored-state-effects";
import { readVersionedJsonFile, type VersionedJsonFormat } from "./versioned-json-store";

export const CHIEF_OF_STAFF_FILE = "openbot-chief-of-staff-v1.json";

const STORED_VERSION = 1;

const CHIEF_OF_STAFF_FORMAT: VersionedJsonFormat<ChiefOfStaffSnapshot> = {
  current: STORED_VERSION,
  releases: {
    1: ({ version: _version, ...rest }) => decodeChiefOfStaffSnapshot(rest),
  },
};

export type ChiefOfStaffRefusalReason = "unknown-item" | "item-limit" | "no-target-agent";

export class ChiefOfStaffChangeRefused extends Error {
  readonly reason: ChiefOfStaffRefusalReason;

  constructor(reason: ChiefOfStaffRefusalReason) {
    super(refusalText(reason));
    this.name = "ChiefOfStaffChangeRefused";
    this.reason = reason;
  }
}

function refusalText(reason: ChiefOfStaffRefusalReason): string {
  switch (reason) {
    case "unknown-item":
      return sourceText("error.backend.chiefOfStaffItemGone");
    case "item-limit":
      return sourceText("error.backend.chiefOfStaffItemLimit", { limit: CHIEF_OF_STAFF_LIMITS.items });
    case "no-target-agent":
      return sourceText("error.backend.chiefOfStaffNoTargetAgent");
  }
}

export interface ChiefOfStaffCheckInResult {
  checkedAt: string;
  nextLookAt: string | null;
  reports: ChiefOfStaffAgentReport[];
  discoveredItems: Omit<ChiefOfStaffItem, "status" | "feedback" | "createdAt" | "updatedAt">[];
  heldBackCount: number;
  heldBackSummary: string;
}

export interface ChiefOfStaffAgentItemDraft {
  id: string;
  kind: ChiefOfStaffItemKind;
  title: string;
  summary: string;
  recommendation: string;
  sourceAgents: ChiefOfStaffSourceAgent[];
  actionLabel: string;
  actionPrompt: string;
}

function truncate(text: string, limit: number): string {
  const trimmed = text.trim();
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`;
}

export class ChiefOfStaffStore {
  readonly #path: string;
  #writePath: string;
  #snapshot: ChiefOfStaffSnapshot = emptyChiefOfStaffSnapshot();
  readonly #operationQueue = Semaphore.makeUnsafe(1);
  readonly #listeners = new Set<() => void>();

  constructor(path: string) {
    this.#path = path;
    this.#writePath = path;
  }

  initialize() {
    return Effect.gen({ self: this }, function* () {
      yield* storedIO(() => mkdir(dirname(this.#path), { recursive: true, mode: 0o700 }));
      const loaded = yield* readVersionedJsonFile(this.#path, CHIEF_OF_STAFF_FORMAT);
      this.#writePath = loaded.writePath;
      this.#snapshot = loaded.value ?? emptyChiefOfStaffSnapshot();
    });
  }

  getSnapshot(): ChiefOfStaffSnapshot {
    return structuredClone(this.#snapshot);
  }

  needsYouCount(keep?: (agentId: string) => boolean): number {
    if (!keep) return chiefOfStaffNeedsYouCount(this.#snapshot);
    let count = 0;
    for (const item of this.#snapshot.items) {
      if (item.status !== "needs_you") continue;
      if (item.origin === "agent" || item.sourceAgents.some((source) => keep(source.agentId))) count += 1;
    }
    return count;
  }

  onChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  reconcileAgents(agentIds: Pick<ReadonlySet<string>, "has">): Effect.Effect<void, StoredStateFailure> {
    return Effect.gen({ self: this }, function* () {
      const gone = new Set<string>();
      if (this.#snapshot.config.chiefAgentId && !agentIds.has(this.#snapshot.config.chiefAgentId)) {
        gone.add(this.#snapshot.config.chiefAgentId);
      }
      for (const agentId of this.#snapshot.config.reportingAgentIds) {
        if (!agentIds.has(agentId)) gone.add(agentId);
      }
      for (const report of this.#snapshot.reports) {
        if (!agentIds.has(report.agentId)) gone.add(report.agentId);
      }
      for (const item of this.#snapshot.items) {
        for (const source of item.sourceAgents) {
          if (!agentIds.has(source.agentId)) gone.add(source.agentId);
        }
      }
      for (const agentId of gone) yield* this.removeAgent(agentId);
    });
  }

  configure(
    config: ChiefOfStaffConfig,
    nextLookAt: string | null,
  ): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => ({
      ...current,
      revision: current.revision + 1,
      config: {
        reportingMode: config.reportingMode,
        reportingAgentIds: [...new Set(config.reportingAgentIds)],
        chiefAgentId: config.chiefAgentId,
        intervalMinutes: config.intervalMinutes,
      },
      nextLookAt,
    }));
  }

  applyCheckIn(result: ChiefOfStaffCheckInResult): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      const existingById = new Map(current.items.map((item) => [item.id, item]));
      const nextCheckInIds = new Set<string>();
      const mergedItems: ChiefOfStaffItem[] = [];

      for (const discovered of result.discoveredItems) {
        nextCheckInIds.add(discovered.id);
        const prior = existingById.get(discovered.id);
        mergedItems.push({
          ...discovered,
          title: truncate(discovered.title, CHIEF_OF_STAFF_LIMITS.title),
          summary: truncate(discovered.summary, CHIEF_OF_STAFF_LIMITS.summary),
          recommendation: truncate(discovered.recommendation, CHIEF_OF_STAFF_LIMITS.recommendation),
          actionLabel: truncate(discovered.actionLabel, CHIEF_OF_STAFF_LIMITS.actionLabel),
          actionPrompt: truncate(discovered.actionPrompt, CHIEF_OF_STAFF_LIMITS.actionPrompt),
          status: prior ? prior.status : "needs_you",
          feedback: prior ? prior.feedback : null,
          createdAt: prior ? prior.createdAt : result.checkedAt,
          updatedAt: result.checkedAt,
        });
      }

      for (const prior of current.items) {
        if (nextCheckInIds.has(prior.id)) continue;
        if (prior.origin === "agent" || prior.status === "working" || prior.status === "done") {
          mergedItems.push(prior);
        }
      }

      return {
        ...current,
        revision: current.revision + 1,
        lastLookedAt: result.checkedAt,
        nextLookAt: result.nextLookAt,
        reports: result.reports.slice(0, CHIEF_OF_STAFF_LIMITS.reports),
        items: mergedItems.slice(0, CHIEF_OF_STAFF_LIMITS.items),
        heldBackCount: result.heldBackCount,
        heldBackSummary: truncate(result.heldBackSummary, CHIEF_OF_STAFF_LIMITS.heldBackSummary),
      };
    });
  }

  upsertAgentItem(
    draft: ChiefOfStaffAgentItemDraft,
    nowIso: string,
  ): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      const index = current.items.findIndex((item) => item.id === draft.id);
      if (index === -1 && current.items.length >= CHIEF_OF_STAFF_LIMITS.items) {
        throw new ChiefOfStaffChangeRefused("item-limit");
      }
      const prior = index === -1 ? null : current.items[index];
      const nextItem: ChiefOfStaffItem = {
        id: draft.id,
        kind: draft.kind,
        title: truncate(draft.title, CHIEF_OF_STAFF_LIMITS.title),
        summary: truncate(draft.summary, CHIEF_OF_STAFF_LIMITS.summary),
        recommendation: truncate(draft.recommendation, CHIEF_OF_STAFF_LIMITS.recommendation),
        status: prior ? prior.status : "needs_you",
        feedback: prior ? prior.feedback : null,
        sourceAgents: draft.sourceAgents.slice(0, CHIEF_OF_STAFF_LIMITS.sourceAgents),
        actionLabel: truncate(draft.actionLabel, CHIEF_OF_STAFF_LIMITS.actionLabel),
        actionPrompt: truncate(draft.actionPrompt, CHIEF_OF_STAFF_LIMITS.actionPrompt),
        origin: "agent",
        createdAt: prior ? prior.createdAt : nowIso,
        updatedAt: nowIso,
      };
      const items =
        index === -1
          ? [nextItem, ...current.items]
          : current.items.map((item, position) => (position === index ? nextItem : item));
      return {
        ...current,
        revision: current.revision + 1,
        items,
      };
    });
  }

  setStatus(
    itemId: string,
    status: ChiefOfStaffItemStatus,
    nowIso: string,
  ): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      if (!current.items.some((item) => item.id === itemId)) throw new ChiefOfStaffChangeRefused("unknown-item");
      return {
        ...current,
        revision: current.revision + 1,
        items: current.items.map((item) => (item.id === itemId ? { ...item, status, updatedAt: nowIso } : item)),
      };
    });
  }

  setFeedback(
    itemId: string,
    feedback: ChiefOfStaffItemFeedback,
    nowIso: string,
  ): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      if (!current.items.some((item) => item.id === itemId)) throw new ChiefOfStaffChangeRefused("unknown-item");
      return {
        ...current,
        revision: current.revision + 1,
        items: current.items.map((item) => (item.id === itemId ? { ...item, feedback, updatedAt: nowIso } : item)),
      };
    });
  }

  removeItem(itemId: string): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      if (!current.items.some((item) => item.id === itemId)) throw new ChiefOfStaffChangeRefused("unknown-item");
      return {
        ...current,
        revision: current.revision + 1,
        items: current.items.filter((item) => item.id !== itemId),
      };
    });
  }

  removeAgent(agentId: string): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#update((current) => {
      const hadConfig = current.config.reportingAgentIds.includes(agentId) || current.config.chiefAgentId === agentId;
      const hadReport = current.reports.some((report) => report.agentId === agentId);
      const hadItem = current.items.some((item) => item.sourceAgents.some((source) => source.agentId === agentId));
      if (!hadConfig && !hadReport && !hadItem) return current;
      const items = current.items
        .map((item) => ({
          ...item,
          sourceAgents: item.sourceAgents.filter((source) => source.agentId !== agentId),
        }))
        .filter((item) => item.sourceAgents.length > 0 || item.origin === "agent");
      return {
        ...current,
        revision: current.revision + 1,
        config: {
          ...current.config,
          reportingAgentIds: current.config.reportingAgentIds.filter((id) => id !== agentId),
          chiefAgentId: current.config.chiefAgentId === agentId ? null : current.config.chiefAgentId,
        },
        reports: current.reports.filter((report) => report.agentId !== agentId),
        items,
      };
    });
  }

  #update(
    transform: (current: ChiefOfStaffSnapshot) => ChiefOfStaffSnapshot,
  ): Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure> {
    return this.#operationQueue.withPermit(
      Effect.gen({ self: this }, function* () {
        const next = yield* storedSync(() => decodeChiefOfStaffSnapshot(transform(this.#snapshot)));
        if (next.revision === this.#snapshot.revision) return structuredClone(this.#snapshot);
        yield* writeFileAtomically(
          this.#writePath,
          `${JSON.stringify({ version: STORED_VERSION, ...next }, null, 2)}\n`,
        ).pipe(Effect.mapError(({ cause }) => new StoredStateFailure({ cause })));
        this.#snapshot = next;
        for (const listener of this.#listeners) listener();
        return structuredClone(next);
      }),
    );
  }
}
