import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  CHIEF_OF_STAFF_ITEM_KINDS,
  CHIEF_OF_STAFF_ITEM_STATUSES,
  CHIEF_OF_STAFF_LIMITS,
  type ChiefOfStaffItemStatus,
  type ChiefOfStaffSnapshot,
  type ChiefOfStaffSourceAgent,
} from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { z } from "zod";
import { type ChiefOfStaffAgentItemDraft, ChiefOfStaffChangeRefused } from "../chief-of-staff-store";
import type { StoredStateFailure } from "../stored-state-effects";
import { type OpenBotToolResponse, openBotToolFailure, openBotToolResult } from "./routine-tools";

export interface AgentChiefOfStaff {
  snapshot: () => ChiefOfStaffSnapshot;
  lookNow: () => Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure>;
  upsertItem: (draft: ChiefOfStaffAgentItemDraft) => Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure>;
  setStatus: (
    itemId: string,
    status: ChiefOfStaffItemStatus,
  ) => Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure>;
  removeAgent: (agentId: string) => Effect.Effect<ChiefOfStaffSnapshot, StoredStateFailure>;
  resolveAgentNames: (agentIds: readonly string[]) => ChiefOfStaffSourceAgent[];
}

const CHIEF_OF_STAFF_TOOL_ACTIONS = ["check_in", "list", "upsert_item", "set_status"] as const;

export const chiefOfStaffToolSchema = z.strictObject({
  action: z.enum(CHIEF_OF_STAFF_TOOL_ACTIONS),
  itemId: z.string().min(1).max(160).optional(),
  kind: z.enum(CHIEF_OF_STAFF_ITEM_KINDS).optional(),
  title: z.string().min(1).max(CHIEF_OF_STAFF_LIMITS.title).optional(),
  summary: z.string().max(CHIEF_OF_STAFF_LIMITS.summary).optional(),
  recommendation: z.string().max(CHIEF_OF_STAFF_LIMITS.recommendation).optional(),
  sourceAgentIds: z
    .array(z.string().min(1).max(INPUT_LIMITS.identifier))
    .max(CHIEF_OF_STAFF_LIMITS.sourceAgents)
    .optional(),
  actionLabel: z.string().max(CHIEF_OF_STAFF_LIMITS.actionLabel).optional(),
  actionPrompt: z.string().max(CHIEF_OF_STAFF_LIMITS.actionPrompt).optional(),
  status: z.enum(CHIEF_OF_STAFF_ITEM_STATUSES).optional(),
});

type ChiefOfStaffToolArguments = z.infer<typeof chiefOfStaffToolSchema>;

const SAVE_FAILED = "RoBots could not save Chief of Staff.";

export const CHIEF_OF_STAFF_TOOL_DESCRIPTION =
  "Chief of Staff briefing across reporting agents. check_in scans reporting agents now and returns reports and items. list returns the current briefing. upsert_item publishes or updates an item (kind, title, summary, recommendation, sourceAgentIds, actionLabel, actionPrompt). set_status marks an item needs_you, working, done, or dismissed.";

export const runChiefOfStaffTool = Effect.fn("ChiefOfStaffTool.run")(function* (
  chiefOfStaff: AgentChiefOfStaff,
  senderAgentId: string,
  args: ChiefOfStaffToolArguments,
  makeId: () => string,
): Effect.fn.Return<OpenBotToolResponse> {
  if (args.action === "list") {
    return openBotToolResult(chiefOfStaff.snapshot());
  }
  if (args.action === "check_in") {
    return yield* chiefOfStaff.lookNow().pipe(
      Effect.map((snapshot) => openBotToolResult(snapshot)),
      Effect.catch(() => Effect.succeed(openBotToolFailure(SAVE_FAILED))),
    );
  }
  if (args.action === "set_status") {
    if (!args.itemId || !args.status) {
      return openBotToolFailure("set_status requires itemId and status.");
    }
    return yield* chiefOfStaff.setStatus(args.itemId, args.status).pipe(
      Effect.map((snapshot) =>
        openBotToolResult({ itemId: args.itemId, status: args.status, revision: snapshot.revision }),
      ),
      Effect.catch((error) =>
        Effect.succeed(
          openBotToolFailure(error.cause instanceof ChiefOfStaffChangeRefused ? error.cause.message : SAVE_FAILED),
        ),
      ),
    );
  }
  if (!args.title || !args.kind) {
    return openBotToolFailure("upsert_item requires kind and title.");
  }
  const sourceIds = args.sourceAgentIds?.length ? args.sourceAgentIds : [senderAgentId];
  const sourceAgents = chiefOfStaff.resolveAgentNames(sourceIds);
  const itemId = args.itemId ?? `agent:${makeId()}`;
  return yield* chiefOfStaff
    .upsertItem({
      id: itemId,
      kind: args.kind,
      title: args.title,
      summary: args.summary ?? "",
      recommendation: args.recommendation ?? "",
      sourceAgents,
      actionLabel: args.actionLabel ?? "Work on it",
      actionPrompt: args.actionPrompt ?? args.title,
    })
    .pipe(
      Effect.map((snapshot) => openBotToolResult({ itemId, revision: snapshot.revision })),
      Effect.catch((error) =>
        Effect.succeed(
          openBotToolFailure(error.cause instanceof ChiefOfStaffChangeRefused ? error.cause.message : SAVE_FAILED),
        ),
      ),
    );
});
