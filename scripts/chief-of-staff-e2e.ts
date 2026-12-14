import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgentRuntimeSnapshot,
  type AgentSummary,
  type ChiefOfStaffSnapshot,
  type ConversationReadState,
  decodeChiefOfStaffSnapshot,
} from "@openbot/contracts/ipc";
import { CHIEF_OF_STAFF_CAPABILITY, CHIEF_OF_STAFF_ROUTES } from "@openbot/contracts/team-protocol/chief-of-staff-v1";
import { chiefOfStaffToolSchema, runChiefOfStaffTool } from "../src/backend/agent/chief-of-staff-tools";
import { CHIEF_OF_STAFF_FILE, ChiefOfStaffStore } from "../src/backend/chief-of-staff-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { ChiefOfStaffService } from "../src/main/chief-of-staff-service";
import { HttpError } from "../src/main/team-api/http-error";
import type { TeamApiRequestContext } from "../src/main/team-api/request-context";
import { routeChiefOfStaff } from "../src/main/team-api/route-chief-of-staff";

const scratch = await mkdtemp(join(tmpdir(), "robots-chief-of-staff-e2e-"));

try {
  const storePath = join(scratch, CHIEF_OF_STAFF_FILE);
  const store = new ChiefOfStaffStore(storePath);
  await runCauseEffect(store.initialize());

  const agents: Pick<AgentSummary, "id" | "name" | "title">[] = [
    { id: "chief", name: "Chief of Staff", title: "Orchestrator" },
    { id: "researcher", name: "Researcher", title: "Market research" },
    { id: "ops", name: "Ops Engineer", title: "Infrastructure" },
    { id: "quiet", name: "Quiet Agent", title: "Background watcher" },
    { id: "hidden-agent", name: "Secret Ops", title: "Restricted" },
  ];

  const runtime: AgentRuntimeSnapshot = {
    agents: [],
    activeTurns: [],
    work: [],
    attentionComplete: true,
    latestMessages: [
      {
        agentId: "researcher",
        id: "msg-r1",
        text: "Three enterprise leads requested self-hosted SSO this week.",
        createdAt: "2026-12-14T16:00:00.000Z",
      },
      {
        agentId: "ops",
        id: "msg-o1",
        text: "S3 backup job failed with 503 throttling on eu-west.",
        createdAt: "2026-12-14T16:05:00.000Z",
      },
      {
        agentId: "hidden-agent",
        id: "msg-h1",
        text: "Confidential board memo ready.",
        createdAt: "2026-12-14T16:06:00.000Z",
      },
    ],
    pendingApprovals: [
      {
        requestId: "apr-1",
        agentId: "ops",
        threadId: "thr-ops",
        turnId: "turn-ops",
        kind: "command",
        command: "shift-backup-window --minutes 45",
        cwd: "/srv/ops",
        reason: "Shift eu-west backup window by 45 minutes",
        grantRoot: null,
        permissions: null,
        truncated: false,
      },
    ],
    pendingPrompts: [
      {
        requestId: "prm-1",
        agentId: "researcher",
        threadId: "thr-res",
        turnId: "turn-res",
        questions: [
          {
            id: "q-1",
            header: "Pilot",
            question: "Should we offer early SAML pilot access to Northstar?",
            isSecret: false,
            options: null,
          },
        ],
      },
    ],
    pendingBrowserTakeovers: [],
    failedTurns: [{ agentId: "ops", turnId: "turn-failed-1" }],
  };

  const reads: Record<string, ConversationReadState> = {
    researcher: {
      unreadCount: 1,
      firstUnreadMessageId: "msg-r1",
      throughMessageId: null,
    },
    "hidden-agent": {
      unreadCount: 1,
      firstUnreadMessageId: "msg-h1",
      throughMessageId: null,
    },
  };

  const sentMessages: Array<{ agentId: string; text: string }> = [];
  let changeEvents = 0;
  store.onChanged(() => {
    changeEvents += 1;
  });

  const service = new ChiefOfStaffService({
    store,
    listAgents: () => agents,
    runtimeSnapshot: () => runtime,
    listConversationReads: () => reads,
    sendToAgent: async (agentId, text) => {
      sentMessages.push({ agentId, text });
    },
    now: () => Date.parse("2026-12-14T16:30:00.000Z"),
  });

  const configured = await runCauseEffect(
    service.change({
      type: "configure",
      reportingMode: "selected",
      reportingAgentIds: ["researcher", "ops", "quiet", "hidden-agent"],
      chiefAgentId: "chief",
      intervalMinutes: 240,
    }),
  );
  assert.equal(configured.config.chiefAgentId, "chief");
  assert.equal(configured.config.reportingMode, "selected");
  assert.equal(configured.config.intervalMinutes, 240);

  const afterLook = await runCauseEffect(service.change({ type: "look_now" }));
  assert.equal(afterLook.lastLookedAt, "2026-12-14T16:30:00.000Z");
  assert.equal(afterLook.heldBackCount, 1);
  assert.ok(afterLook.items.length >= 4);

  const approvalItem = afterLook.items.find((item) => item.id === "checkin:approval:ops:apr-1");
  assert.ok(approvalItem, "approval item discovered");
  assert.equal(approvalItem.kind, "decision");
  assert.deepEqual(approvalItem.sourceAgents, [{ agentId: "ops", agentName: "Ops Engineer" }]);

  const promptItem = afterLook.items.find((item) => item.id === "checkin:prompt:researcher:prm-1");
  assert.ok(promptItem, "prompt item discovered");
  assert.equal(promptItem.kind, "needs_input");
  assert.deepEqual(promptItem.sourceAgents, [{ agentId: "researcher", agentName: "Researcher" }]);

  const failedItem = afterLook.items.find((item) => item.id === "checkin:failed:ops:turn-failed-1");
  assert.ok(failedItem, "failed turn item discovered");
  assert.equal(failedItem.kind, "risk");
  assert.equal(failedItem.sourceAgents[0]?.agentName, "Ops Engineer");

  const unreadItem = afterLook.items.find((item) => item.id === "checkin:unread:researcher:msg-r1");
  assert.ok(unreadItem, "unread update item discovered");
  assert.equal(unreadItem.kind, "opportunity");
  assert.equal(unreadItem.sourceAgents[0]?.agentName, "Researcher");

  const afterFeedback = await runCauseEffect(
    service.change({ type: "set_feedback", itemId: approvalItem.id, feedback: "useful" }),
  );
  assert.equal(afterFeedback.items.find((item) => item.id === approvalItem.id)?.feedback, "useful");

  const afterWork = await runCauseEffect(
    service.change({ type: "work_on_item", itemId: approvalItem.id, note: "Proceed after 02:45 UTC." }),
  );
  assert.equal(afterWork.items.find((item) => item.id === approvalItem.id)?.status, "working");
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0]?.agentId, "chief");
  assert.ok(sentMessages[0]?.text.includes("Ops Engineer"));
  assert.ok(sentMessages[0]?.text.includes("Proceed after 02:45 UTC."));

  const toolArgs = chiefOfStaffToolSchema.parse({
    action: "upsert_item",
    kind: "opportunity",
    title: "Cross-agent SSO opportunity",
    summary: "Researcher and Ops both noted SSO readiness.",
    recommendation: "Schedule enterprise pilot kickoff.",
    sourceAgentIds: ["researcher", "ops"],
  });
  const toolResult = await runCauseEffect(runChiefOfStaffTool(service.forAgents(), "chief", toolArgs, () => "tool-1"));
  assert.equal(toolResult.success, true);

  const reloaded = new ChiefOfStaffStore(storePath);
  await runCauseEffect(reloaded.initialize());
  const reloadedSnapshot = reloaded.getSnapshot();
  assert.equal(reloadedSnapshot.revision, store.getSnapshot().revision);
  assert.ok(reloadedSnapshot.items.some((item) => item.id === "agent:tool-1"));

  async function callTeamRoute(
    path: string,
    body: unknown,
    options: { capabilities?: string[]; hidden?: string[]; role?: "owner" | "member" } = {},
  ): Promise<{ status: number; payload: unknown }> {
    const server = createServer(async (request, response) => {
      const context: TeamApiRequestContext = {
        request,
        response,
        method: request.method ?? "POST",
        url: new URL(request.url ?? path, "http://127.0.0.1"),
        protocol: 6,
        capabilities: new Set(options.capabilities ?? [CHIEF_OF_STAFF_CAPABILITY]),
        member: {
          id: "member-1",
          username: "teammate",
          name: "Teammate",
          role: options.role ?? "member",
          createdAt: "2026-12-01T00:00:00.000Z",
          disabled: false,
          avatarUrl: null,
          email: null,
        },
        token: "tok",
        sessionId: "sess",
        sessionExpiresAt: "2026-12-15T00:00:00.000Z",
        fromChrome: false,
        sentMessage: () => undefined,
        agentLevel: () => "chat",
        json: (status, value) => {
          response.statusCode = status;
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify(value));
          return "handled";
        },
        empty: (status) => {
          response.statusCode = status;
          response.end();
          return "handled";
        },
      };
      try {
        const outcome = await routeChiefOfStaff(
          context,
          service,
          new Set(options.hidden ?? []),
          () => new Set(agents.map((agent) => agent.id)),
        );
        if (outcome === "unmatched") {
          response.statusCode = 404;
          response.end(JSON.stringify({ error: "unmatched" }));
        }
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500;
        response.statusCode = status;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const port = (address satisfies AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: res.status, payload: await res.json() };
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  const unsupported = await callTeamRoute(CHIEF_OF_STAFF_ROUTES.read, {}, { capabilities: [] });
  assert.equal(unsupported.status, 400);

  const memberRead = await callTeamRoute(CHIEF_OF_STAFF_ROUTES.read, {}, { hidden: ["hidden-agent"] });
  assert.equal(memberRead.status, 200);
  const memberSnapshot: ChiefOfStaffSnapshot = decodeChiefOfStaffSnapshot(memberRead.payload);
  assert.equal(
    memberSnapshot.reports.some((report) => report.agentId === "hidden-agent"),
    false,
  );
  assert.equal(
    memberSnapshot.items.some((item) => item.sourceAgents.some((source) => source.agentId === "hidden-agent")),
    false,
  );

  const hiddenItem = await callTeamRoute(
    CHIEF_OF_STAFF_ROUTES.actions,
    { type: "set_status", itemId: "checkin:unread:hidden-agent:msg-h1", status: "done" },
    { hidden: ["hidden-agent"] },
  );
  assert.equal(hiddenItem.status, 404);

  const memberMarkDone = await callTeamRoute(
    CHIEF_OF_STAFF_ROUTES.actions,
    { type: "set_status", itemId: unreadItem.id, status: "done" },
    { hidden: ["hidden-agent"] },
  );
  assert.equal(memberMarkDone.status, 200);
  const doneSnapshot = decodeChiefOfStaffSnapshot(memberMarkDone.payload);
  assert.equal(doneSnapshot.items.find((item) => item.id === unreadItem.id)?.status, "done");

  await runCauseEffect(service.removeAgent("ops"));
  const afterRemove = service.snapshot();
  assert.equal(afterRemove.config.reportingAgentIds.includes("ops"), false);
  assert.equal(
    afterRemove.items.some((item) => item.id === approvalItem.id),
    false,
  );
  assert.ok(changeEvents >= 5);

  process.stdout.write(
    `${JSON.stringify({
      ok: true,
      itemsDiscovered: afterLook.items.length,
      heldBackCount: afterLook.heldBackCount,
      sentToChief: sentMessages.length,
      reloadedRevision: reloadedSnapshot.revision,
      teamApiHiddenFiltered: true,
    })}\n`,
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
