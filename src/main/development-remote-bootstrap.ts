import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Effect, Result } from "effect";
import { z } from "zod";
import type { CentralAuthManager } from "./central-auth-manager";
import { developmentRemoteConnectionPath } from "./development-runtime-directory";
import {
  DEVELOPMENT_REMOTE_CLIENT_USERNAME,
  type DevelopmentConnectionAccount,
  type HostService,
} from "./host-service";
import type { DevelopmentRemoteServerConnection, RemoteServerManager } from "./remote-server-manager";
import { RemoteWorkflowError, remoteCall, remoteDecode, toRemoteWorkflowError } from "./remote-service-effects";
import { writeSetupState } from "./setup-store";
import type { TeamStore } from "./team-store";

export type DevelopmentRemoteRole = "host" | "client";
export type DevelopmentClientTransport = "http" | "webrtc";

const DEVELOPMENT_HOST_EMAIL = "openbot-dev-host@example.com";
const DEVELOPMENT_CLIENT_EMAIL = "openbot-dev-client@example.com";

export function readDevelopmentClientTransport(value: string | undefined): DevelopmentClientTransport {
  return value === "webrtc" ? "webrtc" : "http";
}

export function readDevelopmentConnectionAccount(value: string | undefined): DevelopmentConnectionAccount {
  return value === "owner" ? "owner" : "member";
}

export interface DevelopmentPeer {
  email: string;
  sharedServerId: string | null;
  accountToken: string | null;
}

export function readDevelopmentPeer(
  peerConnection: string | undefined,
  peerAccountToken: string | undefined = undefined,
): DevelopmentPeer {
  const parsed = peerConnection
    ? Result.try(() => developmentRemoteServerConnectionSchema.parse(JSON.parse(peerConnection)))
    : null;
  if (!parsed || Result.isFailure(parsed))
    return { email: DEVELOPMENT_CLIENT_EMAIL, sharedServerId: null, accountToken: null };
  const connection = parsed.success;
  const isOwner = connection.role === "owner";
  return {
    email: isOwner ? connection.username : DEVELOPMENT_CLIENT_EMAIL,
    sharedServerId: connection.serverId,
    accountToken: isOwner ? peerAccountToken?.trim() || null : null,
  };
}

export function takeDevelopmentPeerAccountToken(environment: NodeJS.ProcessEnv): string | undefined {
  const token = environment.OPENBOT_DEV_ACCOUNT_TOKEN;
  delete environment.OPENBOT_DEV_ACCOUNT_TOKEN;
  return token;
}

export function readDevelopmentAccountCodeKey(value: string | undefined): string | null {
  const key = value?.trim();
  return key && key.length >= 32 ? key : null;
}

export function readDevelopmentHostEmail(value: string | undefined, accountCodeKey: string | null): string {
  const email = value?.trim().toLowerCase();
  if (!email) return DEVELOPMENT_HOST_EMAIL;
  if (/^[a-z0-9.-]{1,64}@example\.com$/u.test(email)) return email;
  return accountCodeKey !== null && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/u.test(email) ? email : DEVELOPMENT_HOST_EMAIL;
}

const developmentRemoteServerConnectionSchema: z.ZodType<DevelopmentRemoteServerConnection> = z.object({
  serverId: z.string().min(1),
  serverName: z.string().min(1),
  apiUrl: z.string().min(1),
  fingerprint: z.string().min(1),
  publicKey: z.string().min(1),
  username: z.string().min(1),
  sessionToken: z.string().min(1),
  role: z.enum(["owner", "admin", "member"]).optional(),
});

export interface DevelopmentRemoteAccountOptions {
  role: DevelopmentRemoteRole;
  testClientEnabled: boolean;
  connectionAccount: DevelopmentConnectionAccount;
  clientTransport: DevelopmentClientTransport;
  hostEmail: string;
  peerEmail: string;
  peerAccountToken: string | null;
  centralAuth: CentralAuthManager;
  teamStore: TeamStore;
  setupFile: string;
  setupCompleted: boolean;
}

export const applyDevelopmentRemoteAccount = Effect.fn("DevelopmentRemote.applyAccount")(function* ({
  role,
  testClientEnabled,
  connectionAccount,
  clientTransport,
  hostEmail,
  peerEmail,
  peerAccountToken,
  centralAuth,
  teamStore,
  setupFile,
  setupCompleted,
}: DevelopmentRemoteAccountOptions) {
  const email =
    role === "host"
      ? (teamStore.getOwnerEmail() ?? hostEmail)
      : clientTransport === "webrtc"
        ? DEVELOPMENT_HOST_EMAIL
        : peerEmail;
  const user =
    role === "client" && clientTransport === "http" && peerAccountToken
      ? yield* adoptDevelopmentAccount(centralAuth, peerAccountToken)
      : yield* ensureDevelopmentAccount(centralAuth, email);
  yield* teamStore.activateAccount(user);
  if (role === "host" && !teamStore.configured) {
    yield* teamStore.configureWithAccount("RoBots Dev Host", user);
  }
  if (role === "client" && !setupCompleted) {
    yield* writeSetupState(setupFile, { preferredProvider: "codex", preferredModel: null }).pipe(toRemoteWorkflowError);
  }
  if (role === "host" && (!testClientEnabled || connectionAccount === "owner")) {
    const technicalMember = teamStore
      .listMembers()
      .find((member) => member.username === DEVELOPMENT_REMOTE_CLIENT_USERNAME);
    if (technicalMember && technicalMember.role !== "owner") {
      yield* teamStore.removeMember(technicalMember.id);
    }
  }
});

export interface DevelopmentRemoteRoleOptions {
  role: DevelopmentRemoteRole;
  testClientEnabled: boolean;
  connectionAccount: DevelopmentConnectionAccount;
  clientTransport: DevelopmentClientTransport;
  host: HostService;
  remoteServers: RemoteServerManager;
}

export const startDevelopmentRemoteRole = Effect.fn("DevelopmentRemote.startRole")(function* ({
  role,
  testClientEnabled,
  connectionAccount,
  clientTransport,
  host,
  remoteServers,
}: DevelopmentRemoteRoleOptions) {
  if (role === "host") {
    yield* remoteCall(() => rm(developmentRemoteConnectionPath(), { force: true }));
    const status = yield* host.start();
    if (status.phase !== "online") yield* host.startLoopbackOnly();
    if (testClientEnabled)
      yield* writeDevelopmentRemoteConnection(yield* host.createDevelopmentConnection(connectionAccount));
    return;
  }
  if (clientTransport === "webrtc") return;
  yield* connectDevelopmentRemoteServer(remoteServers);
});

const adoptDevelopmentAccount = Effect.fn("DevelopmentRemote.adoptAccount")(function* (
  manager: Pick<CentralAuthManager, "initialize" | "adoptSession">,
  accountToken: string,
) {
  yield* manager.initialize().pipe(toRemoteWorkflowError);
  return yield* manager.adoptSession(accountToken).pipe(toRemoteWorkflowError);
});

const ensureDevelopmentAccount = Effect.fn("DevelopmentRemote.ensureAccount")(function* (
  manager: Pick<CentralAuthManager, "initialize" | "logout" | "requestEmailCode" | "verifyEmailCode">,
  email: string,
) {
  const initialized = yield* manager.initialize().pipe(toRemoteWorkflowError);
  if (initialized.status === "signed_in" && initialized.user.email === email) return initialized.user;
  if (initialized.status === "signed_in") yield* manager.logout().pipe(toRemoteWorkflowError);
  let challenge = yield* manager.requestEmailCode(email).pipe(toRemoteWorkflowError);
  if (
    challenge.status === "error" &&
    challenge.issue.code === "code_recently_sent" &&
    challenge.issue.retryAfterSeconds !== undefined &&
    challenge.issue.retryAfterSeconds > 0 &&
    challenge.issue.retryAfterSeconds <= 60
  ) {
    yield* Effect.sleep(challenge.issue.retryAfterSeconds * 1000);
    challenge = yield* manager.requestEmailCode(email).pipe(toRemoteWorkflowError);
  }
  if (challenge.status === "error")
    return yield* new RemoteWorkflowError({ cause: new Error(challenge.issue.message) });
  if (challenge.status !== "code_sent" || !challenge.developmentCode)
    return yield* new RemoteWorkflowError({
      cause: new Error("The local account API did not return a development sign-in code."),
    });
  const verified = yield* manager
    .verifyEmailCode(challenge.challengeId, challenge.developmentCode)
    .pipe(toRemoteWorkflowError);
  if (verified.status === "error") return yield* new RemoteWorkflowError({ cause: new Error(verified.issue.message) });
  if (verified.status !== "signed_in")
    return yield* new RemoteWorkflowError({ cause: new Error("The local development account could not sign in.") });
  return verified.user;
});

const writeDevelopmentRemoteConnection = Effect.fn("DevelopmentRemote.writeConnection")(
  (connection: DevelopmentRemoteServerConnection) =>
    remoteCall(async () => {
      const path = developmentRemoteConnectionPath();
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, `${JSON.stringify(connection)}\n`, { encoding: "utf8", mode: 0o600 });
    }),
);

const connectDevelopmentRemoteServer = Effect.fn("DevelopmentRemote.connect")(function* (manager: RemoteServerManager) {
  const deadline = Date.now() + 30_000;
  let lastError: RemoteWorkflowError = new RemoteWorkflowError({
    cause: new Error("The local development host did not start."),
  });
  while (Date.now() < deadline) {
    const attempt = yield* Effect.gen(function* () {
      const text = yield* remoteCall(() => readFile(developmentRemoteConnectionPath(), "utf8"));
      const connection = yield* remoteDecode(() => developmentRemoteServerConnectionSchema.parse(JSON.parse(text)));
      yield* manager.connectDevelopmentServer(connection);
    }).pipe(Effect.result);
    if (Result.isSuccess(attempt)) return;
    lastError = attempt.failure;
    yield* Effect.sleep(250);
  }
  return yield* lastError;
});
