import {
  type ChiefOfStaffAction,
  type ChiefOfStaffAgentReport,
  type ChiefOfStaffItem,
  decodeChiefOfStaffSnapshot,
  parseChiefOfStaffAction,
} from "../ipc-chief-of-staff";
import { isDynamicRecord } from "../runtime-values";
import { type AdminDecoder, adminRoute, empty, type OptionalRouteCodec } from "./admin-wire";
import type { TeamProtocolV2Json } from "./webrtc-framing";

export const CHIEF_OF_STAFF_CAPABILITY = "chief-of-staff-v1";
export const CHIEF_OF_STAFF_ROUTES = {
  read: "/v1/chief-of-staff",
  actions: "/v1/chief-of-staff/actions",
} as const;

export type ChiefOfStaffEvent = { type: "chief-of-staff-changed"; needsYou: number };

export function chiefOfStaffEvent(value: unknown): ChiefOfStaffEvent | null {
  if (!isDynamicRecord(value) || value.type !== "chief-of-staff-changed") return null;
  const needsYou = value.needsYou;
  if (typeof needsYou !== "number" || !Number.isSafeInteger(needsYou) || needsYou < 0) return null;
  return { type: "chief-of-staff-changed", needsYou };
}

function reportJson(report: ChiefOfStaffAgentReport): TeamProtocolV2Json {
  return {
    agentId: report.agentId,
    agentName: report.agentName,
    reporting: report.reporting,
    status: report.status,
    signalCount: report.signalCount,
    summary: report.summary,
    checkedAt: report.checkedAt,
  };
}

function itemJson(item: ChiefOfStaffItem): TeamProtocolV2Json {
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    summary: item.summary,
    recommendation: item.recommendation,
    status: item.status,
    feedback: item.feedback,
    sourceAgents: item.sourceAgents.map((source) => ({ agentId: source.agentId, agentName: source.agentName })),
    actionLabel: item.actionLabel,
    actionPrompt: item.actionPrompt,
    origin: item.origin,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function actionJson(action: ChiefOfStaffAction): TeamProtocolV2Json {
  switch (action.type) {
    case "look_now":
      return { type: action.type };
    case "configure":
      return {
        type: action.type,
        reportingMode: action.reportingMode,
        reportingAgentIds: [...action.reportingAgentIds],
        chiefAgentId: action.chiefAgentId,
        intervalMinutes: action.intervalMinutes,
      };
    case "set_status":
      return { type: action.type, itemId: action.itemId, status: action.status };
    case "set_feedback":
      return { type: action.type, itemId: action.itemId, feedback: action.feedback };
    case "remove_item":
      return { type: action.type, itemId: action.itemId };
    case "work_on_item":
      return action.note !== undefined
        ? { type: action.type, itemId: action.itemId, note: action.note }
        : { type: action.type, itemId: action.itemId };
  }
}

const snapshot: AdminDecoder = (input) => {
  const decoded = decodeChiefOfStaffSnapshot(input);
  return {
    revision: decoded.revision,
    config: {
      reportingMode: decoded.config.reportingMode,
      reportingAgentIds: [...decoded.config.reportingAgentIds],
      chiefAgentId: decoded.config.chiefAgentId,
      intervalMinutes: decoded.config.intervalMinutes,
    },
    lastLookedAt: decoded.lastLookedAt,
    nextLookAt: decoded.nextLookAt,
    reports: decoded.reports.map(reportJson),
    items: decoded.items.map(itemJson),
    heldBackCount: decoded.heldBackCount,
    heldBackSummary: decoded.heldBackSummary,
  };
};

const action: AdminDecoder = (input) => actionJson(parseChiefOfStaffAction(input));

export const CHIEF_OF_STAFF_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [CHIEF_OF_STAFF_ROUTES.read, adminRoute(empty, snapshot)],
  [CHIEF_OF_STAFF_ROUTES.actions, adminRoute(action, snapshot)],
]);
