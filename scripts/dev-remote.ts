import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { devRuntimeDirectory } from "../src/main/development-runtime-directory";
import { DEFAULT_ROBOTS_SERVER_CONFIG, isTailnetHost, readEmailList } from "./robots-server/config";
import {
  createOwnerConnection,
  listAccountHosts,
  readServerIdentity,
  signInWithPassword,
} from "./robots-server/owner-connection";
import { readPassword } from "./robots-server/password-prompt";

const projectRoot = resolve(import.meta.dirname, "..");
const logger = createOpenBotLogger("dev-remote");

interface DevRemoteInvocation {
  accountUrl: string;
  hostUrl: string;
  signalUrl: string;
  ownerEmail: string | null;
  passwordFile: string | null;
  serverHost: string;
}

export function parseDevRemoteInvocation(args: readonly string[]): DevRemoteInvocation {
  const value = (name: string) =>
    args.find((argument) => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length) || undefined;
  const server = value("server") ?? args.find((argument) => !argument.startsWith("--"));
  const serverHost = server?.replace(/^https?:\/\//u, "").replace(/[:/].*$/u, "");
  if (!isTailnetHost(serverHost)) {
    throw new Error(
      "Usage: bun run dev:remote --server=<machine>.<tailnet>.ts.net --email=<RoBots email> [--password-file=<path>]",
    );
  }
  const { account, host, signal } = DEFAULT_ROBOTS_SERVER_CONFIG.tailnetPorts;
  return {
    serverHost,
    accountUrl: value("account-url") ?? `https://${serverHost}:${account}`,
    hostUrl: value("host-url") ?? `https://${serverHost}:${host}`,
    signalUrl: value("signal-url") ?? `wss://${serverHost}:${signal}/v1/signal`,
    ownerEmail: readEmailList(value("email") ?? "")[0] ?? null,
    passwordFile: value("password-file") ?? null,
  };
}

function accountTokenPath(invocation: DevRemoteInvocation): string {
  return join(devRuntimeDirectory(), "remote-servers", `${invocation.serverHost}.account-token`);
}

async function ownerAccountToken(invocation: DevRemoteInvocation): Promise<string> {
  const path = accountTokenPath(invocation);
  const cached = (() => {
    try {
      return readFileSync(path, "utf8").trim();
    } catch {
      return "";
    }
  })();
  const { serverId } = await readServerIdentity(invocation.hostUrl);
  const cachedOwnsServer =
    cached &&
    (await listAccountHosts(invocation.accountUrl, cached).then(
      (hosts) => hosts.some((host) => host.hostId === serverId && host.role === "owner"),
      () => false,
    ));
  if (cachedOwnsServer) return cached;
  if (!invocation.ownerEmail) {
    throw new Error(
      "Sign in once with your RoBots account: bun run dev:remote --server=<server> --email=<RoBots email>",
    );
  }
  const password = await readPassword({
    file: invocation.passwordFile,
    prompt: `RoBots password for ${invocation.ownerEmail}: `,
  });
  logger.info(`Signing in to ${invocation.accountUrl} as ${invocation.ownerEmail}.`);
  const token = await signInWithPassword(invocation.accountUrl, invocation.ownerEmail, password);
  mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  return token;
}

async function main(): Promise<void> {
  const invocation = parseDevRemoteInvocation(process.argv.slice(2));
  const health = await fetch(`${invocation.accountUrl}/health/live`, { signal: AbortSignal.timeout(10_000) }).catch(
    () => null,
  );
  if (!health?.ok) {
    throw new Error(
      `The account service at ${invocation.accountUrl} does not answer. Is Tailscale up on both computers?`,
    );
  }
  const accountToken = await ownerAccountToken(invocation);
  const connection = await createOwnerConnection({
    accountUrl: invocation.accountUrl,
    hostUrl: invocation.hostUrl,
    accountToken,
  });
  logger.info(
    `Opening ${connection.serverName} at ${invocation.hostUrl} as ${connection.username} (${connection.role}).`,
  );
  const app = spawn(
    process.execPath,
    [
      resolve(projectRoot, "scripts/dev-services.ts"),
      "peer",
      ...(process.platform === "darwin" ? ["--foreground"] : []),
    ],
    {
      cwd: projectRoot,
      stdio: "inherit",
      env: {
        ...process.env,
        OPENBOT_AUTH_API_URL: invocation.accountUrl,
        OPENBOT_REMOTE_SIGNAL_URL: invocation.signalUrl,
        OPENBOT_DEV_PEER_CONNECTION: JSON.stringify(connection),
        OPENBOT_DEV_ACCOUNT_TOKEN: accountToken,
      },
    },
  );
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => app.kill(signal));
  process.exitCode = await new Promise<number>((resolveExit) => app.once("exit", (code) => resolveExit(code ?? 1)));
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
