import { isIdentifier } from "./ipc-bounded-values";
import { type DynamicRecord, isDynamicRecord, isNumber, isString } from "./runtime-values";

export const CHIEF_OF_STAFF_LIMITS = {
  items: 60,
  reports: 200,
  reportingAgents: 200,
  sourceAgents: 8,
  title: 140,
  summary: 600,
  recommendation: 320,
  actionLabel: 48,
  actionPrompt: 600,
  note: 400,
  agentName: 80,
  heldBackSummary: 240,
} as const;

export const CHIEF_OF_STAFF_ITEM_KINDS = ["opportunity", "decision", "risk", "needs_input"] as const;
export type ChiefOfStaffItemKind = (typeof CHIEF_OF_STAFF_ITEM_KINDS)[number];

export const CHIEF_OF_STAFF_ITEM_STATUSES = ["needs_you", "working", "done", "dismissed"] as const;
export type ChiefOfStaffItemStatus = (typeof CHIEF_OF_STAFF_ITEM_STATUSES)[number];

export const CHIEF_OF_STAFF_FEEDBACKS = ["useful", "not_useful"] as const;
export type ChiefOfStaffItemFeedback = (typeof CHIEF_OF_STAFF_FEEDBACKS)[number] | null;

export const CHIEF_OF_STAFF_REPORTING_MODES = ["all", "selected"] as const;
export type ChiefOfStaffReportingMode = (typeof CHIEF_OF_STAFF_REPORTING_MODES)[number];

export const CHIEF_OF_STAFF_INTERVAL_MINUTES = [0, 60, 240, 1440] as const;
export type ChiefOfStaffIntervalMinutes = (typeof CHIEF_OF_STAFF_INTERVAL_MINUTES)[number];

export const CHIEF_OF_STAFF_AGENT_REPORT_STATUSES = ["checked", "checking", "direct"] as const;
export type ChiefOfStaffAgentReportStatus = (typeof CHIEF_OF_STAFF_AGENT_REPORT_STATUSES)[number];

export const CHIEF_OF_STAFF_ITEM_ORIGINS = ["check_in", "agent"] as const;
export type ChiefOfStaffItemOrigin = (typeof CHIEF_OF_STAFF_ITEM_ORIGINS)[number];

export interface ChiefOfStaffSourceAgent {
  agentId: string;
  agentName: string;
}

export interface ChiefOfStaffAgentReport {
  agentId: string;
  agentName: string;
  reporting: boolean;
  status: ChiefOfStaffAgentReportStatus;
  signalCount: number;
  summary: string;
  checkedAt: string | null;
}

export interface ChiefOfStaffItem {
  id: string;
  kind: ChiefOfStaffItemKind;
  title: string;
  summary: string;
  recommendation: string;
  status: ChiefOfStaffItemStatus;
  feedback: ChiefOfStaffItemFeedback;
  sourceAgents: ChiefOfStaffSourceAgent[];
  actionLabel: string;
  actionPrompt: string;
  origin: ChiefOfStaffItemOrigin;
  createdAt: string;
  updatedAt: string;
}

export interface ChiefOfStaffConfig {
  reportingMode: ChiefOfStaffReportingMode;
  reportingAgentIds: string[];
  chiefAgentId: string | null;
  intervalMinutes: ChiefOfStaffIntervalMinutes;
}

export interface ChiefOfStaffSnapshot {
  revision: number;
  config: ChiefOfStaffConfig;
  lastLookedAt: string | null;
  nextLookAt: string | null;
  reports: ChiefOfStaffAgentReport[];
  items: ChiefOfStaffItem[];
  heldBackCount: number;
  heldBackSummary: string;
}

export type ChiefOfStaffAction =
  | { type: "look_now" }
  | {
      type: "configure";
      reportingMode: ChiefOfStaffReportingMode;
      reportingAgentIds: string[];
      chiefAgentId: string | null;
      intervalMinutes: ChiefOfStaffIntervalMinutes;
    }
  | { type: "set_status"; itemId: string; status: ChiefOfStaffItemStatus }
  | { type: "set_feedback"; itemId: string; feedback: ChiefOfStaffItemFeedback }
  | { type: "remove_item"; itemId: string }
  | { type: "work_on_item"; itemId: string; note?: string };

export const DEFAULT_CHIEF_OF_STAFF_CONFIG: ChiefOfStaffConfig = {
  reportingMode: "all",
  reportingAgentIds: [],
  chiefAgentId: null,
  intervalMinutes: 240,
};

export function emptyChiefOfStaffSnapshot(): ChiefOfStaffSnapshot {
  return {
    revision: 0,
    config: { ...DEFAULT_CHIEF_OF_STAFF_CONFIG, reportingAgentIds: [] },
    lastLookedAt: null,
    nextLookAt: null,
    reports: [],
    items: [],
    heldBackCount: 0,
    heldBackSummary: "",
  };
}

export function chiefOfStaffNeedsYouCount(snapshot: Pick<ChiefOfStaffSnapshot, "items">): number {
  return snapshot.items.filter((item) => item.status === "needs_you").length;
}

export function withoutChiefOfStaffAgents(
  snapshot: ChiefOfStaffSnapshot,
  keep: (agentId: string) => boolean,
): ChiefOfStaffSnapshot {
  const reports = snapshot.reports.filter((report) => keep(report.agentId));
  const items = snapshot.items
    .map((item) => ({
      ...item,
      sourceAgents: item.sourceAgents.filter((source) => keep(source.agentId)),
    }))
    .filter((item) => item.sourceAgents.length > 0 || item.origin === "agent");
  return {
    ...snapshot,
    config: {
      ...snapshot.config,
      reportingAgentIds: snapshot.config.reportingAgentIds.filter(keep),
      chiefAgentId:
        snapshot.config.chiefAgentId && keep(snapshot.config.chiefAgentId) ? snapshot.config.chiefAgentId : null,
    },
    reports,
    items,
  };
}

function invalid(label: string): never {
  throw new Error(`Invalid ${label}.`);
}

function exact(value: unknown, keys: readonly string[], label: string): DynamicRecord {
  if (!isDynamicRecord(value)) invalid(label);
  const allowed = new Set(keys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) invalid(label);
  }
  return value;
}

function boundedText(value: unknown, max: number, label: string, allowEmpty = false): string {
  if (!isString(value)) invalid(label);
  const trimmed = value.trim();
  if ((!allowEmpty && trimmed.length === 0) || trimmed.length > max) invalid(label);
  return trimmed;
}

function identifier(value: unknown, label: string): string {
  if (!isIdentifier(value)) invalid(label);
  return value;
}

function itemIdentifier(value: unknown, label: string): string {
  if (!isString(value) || value.length === 0 || value.length > 160 || !/^[A-Za-z0-9:._-]+$/u.test(value))
    invalid(label);
  return value;
}

function isoTimeOrNull(value: unknown, label: string): string | null {
  if (value === null) return null;
  if (!isString(value) || value.length > 64 || Number.isNaN(Date.parse(value))) invalid(label);
  return value;
}

function isoTime(value: unknown, label: string): string {
  const parsed = isoTimeOrNull(value, label);
  if (parsed === null) invalid(label);
  return parsed;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (!isNumber(value) || !Number.isSafeInteger(value) || value < 0) invalid(label);
  return value;
}

function enumValue<T extends string | number>(value: unknown, allowed: readonly T[], label: string): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) invalid(label);
  return match;
}

function decodeSourceAgent(value: unknown): ChiefOfStaffSourceAgent {
  const input = exact(value, ["agentId", "agentName"], "chief of staff source agent");
  return {
    agentId: identifier(input.agentId, "chief of staff source agent"),
    agentName: boundedText(input.agentName, CHIEF_OF_STAFF_LIMITS.agentName, "chief of staff source agent name"),
  };
}

function decodeAgentReport(value: unknown): ChiefOfStaffAgentReport {
  const input = exact(
    value,
    ["agentId", "agentName", "reporting", "status", "signalCount", "summary", "checkedAt"],
    "chief of staff agent report",
  );
  if (typeof input.reporting !== "boolean") invalid("chief of staff reporting flag");
  return {
    agentId: identifier(input.agentId, "chief of staff report agent"),
    agentName: boundedText(input.agentName, CHIEF_OF_STAFF_LIMITS.agentName, "chief of staff report agent name"),
    reporting: input.reporting,
    status: enumValue(input.status, CHIEF_OF_STAFF_AGENT_REPORT_STATUSES, "chief of staff report status"),
    signalCount: nonNegativeInt(input.signalCount, "chief of staff signal count"),
    summary: boundedText(input.summary, CHIEF_OF_STAFF_LIMITS.summary, "chief of staff report summary", true),
    checkedAt: isoTimeOrNull(input.checkedAt, "chief of staff report time"),
  };
}

function decodeItem(value: unknown): ChiefOfStaffItem {
  const input = exact(
    value,
    [
      "id",
      "kind",
      "title",
      "summary",
      "recommendation",
      "status",
      "feedback",
      "sourceAgents",
      "actionLabel",
      "actionPrompt",
      "origin",
      "createdAt",
      "updatedAt",
    ],
    "chief of staff item",
  );
  if (!Array.isArray(input.sourceAgents) || input.sourceAgents.length > CHIEF_OF_STAFF_LIMITS.sourceAgents) {
    invalid("chief of staff item source agents");
  }
  const feedback =
    input.feedback === null ? null : enumValue(input.feedback, CHIEF_OF_STAFF_FEEDBACKS, "chief of staff feedback");
  return {
    id: itemIdentifier(input.id, "chief of staff item"),
    kind: enumValue(input.kind, CHIEF_OF_STAFF_ITEM_KINDS, "chief of staff item kind"),
    title: boundedText(input.title, CHIEF_OF_STAFF_LIMITS.title, "chief of staff item title"),
    summary: boundedText(input.summary, CHIEF_OF_STAFF_LIMITS.summary, "chief of staff item summary", true),
    recommendation: boundedText(
      input.recommendation,
      CHIEF_OF_STAFF_LIMITS.recommendation,
      "chief of staff recommendation",
      true,
    ),
    status: enumValue(input.status, CHIEF_OF_STAFF_ITEM_STATUSES, "chief of staff item status"),
    feedback,
    sourceAgents: input.sourceAgents.map(decodeSourceAgent),
    actionLabel: boundedText(input.actionLabel, CHIEF_OF_STAFF_LIMITS.actionLabel, "chief of staff action label", true),
    actionPrompt: boundedText(
      input.actionPrompt,
      CHIEF_OF_STAFF_LIMITS.actionPrompt,
      "chief of staff action prompt",
      true,
    ),
    origin: enumValue(input.origin, CHIEF_OF_STAFF_ITEM_ORIGINS, "chief of staff item origin"),
    createdAt: isoTime(input.createdAt, "chief of staff item created time"),
    updatedAt: isoTime(input.updatedAt, "chief of staff item updated time"),
  };
}

function decodeConfig(value: unknown): ChiefOfStaffConfig {
  const input = exact(
    value,
    ["reportingMode", "reportingAgentIds", "chiefAgentId", "intervalMinutes"],
    "chief of staff config",
  );
  if (
    !Array.isArray(input.reportingAgentIds) ||
    input.reportingAgentIds.length > CHIEF_OF_STAFF_LIMITS.reportingAgents
  ) {
    invalid("chief of staff reporting agents");
  }
  const reportingAgentIds = [
    ...new Set(input.reportingAgentIds.map((id) => identifier(id, "chief of staff reporting agent"))),
  ];
  return {
    reportingMode: enumValue(input.reportingMode, CHIEF_OF_STAFF_REPORTING_MODES, "chief of staff reporting mode"),
    reportingAgentIds,
    chiefAgentId: input.chiefAgentId === null ? null : identifier(input.chiefAgentId, "chief of staff agent"),
    intervalMinutes: enumValue(input.intervalMinutes, CHIEF_OF_STAFF_INTERVAL_MINUTES, "chief of staff interval"),
  };
}

export function decodeChiefOfStaffSnapshot(value: unknown): ChiefOfStaffSnapshot {
  const input = exact(
    value,
    ["revision", "config", "lastLookedAt", "nextLookAt", "reports", "items", "heldBackCount", "heldBackSummary"],
    "chief of staff snapshot",
  );
  if (!Array.isArray(input.reports) || input.reports.length > CHIEF_OF_STAFF_LIMITS.reports) {
    invalid("chief of staff reports");
  }
  if (!Array.isArray(input.items) || input.items.length > CHIEF_OF_STAFF_LIMITS.items) {
    invalid("chief of staff items");
  }
  return {
    revision: nonNegativeInt(input.revision, "chief of staff revision"),
    config: decodeConfig(input.config),
    lastLookedAt: isoTimeOrNull(input.lastLookedAt, "chief of staff last looked time"),
    nextLookAt: isoTimeOrNull(input.nextLookAt, "chief of staff next look time"),
    reports: input.reports.map(decodeAgentReport),
    items: input.items.map(decodeItem),
    heldBackCount: nonNegativeInt(input.heldBackCount, "chief of staff held back count"),
    heldBackSummary: boundedText(
      input.heldBackSummary,
      CHIEF_OF_STAFF_LIMITS.heldBackSummary,
      "chief of staff held back summary",
      true,
    ),
  };
}

export function decodeOptionalChiefOfStaffSnapshot(value: unknown): ChiefOfStaffSnapshot | null {
  return value === null ? null : decodeChiefOfStaffSnapshot(value);
}

export function parseChiefOfStaffAction(value: unknown): ChiefOfStaffAction {
  if (!isDynamicRecord(value)) invalid("chief of staff action");
  switch (value.type) {
    case "look_now":
      exact(value, ["type"], "chief of staff action");
      return { type: "look_now" };
    case "configure": {
      const input = exact(
        value,
        ["type", "reportingMode", "reportingAgentIds", "chiefAgentId", "intervalMinutes"],
        "chief of staff configure action",
      );
      const config = decodeConfig({
        reportingMode: input.reportingMode,
        reportingAgentIds: input.reportingAgentIds,
        chiefAgentId: input.chiefAgentId,
        intervalMinutes: input.intervalMinutes,
      });
      return { type: "configure", ...config };
    }
    case "set_status": {
      const input = exact(value, ["type", "itemId", "status"], "chief of staff status action");
      return {
        type: "set_status",
        itemId: itemIdentifier(input.itemId, "chief of staff item"),
        status: enumValue(input.status, CHIEF_OF_STAFF_ITEM_STATUSES, "chief of staff item status"),
      };
    }
    case "set_feedback": {
      const input = exact(value, ["type", "itemId", "feedback"], "chief of staff feedback action");
      return {
        type: "set_feedback",
        itemId: itemIdentifier(input.itemId, "chief of staff item"),
        feedback:
          input.feedback === null
            ? null
            : enumValue(input.feedback, CHIEF_OF_STAFF_FEEDBACKS, "chief of staff feedback"),
      };
    }
    case "remove_item": {
      const input = exact(value, ["type", "itemId"], "chief of staff remove action");
      return {
        type: "remove_item",
        itemId: itemIdentifier(input.itemId, "chief of staff item"),
      };
    }
    case "work_on_item": {
      const input = exact(value, ["type", "itemId", "note"], "chief of staff work action");
      const action: ChiefOfStaffAction = {
        type: "work_on_item",
        itemId: itemIdentifier(input.itemId, "chief of staff item"),
      };
      if (input.note !== undefined) {
        action.note = boundedText(input.note, CHIEF_OF_STAFF_LIMITS.note, "chief of staff note", true);
      }
      return action;
    }
    default:
      return invalid("chief of staff action");
  }
}
