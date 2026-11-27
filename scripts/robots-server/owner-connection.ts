import { randomBytes, randomUUID } from "node:crypto";
import { DEVELOPMENT_CODE_KEY_HEADER } from "@openbot/contracts/development-sign-in";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { TEAM_APP_VERSION_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol/v1";
import { z } from "zod";
import packageJson from "../../package.json" with { type: "json" };

const ROBOTS_SERVER_TEAM_PROTOCOL = "9";
const CODE_RESEND_LIMIT_SECONDS = 70;

export interface OwnerConnection {
  serverId: string;
  serverName: string;
  apiUrl: string;
  fingerprint: string;
  publicKey: string;
  username: string;
  sessionToken: string;
  role: "owner" | "admin" | "member";
}

interface OwnerConnectionInput {
  accountUrl: string;
  hostUrl: string;
  accountToken: string;
}

const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
  retryAfterSeconds: z.number().optional(),
});
const challengeSchema = z.object({ challengeId: z.string().min(1), developmentCode: z.string().min(1) });
const sessionSchema = z.object({ sessionToken: z.string().min(1) });
const transferSchema = z.object({ transferId: z.string().min(1) });
const hostsSchema = z.object({
  hosts: z.array(z.object({ hostId: z.string().min(1), role: z.string() })),
});
const ticketSchema = z.object({ ticket: z.string().min(1) });
const teamSessionSchema = z.object({
  sessionToken: z.string().min(1),
  member: z.object({ username: z.string().min(1), role: z.enum(["owner", "admin", "member"]) }),
});
const identitySchema = z.object({
  serverId: z.string().min(1),
  serverName: z.string().min(1),
  fingerprint: z.string().min(1),
  publicKey: z.string().min(1),
});

export class AccountServiceRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds: number | null,
  ) {
    super(message);
  }
}

async function requestJson<T>(url: string, init: RequestInit, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = apiErrorSchema.safeParse(body);
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new AccountServiceRefusal(
      response.status,
      refusal.success ? refusal.data.error.code : "http_error",
      `${init.method ?? "GET"} ${new URL(url).pathname} answered ${response.status}: ${
        refusal.success ? refusal.data.error.message : "no error body"
      }`,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  return schema.parse(body);
}

function jsonPost(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
}

function recentCodeWaitSeconds(error: unknown): number | null {
  if (!(error instanceof AccountServiceRefusal)) return null;
  if (error.code !== "code_recently_sent" && error.code !== "rate_limited") return null;
  const fromMessage = Number(/Wait (\d+) seconds/u.exec(error.message)?.[1]);
  const seconds = error.retryAfterSeconds ?? (Number.isFinite(fromMessage) ? fromMessage : null);
  return seconds !== null && seconds <= CODE_RESEND_LIMIT_SECONDS ? seconds : null;
}

async function retryShortWaits<T>(operation: () => Promise<T>, attempts: number): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const wait = recentCodeWaitSeconds(error);
      if (wait === null || attempt >= attempts) throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, (wait + 1) * 1_000));
    }
  }
}

export async function signInWithDevelopmentCodeKey(accountUrl: string, email: string, key: string): Promise<string> {
  const start = () =>
    requestJson(
      `${accountUrl}/v1/auth/email/start`,
      jsonPost({ email }, { "Idempotency-Key": randomUUID(), [DEVELOPMENT_CODE_KEY_HEADER]: key }),
      challengeSchema,
    );
  const challenge = await retryShortWaits(start, 3);
  const session = await requestJson(
    `${accountUrl}/v1/auth/email/verify`,
    jsonPost({ challengeId: challenge.challengeId, code: challenge.developmentCode }),
    sessionSchema,
  );
  return session.sessionToken;
}

export async function signInWithPassword(accountUrl: string, email: string, password: string): Promise<string> {
  const session = await requestJson(
    `${accountUrl}/v1/auth/robots/sign-in`,
    jsonPost({ email, password }),
    sessionSchema,
  );
  return session.sessionToken;
}

export async function transferServerOwnership(input: {
  accountUrl: string;
  serverId: string;
  fromToken: string;
  toEmail: string;
  toToken: string;
}): Promise<void> {
  const { transferId } = await requestJson(
    `${input.accountUrl}/v2/remote/hosts/${encodeURIComponent(input.serverId)}/owner-transfer`,
    jsonPost({ email: input.toEmail }, { Authorization: `Bearer ${input.fromToken}` }),
    transferSchema,
  );
  await requestJson(
    `${input.accountUrl}/v2/remote/owner-transfers/${encodeURIComponent(transferId)}/accept`,
    jsonPost({}, { Authorization: `Bearer ${input.toToken}` }),
    z.unknown(),
  );
}

export async function readServerIdentity(hostUrl: string) {
  const challenge = randomBytes(24).toString("base64url");
  return requestJson(
    `${hostUrl}${TEAM_API_ROUTES.identity}?challenge=${encodeURIComponent(challenge)}`,
    { headers: teamHeaders() },
    identitySchema,
  );
}

export async function listAccountHosts(accountUrl: string, accountToken: string) {
  const { hosts } = await requestJson(
    `${accountUrl}/v2/remote/hosts`,
    { headers: { Authorization: `Bearer ${accountToken}` } },
    hostsSchema,
  );
  return hosts;
}

export function teamHeaders(token?: string): Record<string, string> {
  return {
    [TEAM_PROTOCOL_VERSION_HEADER]: ROBOTS_SERVER_TEAM_PROTOCOL,
    [TEAM_APP_VERSION_HEADER]: packageJson.version,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function createOwnerConnection(input: OwnerConnectionInput): Promise<OwnerConnection> {
  const identity = await readServerIdentity(input.hostUrl);
  const authorization = { Authorization: `Bearer ${input.accountToken}` };
  const hosts = await listAccountHosts(input.accountUrl, input.accountToken);
  if (hosts.find((candidate) => candidate.hostId === identity.serverId)?.role !== "owner") {
    throw new Error(`This account does not own the server ${identity.serverName} at ${input.hostUrl}.`);
  }
  const { ticket } = await requestJson(
    `${input.accountUrl}/v1/team-auth/ticket`,
    jsonPost({ serverId: identity.serverId }, authorization),
    ticketSchema,
  );
  const teamSession = await requestJson(
    `${input.hostUrl}${TEAM_API_ROUTES.auth.account}`,
    jsonPost({ accountTicket: ticket }, teamHeaders()),
    teamSessionSchema,
  );
  return {
    serverId: identity.serverId,
    serverName: identity.serverName,
    apiUrl: input.hostUrl,
    fingerprint: identity.fingerprint,
    publicKey: identity.publicKey,
    username: teamSession.member.username,
    sessionToken: teamSession.sessionToken,
    role: teamSession.member.role,
  };
}
