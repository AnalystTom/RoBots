import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { BUILD_COMMIT_VARIABLE } from "../src/main/build-commit";
import { devRuntimeDirectory } from "../src/main/development-runtime-directory";
import { DEFAULT_ROBOTS_SERVER_CONFIG, isTailnetHost, readEmailList } from "./robots-server/config";
import {
  createOwnerConnection,
  listAccountHosts,
  readServerIdentity,
  signInWithPassword,
} from "./robots-server/owner-connection";
import { readPassword } from "./robots-server/password-prompt";
import { headCommit, readServerCommit, shortCommit, syncToServerCommit } from "./robots-server/server-version";

const projectRoot = resolve(import.meta.dirname, "..");
const logger = createOpenBotLogger("dev-remote");

interface DevRemoteInvocation {
  accountUrl: string;
  hostUrl: string;
  signalUrl: string;
  ownerEmail: string | null;
  passwordFile: string | null;
  serverHost: string;
  syncToServer: boolean;
}

export function parseDevRemoteInvocation(args: readonly string[]): DevRemoteInvocation {
  const value = (name: string) =>
    args.find((argument) => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length) || undefined;
  const server = value("server") ?? args.find((argument) => !argument.startsWith("--"));
  const serverHost = server?.replace(/^https?:\/\//u, "").replace(/[:/].*$/u, "");
  if (!isTailnetHost(serverHost)) {
    throw new Error(
      "Usage: bun run dev:remote --server=<machine>.<tailnet>.ts.net --email=<RoBots email> [--password-file=<path>] [--no-sync]",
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
    syncToServer: !args.includes("--no-sync"),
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

function installPackages(repoRoot: string): void {
  logger.info("The server's version has new packages. Running bun install --frozen-lockfile.");
  const result = spawnSync(process.execPath, ["install", "--frozen-lockfile"], { cwd: repoRoot, stdio: "inherit" });
  if (result.status !== 0) throw new Error("`bun install --frozen-lockfile` failed.");
}

async function syncToServerVersion(invocation: DevRemoteInvocation): Promise<"current" | "updated"> {
  const serverCommit = await readServerCommit(invocation.hostUrl);
  if (!serverCommit) {
    logger.warn("The server does not report its version. This computer keeps its current version.");
    return "current";
  }
  const sync = syncToServerCommit(projectRoot, serverCommit, installPackages);
  if (sync.status === "current") {
    logger.info(`This computer runs the server's version ${shortCommit(sync.commit)}.`);
    return "current";
  }
  logger.info(`Updated this computer to the server's version ${shortCommit(sync.commit)}`);
  return "updated";
}

function runUpdatedDevRemote(): Promise<number> {
  const updated = spawn(
    process.execPath,
    [resolve(projectRoot, "scripts/dev-remote.ts"), ...process.argv.slice(2), "--no-sync"],
    {
      cwd: projectRoot,
      stdio: "inherit",
    },
  );
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => updated.kill(signal));
  return new Promise<number>((resolveExit) => updated.once("exit", (code) => resolveExit(code ?? 1)));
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
  if (invocation.syncToServer && (await syncToServerVersion(invocation)) === "updated") {
    process.exitCode = await runUpdatedDevRemote();
    return;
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
        [BUILD_COMMIT_VARIABLE]: process.env[BUILD_COMMIT_VARIABLE] || headCommit(projectRoot),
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
