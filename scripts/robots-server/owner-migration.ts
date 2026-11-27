import { DEVELOPMENT_CODE_KEY, type RobotsServerConfig, robotsServerUrls } from "./config";
import {
  createOwnerConnection,
  listAccountHosts,
  type OwnerConnection,
  readServerIdentity,
  signInWithDevelopmentCodeKey,
  transferServerOwnership,
} from "./owner-connection";

const OWNER_READY_MS = 300_000;

export function localRobotsServerUrls(config: RobotsServerConfig) {
  return {
    account: robotsServerUrls(config).localAccount,
    host: `http://127.0.0.1:${config.localPorts.teamApi}`,
  };
}

export async function retryUntil<T>(label: string, attempt: () => Promise<T>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      return await attempt();
    } catch (error) {
      lastError = error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000));
    }
  }
  throw new Error(`Timed out: ${label}. ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

export function ownerSignInOnServer(config: RobotsServerConfig, identity: Record<string, string>, email: string) {
  const key = identity[DEVELOPMENT_CODE_KEY];
  if (!key) throw new Error("The server identity has no sign-in key. Run `bun run server:install` again.");
  return signInWithDevelopmentCodeKey(localRobotsServerUrls(config).account, email, key);
}

export async function waitForOwnerConnection(config: RobotsServerConfig, accountToken: string) {
  const local = localRobotsServerUrls(config);
  return retryUntil(
    `the host answers ${config.ownerEmail} as its owner`,
    async (): Promise<OwnerConnection> => {
      const connection = await createOwnerConnection({ accountUrl: local.account, hostUrl: local.host, accountToken });
      if (connection.role !== "owner") throw new Error(`The host answers with the role ${connection.role}.`);
      return connection;
    },
    OWNER_READY_MS,
  );
}

export async function moveServerOwnership(input: {
  config: RobotsServerConfig;
  identity: Record<string, string>;
  previousOwnerEmail: string;
  restartHost: () => Promise<void>;
}): Promise<"moved" | "already_owner"> {
  const { config, identity } = input;
  const local = localRobotsServerUrls(config);
  const server = await retryUntil("the host Team API answers", () => readServerIdentity(local.host), OWNER_READY_MS);
  const ownerToken = await retryUntil(
    `${config.ownerEmail} signs in on the server`,
    () => ownerSignInOnServer(config, identity, config.ownerEmail),
    OWNER_READY_MS,
  );
  const owned = await listAccountHosts(local.account, ownerToken);
  if (owned.some((host) => host.hostId === server.serverId && host.role === "owner")) return "already_owner";
  const previousToken = await ownerSignInOnServer(config, identity, input.previousOwnerEmail);
  await transferServerOwnership({
    accountUrl: local.account,
    serverId: server.serverId,
    fromToken: previousToken,
    toEmail: config.ownerEmail,
    toToken: ownerToken,
  });
  await input.restartHost();
  await waitForOwnerConnection(config, ownerToken);
  return "moved";
}
