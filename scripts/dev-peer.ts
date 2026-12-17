import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import type { DevShareInfo } from "./dev-share-info";

const projectRoot = resolve(import.meta.dirname, "..");
const logger = createOpenBotLogger("dev-peer");
const DEFAULT_REMOTE_DIRECTORY = "~/DEV/openbot";
const TUNNEL_READY_TIMEOUT_MS = 30_000;

export interface DevPeerInvocation {
  sshHost: string;
  remoteDirectory: string;
}

export function parseDevPeerInvocation(args: readonly string[]): DevPeerInvocation {
  const sshHost = args.find((argument) => !argument.startsWith("--"));
  if (!sshHost) throw new Error("Usage: bun run dev:peer <ssh-host> [--remote-dir=~/DEV/openbot]");
  const remoteDirectory =
    args.find((argument) => argument.startsWith("--remote-dir="))?.slice("--remote-dir=".length) ??
    DEFAULT_REMOTE_DIRECTORY;
  return { sshHost, remoteDirectory };
}

export function remoteShareInfoCommand(remoteDirectory: string): string {
  return [
    '[ -n "$XDG_RUNTIME_DIR" ] || export XDG_RUNTIME_DIR=/run/user/$(id -u)',
    `cd ${remoteDirectory}`,
    "if command -v mise >/dev/null; then mise exec -- bun scripts/dev-share-info.ts; else bun scripts/dev-share-info.ts; fi",
  ].join(" && ");
}

export function parseShareInfo(output: string): DevShareInfo & { teamApiPort: number } {
  const info: DevShareInfo = JSON.parse(output.trim().split("\n").at(-1) ?? "");
  const connection: { apiUrl: string } = JSON.parse(info.connection);
  const teamApiPort = Number(new URL(connection.apiUrl).port);
  if (!Number.isInteger(info.authApiPort) || !Number.isInteger(teamApiPort) || teamApiPort === 0) {
    throw new Error("The shared dev stack sent ports this script cannot read.");
  }
  return { ...info, teamApiPort };
}

function readRemoteShareInfo(invocation: DevPeerInvocation) {
  const result = spawnSync(
    "ssh",
    [invocation.sshHost, "bash", "-lc", `'${remoteShareInfoCommand(invocation.remoteDirectory)}'`],
    {
      encoding: "utf8",
      stdio: ["inherit", "pipe", "inherit"],
    },
  );
  if (result.status !== 0) {
    throw new Error(`Could not read the shared dev stack on ${invocation.sshHost}. See the SSH output above.`);
  }
  return parseShareInfo(result.stdout);
}

function openTunnel(sshHost: string, ports: readonly number[]): ChildProcess {
  const forwards = ports.flatMap((port) => ["-L", `${port}:127.0.0.1:${port}`]);
  return spawn("ssh", ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", ...forwards, sshHost], {
    stdio: ["ignore", "inherit", "inherit"],
  });
}

async function waitForTunnel(authApiPort: number, tunnel: ChildProcess): Promise<void> {
  const deadline = Date.now() + TUNNEL_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (tunnel.exitCode !== null) throw new Error("The SSH tunnel closed. Is one of its ports already in use here?");
    const healthy = await fetch(`http://127.0.0.1:${authApiPort}/health/live`, { signal: AbortSignal.timeout(1_000) })
      .then((response) => response.ok)
      .catch(() => false);
    if (healthy) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error("The shared account API did not answer through the SSH tunnel.");
}

async function main(): Promise<void> {
  const invocation = parseDevPeerInvocation(process.argv.slice(2));
  const info = readRemoteShareInfo(invocation);
  logger.info(
    `Tunnelling the account API (${info.authApiPort}) and the host (${info.teamApiPort}) from ${invocation.sshHost}.`,
  );
  const tunnel = openTunnel(invocation.sshHost, [info.authApiPort, info.teamApiPort]);
  const stopTunnel = () => {
    if (tunnel.exitCode === null) tunnel.kill("SIGTERM");
  };
  process.once("exit", stopTunnel);
  await waitForTunnel(info.authApiPort, tunnel);
  const app = spawn(process.execPath, [resolve(projectRoot, "scripts/dev-services.ts"), "peer", "--foreground"], {
    cwd: projectRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      OPENBOT_AUTH_API_URL: `http://127.0.0.1:${info.authApiPort}`,
      OPENBOT_DEV_PEER_CONNECTION: info.connection,
    },
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => app.kill(signal));
  tunnel.once("exit", () => {
    logger.error("The SSH tunnel closed. Stopping the app.");
    app.kill("SIGTERM");
  });
  const code = await new Promise<number>((resolveExit) => app.once("exit", (exitCode) => resolveExit(exitCode ?? 1)));
  stopTunnel();
  process.exit(code);
}

if (import.meta.main) await main();
