import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_ROBOTS_SERVER_CONFIG,
  defaultRobotsServerDataDir,
  ensureRobotsServerIdentity,
  isTailnetHost,
  ROBOTS_SERVER_REPO_ROOT,
  ROBOTS_SERVER_RESERVED_TAILNET_PORTS,
  ROBOTS_SERVER_SERVICES,
  type RobotsServerConfig,
  type RobotsServerService,
  readRobotsServerConfig,
  robotsServerDataPaths,
  robotsServerUnitName,
  robotsServerUrls,
  writeRobotsServerConfig,
} from "./config";
import {
  accountMigrationLaunch,
  ROBOTS_SERVER_BUILD_DIRECTORY,
  type RobotsServerLaunch,
  robotsServerLaunch,
} from "./services";
import { type TailnetServe, tailnetServeConflicts, tailnetServes } from "./tailnet-serve";
import { renderRobotsServerUnit } from "./units";

const READY_TIMEOUT_MS = 300_000;
const write = (line: string) => process.stdout.write(`${line}\n`);

function option(args: readonly string[], name: string): string | undefined {
  return args.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function runSync(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): string {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.status !== 0) {
    throw new Error(`\`${[command, ...args].join(" ")}\` failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

function readTailnetHost(): string {
  const status = JSON.parse(runSync("tailscale", ["status", "--json"]));
  const host = String(status?.Self?.DNSName ?? "").replace(/\.$/u, "");
  if (!isTailnetHost(host)) throw new Error("Tailscale does not report a MagicDNS name for this computer.");
  return host;
}

function serveTargets(config: RobotsServerConfig): TailnetServe[] {
  return [
    { port: config.tailnetPorts.account, target: `http://127.0.0.1:${config.localPorts.account}` },
    { port: config.tailnetPorts.signal, target: `http://127.0.0.1:${config.localPorts.signal}` },
    { port: config.tailnetPorts.host, target: `http://127.0.0.1:${config.localPorts.teamApi}` },
  ];
}

function publishTailnetServes(config: RobotsServerConfig): void {
  const wanted = serveTargets(config);
  const reserved = wanted.find((serve) => ROBOTS_SERVER_RESERVED_TAILNET_PORTS.some((port) => port === serve.port));
  if (reserved) throw new Error(`Tailnet port ${reserved.port} belongs to another service.`);
  const current = tailnetServes(JSON.parse(runSync("tailscale", ["serve", "status", "--json"])), config.tailnetHost);
  const conflicts = tailnetServeConflicts(current, wanted);
  if (conflicts.length > 0) {
    throw new Error(
      `Tailnet ports already serve something else: ${conflicts.map((serve) => `${serve.port} -> ${serve.target}`).join(", ")}.`,
    );
  }
  for (const serve of wanted) {
    if (current.some((existing) => existing.port === serve.port)) continue;
    runSync("tailscale", ["serve", "--bg", "--yes", `--https=${serve.port}`, serve.target]);
  }
}

function lingerEnabled(): boolean {
  const result = spawnSync("loginctl", ["show-user", userInfo().username, "-p", "Linger", "--value"], {
    encoding: "utf8",
  });
  return result.stdout.trim() === "yes";
}

async function install(args: readonly string[]): Promise<void> {
  const dataDir = option(args, "data-dir") ?? defaultRobotsServerDataDir();
  const config: RobotsServerConfig = {
    ...DEFAULT_ROBOTS_SERVER_CONFIG,
    localPorts: { ...DEFAULT_ROBOTS_SERVER_CONFIG.localPorts },
    tailnetPorts: { ...DEFAULT_ROBOTS_SERVER_CONFIG.tailnetPorts },
    ownerEmail: option(args, "owner-email") ?? DEFAULT_ROBOTS_SERVER_CONFIG.ownerEmail,
    robotsAccountUrl: option(args, "robots-account-url") ?? DEFAULT_ROBOTS_SERVER_CONFIG.robotsAccountUrl,
    repoRoot: ROBOTS_SERVER_REPO_ROOT,
    dataDir,
    tailnetHost: readTailnetHost(),
  };
  writeRobotsServerConfig(config);
  ensureRobotsServerIdentity(dataDir);
  for (const path of [robotsServerDataPaths(dataDir).accountState, robotsServerDataPaths(dataDir).hostProfile]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  write(`Building the host into ${ROBOTS_SERVER_BUILD_DIRECTORY}/.`);
  runSync(
    join(config.repoRoot, "node_modules", ".bin", "electron-vite"),
    ["build", "--outDir", ROBOTS_SERVER_BUILD_DIRECTORY],
    { cwd: config.repoRoot },
  );
  const unitDirectory = join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config"), "systemd", "user");
  mkdirSync(unitDirectory, { recursive: true });
  for (const service of ROBOTS_SERVER_SERVICES) {
    writeFileSync(
      join(unitDirectory, robotsServerUnitName(service)),
      renderRobotsServerUnit({
        service,
        bun: process.execPath,
        cli: join(config.repoRoot, "scripts", "robots-server", "cli.ts"),
        repoRoot: config.repoRoot,
        dataDir,
        path: process.env.PATH ?? "/usr/bin:/bin",
      }),
    );
  }
  runSync("systemctl", ["--user", "daemon-reload"]);
  runSync("systemctl", ["--user", "enable", ...ROBOTS_SERVER_SERVICES.map(robotsServerUnitName)]);
  runSync("systemctl", ["--user", "restart", ...ROBOTS_SERVER_SERVICES.map(robotsServerUnitName)]);
  publishTailnetServes(config);
  printStatus(config);
  if (!lingerEnabled()) {
    write("The services stop when you log out. To keep them running, run once:");
    write(`  sudo loginctl enable-linger ${userInfo().username}`);
  }
}

function printStatus(config: RobotsServerConfig): void {
  const urls = robotsServerUrls(config);
  write(`Account service: ${urls.account} (local ${urls.localAccount})`);
  write(`Signal:          ${urls.signal} (local 127.0.0.1:${config.localPorts.signal})`);
  write(`Host Team API:   ${urls.host} (local 127.0.0.1:${config.localPorts.teamApi})`);
  write(`Owner account:   ${config.ownerEmail}`);
  write(`Data:            ${config.dataDir}`);
  for (const service of ROBOTS_SERVER_SERVICES) {
    const state = spawnSync("systemctl", ["--user", "is-active", robotsServerUnitName(service)], { encoding: "utf8" });
    write(`${robotsServerUnitName(service)}: ${state.stdout.trim() || "unknown"}`);
  }
  write(`Connect a desktop: bun run dev:remote --server=${config.tailnetHost}`);
}

async function waitForHealth(url: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const healthy = await fetch(url, { signal: AbortSignal.timeout(2_000) })
      .then((response) => response.ok)
      .catch(() => false);
    if (healthy) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_000));
  }
  throw new Error(`${url} did not become healthy.`);
}

function runForeground(launch: RobotsServerLaunch): Promise<number> {
  const child = spawn(launch.command, launch.args, { cwd: launch.cwd, env: launch.env, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => child.kill(signal));
  }
  return new Promise((resolveExit) => {
    child.once("error", (error) => {
      process.stderr.write(`Could not start ${launch.command}: ${error.message}\n`);
      resolveExit(1);
    });
    child.once("exit", (code, signal) => resolveExit(code ?? (signal ? 1 : 0)));
  });
}

function isService(value: string | undefined): value is RobotsServerService {
  return ROBOTS_SERVER_SERVICES.some((service) => service === value);
}

async function run(args: readonly string[]): Promise<number> {
  const service = args[0];
  if (!isService(service)) throw new Error(`Usage: robots-server run <${ROBOTS_SERVER_SERVICES.join("|")}>`);
  const config = readRobotsServerConfig(option(args, "data-dir"));
  const identity = ensureRobotsServerIdentity(config.dataDir);
  if (service === "account") {
    const migrated = await runForeground(accountMigrationLaunch(config, process.env));
    if (migrated !== 0) return migrated;
  }
  if (service === "host") {
    if (!existsSync(join(config.repoRoot, ROBOTS_SERVER_BUILD_DIRECTORY, "main", "start.js"))) {
      throw new Error("The host build is missing. Run `bun run server:install` again.");
    }
    await waitForHealth(`${robotsServerUrls(config).localAccount}/health/live`);
    await waitForHealth(`http://127.0.0.1:${config.localPorts.signalHealth}/health/ready`);
  }
  return runForeground(robotsServerLaunch(config, service, identity, process.env));
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "install") return install(args);
  if (command === "status") return printStatus(readRobotsServerConfig(option(args, "data-dir")));
  if (command === "run") {
    process.exitCode = await run(args);
    return;
  }
  throw new Error("Usage: bun scripts/robots-server/cli.ts <install|status|run <service>>");
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
