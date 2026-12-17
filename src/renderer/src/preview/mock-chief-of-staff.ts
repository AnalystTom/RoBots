import { type ChiefOfStaffSnapshot, chiefOfStaffNeedsYouCount, type StorageDesktopApi } from "@openbot/contracts/ipc";

const NOW = "2026-12-14T16:40:00.000Z";
const NEXT = "2026-12-14T20:40:00.000Z";

export const MOCK_CHIEF_OF_STAFF: ChiefOfStaffSnapshot = {
  revision: 4,
  config: {
    reportingMode: "all",
    reportingAgentIds: [],
    chiefAgentId: "chief",
    intervalMinutes: 240,
  },
  lastLookedAt: NOW,
  nextLookAt: NEXT,
  reports: [
    {
      agentId: "chief",
      agentName: "Chief of Staff",
      reporting: false,
      status: "direct",
      signalCount: 0,
      summary: "",
      checkedAt: NOW,
    },
    {
      agentId: "researcher",
      agentName: "Researcher",
      reporting: true,
      status: "checked",
      signalCount: 2,
      summary: "Found three enterprise teams asking for self-hosted SSO.",
      checkedAt: NOW,
    },
    {
      agentId: "ops",
      agentName: "Ops Engineer",
      reporting: true,
      status: "checked",
      signalCount: 1,
      summary: "Nightly backup job hit rate limit on eu-west bucket.",
      checkedAt: NOW,
    },
  ],
  items: [
    {
      id: "mock-opportunity-1",
      kind: "opportunity",
      title: "Three enterprise leads requested self-hosted SSO this week",
      summary:
        "Inbound conversations from Northstar, Halcyon, and Vektor all asked for SAML SSO before signing annual seats.",
      recommendation: "Reply with the Q1 timeline and offer early pilot access.",
      status: "needs_you",
      feedback: null,
      sourceAgents: [{ agentId: "researcher", agentName: "Researcher" }],
      actionLabel: "Work on it",
      actionPrompt: "Draft pilot outreach for the three enterprise teams asking for self-hosted SSO.",
      origin: "agent",
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      id: "mock-decision-1",
      kind: "decision",
      title: "Approve shifting eu-west backup window by 45 minutes",
      summary: "Ops Engineer hit S3 request throttling at 02:00 UTC when analytics exports run simultaneously.",
      recommendation: "Approve the schedule shift to 02:45 UTC to avoid retries.",
      status: "needs_you",
      feedback: null,
      sourceAgents: [{ agentId: "ops", agentName: "Ops Engineer" }],
      actionLabel: "Work on it",
      actionPrompt: "Move the eu-west backup routine to 02:45 UTC and confirm no overlap.",
      origin: "check_in",
      createdAt: NOW,
      updatedAt: NOW,
    },
    {
      id: "mock-working-1",
      kind: "needs_input",
      title: "Review pricing page comparison copy",
      summary: "Researcher compiled competitor pricing tiers for the updated landing page.",
      recommendation: "Confirm whether Team plan keeps unlimited seats.",
      status: "working",
      feedback: "useful",
      sourceAgents: [{ agentId: "researcher", agentName: "Researcher" }],
      actionLabel: "Work on it",
      actionPrompt: "Finalize pricing comparison copy.",
      origin: "agent",
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  heldBackCount: 1,
  heldBackSummary: "1 reporting agent had nothing needing you.",
};

export function createMockChiefOfStaff(
  initial: ChiefOfStaffSnapshot = MOCK_CHIEF_OF_STAFF,
  onChanged: (needsYou: number) => void = () => undefined,
): Pick<StorageDesktopApi, "getChiefOfStaff" | "changeChiefOfStaff"> {
  let snapshot = structuredClone(initial);

  const notify = () => {
    onChanged(chiefOfStaffNeedsYouCount(snapshot));
    return structuredClone(snapshot);
  };

  return {
    getChiefOfStaff: async () => structuredClone(snapshot),
    changeChiefOfStaff: async (action) => {
      const nowIso = new Date().toISOString();
      switch (action.type) {
        case "look_now":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            lastLookedAt: nowIso,
            reports: snapshot.reports.map((report) => ({ ...report, checkedAt: nowIso })),
          };
          return notify();
        case "configure":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            config: {
              reportingMode: action.reportingMode,
              reportingAgentIds: [...action.reportingAgentIds],
              chiefAgentId: action.chiefAgentId,
              intervalMinutes: action.intervalMinutes,
            },
            reports: snapshot.reports.map((report) => {
              const reporting =
                action.chiefAgentId !== report.agentId &&
                (action.reportingMode === "all" || action.reportingAgentIds.includes(report.agentId));
              return { ...report, reporting, status: reporting ? "checked" : "direct" };
            }),
          };
          return notify();
        case "set_status":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            items: snapshot.items.map((item) =>
              item.id === action.itemId ? { ...item, status: action.status, updatedAt: nowIso } : item,
            ),
          };
          return notify();
        case "set_feedback":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            items: snapshot.items.map((item) =>
              item.id === action.itemId ? { ...item, feedback: action.feedback, updatedAt: nowIso } : item,
            ),
          };
          return notify();
        case "remove_item":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            items: snapshot.items.filter((item) => item.id !== action.itemId),
          };
          return notify();
        case "work_on_item":
          snapshot = {
            ...snapshot,
            revision: snapshot.revision + 1,
            items: snapshot.items.map((item) =>
              item.id === action.itemId ? { ...item, status: "working", updatedAt: nowIso } : item,
            ),
          };
          return notify();
      }
    },
  };
}
