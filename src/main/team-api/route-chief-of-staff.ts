import {
  type ChiefOfStaffAction,
  type ChiefOfStaffSnapshot,
  parseChiefOfStaffAction,
  withoutChiefOfStaffAgents,
} from "@openbot/contracts/ipc";
import { CHIEF_OF_STAFF_CAPABILITY, CHIEF_OF_STAFF_ROUTES } from "@openbot/contracts/team-protocol/chief-of-staff-v1";
import { sourceText } from "@openbot/i18n/source";
import { ChiefOfStaffChangeRefused } from "../../backend/chief-of-staff-store";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { TeamApiChiefOfStaff } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAgentLevel } from "./request-helpers";
import { dashboardAgentShown } from "./route-dashboard";

function authorizeAction(
  context: TeamApiRequestContext,
  action: ChiefOfStaffAction,
  snapshot: ChiefOfStaffSnapshot,
  shown: (agentId: string) => boolean,
): void {
  if (action.type === "look_now") return;
  if (action.type === "configure") {
    if (action.chiefAgentId && !shown(action.chiefAgentId)) {
      throw new HttpError(404, sourceText("error.backend.chiefOfStaffItemGone"));
    }
    for (const agentId of action.reportingAgentIds) {
      if (!shown(agentId)) {
        throw new HttpError(404, sourceText("error.backend.chiefOfStaffItemGone"));
      }
    }
    return;
  }
  const item = snapshot.items.find((candidate) => candidate.id === action.itemId);
  if (!item) throw new HttpError(404, sourceText("error.backend.chiefOfStaffItemGone"));
  const visibleSources = item.sourceAgents.filter((source) => shown(source.agentId));
  if (item.sourceAgents.length > 0 && visibleSources.length === 0) {
    throw new HttpError(404, sourceText("error.backend.chiefOfStaffItemGone"));
  }
  const targetAgentId =
    action.type === "work_on_item"
      ? (snapshot.config.chiefAgentId ?? visibleSources[0]?.agentId ?? null)
      : (visibleSources[0]?.agentId ?? null);
  if (targetAgentId) requireAgentLevel(context, targetAgentId, "chat");
}

export async function routeChiefOfStaff(
  context: TeamApiRequestContext,
  chiefOfStaff: TeamApiChiefOfStaff | undefined,
  hiddenAgentIds: ReadonlySet<string>,
  agentIds: () => ReadonlySet<string>,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  if (method !== "POST" || !Object.values(CHIEF_OF_STAFF_ROUTES).some((path) => path === url.pathname)) {
    return "unmatched";
  }
  if (!chiefOfStaff || !capabilities.has(CHIEF_OF_STAFF_CAPABILITY)) {
    throw new HttpError(400, sourceText("error.team.chiefOfStaffUnsupported"));
  }
  const body = await readJson(request);
  const shown = dashboardAgentShown(member.role, hiddenAgentIds, agentIds);
  const visible = (snapshot: ChiefOfStaffSnapshot) => withoutChiefOfStaffAgents(snapshot, shown);
  if (url.pathname === CHIEF_OF_STAFF_ROUTES.read) return json(200, visible(chiefOfStaff.snapshot()));
  const action = parseChiefOfStaffAction(body);
  try {
    const snapshot = await runCauseEffect(
      chiefOfStaff.change(action, (current) => authorizeAction(context, action, current, shown)),
    );
    return json(200, visible(snapshot));
  } catch (error) {
    if (error instanceof ChiefOfStaffChangeRefused) {
      throw new HttpError(error.reason === "unknown-item" ? 404 : 400, error.message);
    }
    throw error;
  }
}
