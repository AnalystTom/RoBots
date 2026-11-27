import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { AGENT_WAITS_ROUTES, decodeAgentWaitsResponse } from "@openbot/contracts/team-protocol/agent-waits-v1";
import { createOpenBotLogger } from "@openbot/logging";
import { Cause, Effect, Exit } from "effect";
import { classifyRemoteConnectionError } from "../src/main/remote-server-connection-status";
import { RemoteProtocolError, RemoteRequestError } from "../src/main/remote-server-errors";
import { requestJson } from "../src/main/remote-server-http";

const logger = createOpenBotLogger("remote-host-reply-e2e");
const SLOW_REPLY_TIMEOUT_MS = 1_500;

type Reply = (response: ServerResponse) => void;

const partialJson = (response: ServerResponse) => {
  response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  response.write('{"agentId":"agent-1","waits":[');
};

const replies = {
  dropped: (response: ServerResponse) => {
    partialJson(response);
    setTimeout(() => response.socket?.destroy(), 50);
  },
  stalled: (response: ServerResponse) => {
    partialJson(response);
    setTimeout(() => response.end("]}\n"), SLOW_REPLY_TIMEOUT_MS * 3);
  },
  malformed: (response: ServerResponse) => {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end('{"agentId":"agent-1","waits":[}\n');
  },
  unsafe: (response: ServerResponse) => {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end('{"agentId":"agent-1","waits":"not a list"}\n');
  },
  valid: (response: ServerResponse) => {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end('{"agentId":"agent-1","waits":[]}\n');
  },
};

let currentReply: Reply = replies.valid;
const server = createServer((request, response) => {
  if (request.url === AGENT_WAITS_ROUTES.list) currentReply(response);
  else response.writeHead(404).end();
});
await new Promise<void>((settled) => server.listen(0, "127.0.0.1", settled));
const address = server.address();
const apiUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

async function issueFor(reply: keyof typeof replies): Promise<string> {
  currentReply = replies[reply];
  const exit = await Effect.runPromiseExit(
    requestJson(apiUrl, AGENT_WAITS_ROUTES.list, decodeAgentWaitsResponse, {
      method: "POST",
      body: { agentId: "agent-1" },
      timeoutMs: SLOW_REPLY_TIMEOUT_MS,
    }),
  );
  if (Exit.isSuccess(exit)) return "none";
  const failure = Cause.squash(exit.cause);
  const surfaced =
    failure instanceof RemoteRequestError || failure instanceof RemoteProtocolError
      ? failure
      : failure instanceof Error && "cause" in failure
        ? failure.cause
        : failure;
  const outcome = classifyRemoteConnectionError(surfaced);
  return `${outcome.issue?.code ?? "none"}${outcome.suspendReconnect ? " (connection stopped)" : ""}`;
}

const cases = [
  {
    name: "A reply cut off by the network is a network problem",
    reply: "dropped" as const,
    expected: "network_unavailable",
  },
  {
    name: "A reply that stalls past the timeout is a network problem",
    reply: "stalled" as const,
    expected: "network_unavailable",
  },
  {
    name: "A complete reply that is not JSON stops the connection",
    reply: "malformed" as const,
    expected: "protocol_error (connection stopped)",
  },
  {
    name: "A complete reply with an invalid payload stops the connection",
    reply: "unsafe" as const,
    expected: "protocol_error (connection stopped)",
  },
  { name: "A valid reply has no issue", reply: "valid" as const, expected: "none" },
];

let failed = 0;
try {
  for (const check of cases) {
    const observed = await issueFor(check.reply);
    const passed = observed === check.expected;
    if (!passed) failed += 1;
    logger.info(`${passed ? "PASS" : "FAIL"} ${check.name} (observed: ${observed}; expected: ${check.expected})`);
  }
} finally {
  server.closeAllConnections();
  server.close();
}
assert.equal(failed, 0, `${failed} of ${cases.length} checks failed.`);
