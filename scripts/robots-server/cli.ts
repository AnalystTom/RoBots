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
  readEmailList,
  readInstalledRobotsServerConfig,
  readRobotsServerConfig,
  robotsServerDataPaths,
  robotsServerUnitName,
  robotsServerUrls,
  writeRobotsServerConfig,
} from "./config";
import { adoptHostProfile } from "./host-profile";
import { moveServerOwnership, ownerSignInOnServer, retryUntil, waitForOwnerConnection } from "./owner-migration";
import { hasLocalChanges, headCommit, LIVE_BRANCH, recordBuiltCommit, shortCommit } from "./server-version";
import {
  accountMigrationLaunch,
  ROBOTS_SERVER_BUILD_DIRECTORY,
  type RobotsServerLaunch,
  robotsServerLaunch,
} from "./services";
import { type TailnetServe, tailnetServeConflicts, tailnetServes } from "./tailnet-serve";
import {
  ROBOTS_SERVER_WATCHDOG_TIMER,
  ROBOTS_SERVER_WATCHDOG_UNIT,
  renderRobotsServerUnit,
  renderRobotsServerWatchdogUnits,
} from "./units";
import { runWatchdog, WATCHDOG_FAILED_CHECKS_BEFORE_RESTART } from "./watchdog";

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

function restartUnits(services: readonly RobotsServerService[]): Promise<void> {
  runSync("systemctl", ["--user", "restart", ...services.map(robotsServerUnitName)]);
  return Promise.resolve();
}

async function install(args: readonly string[]): Promise<void> {
  const dataDir = option(args, "data-dir") ?? defaultRobotsServerDataDir();
  const previous = readInstalledRobotsServerConfig(dataDir);
  const [ownerEmail] = readEmailList(option(args, "owner-email") ?? previous?.ownerEmail ?? "");
  if (!ownerEmail) throw new Error("Usage: bun run server:install --owner-email=<your RoBots account email>");
  const allowedEmails = option(args, "allow-emails");
  const config: RobotsServerConfig = {
    ...DEFAULT_ROBOTS_SERVER_CONFIG,
    localPorts: { ...DEFAULT_ROBOTS_SERVER_CONFIG.localPorts },
    tailnetPorts: { ...DEFAULT_ROBOTS_SERVER_CONFIG.tailnetPorts },
    ownerEmail,
    allowedEmails: allowedEmails === undefined ? (previous?.allowedEmails ?? []) : readEmailList(allowedEmails),
    robotsAccountUrl: option(args, "robots-account-url") ?? DEFAULT_ROBOTS_SERVER_CONFIG.robotsAccountUrl,
    repoRoot: ROBOTS_SERVER_REPO_ROOT,
    dataDir,
    tailnetHost: readTailnetHost(),
  };
  writeRobotsServerConfig(config);
  const identity = ensureRobotsServerIdentity(dataDir);
  const paths = robotsServerDataPaths(dataDir);
  for (const path of [paths.accountState, paths.hostProfile, paths.hostRegistry]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  const commit = headCommit(config.repoRoot);
  if (hasLocalChanges(config.repoRoot)) {
    throw new Error(
      `${config.repoRoot} has local changes. Commit them first, so that clients can run the same version.`,
    );
  }
  write(`Building ${shortCommit(commit)} into ${ROBOTS_SERVER_BUILD_DIRECTORY}/.`);
  runSync(
    join(config.repoRoot, "node_modules", ".bin", "electron-vite"),
    ["build", "--outDir", ROBOTS_SERVER_BUILD_DIRECTORY],
    { cwd: config.repoRoot },
  );
  recordBuiltCommit(config.repoRoot, join(config.repoRoot, ROBOTS_SERVER_BUILD_DIRECTORY), commit);
  write(`Published ${shortCommit(commit)} as origin/${LIVE_BRANCH}.`);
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
  const watchdog = renderRobotsServerWatchdogUnits({
    bun: process.execPath,
    cli: join(config.repoRoot, "scripts", "robots-server", "cli.ts"),
    dataDir,
    path: process.env.PATH ?? "/usr/bin:/bin",
  });
  writeFileSync(join(unitDirectory, ROBOTS_SERVER_WATCHDOG_UNIT), watchdog.service);
  writeFileSync(join(unitDirectory, ROBOTS_SERVER_WATCHDOG_TIMER), watchdog.timer);
  runSync("systemctl", ["--user", "daemon-reload"]);
  runSync("systemctl", ["--user", "enable", ...ROBOTS_SERVER_SERVICES.map(robotsServerUnitName)]);
  runSync("systemctl", ["--user", "enable", "--now", ROBOTS_SERVER_WATCHDOG_TIMER]);
  const profileSource = option(args, "host-profile-from");
  if (profileSource) {
    runSync("systemctl", ["--user", "stop", robotsServerUnitName("host")]);
    const adopted = adoptHostProfile({
      source: profileSource,
      destination: paths.hostProfile,
      ownerEmail: config.ownerEmail,
    });
    write(`The host now runs ${adopted.server.serverName} from ${profileSource}.`);
    if (adopted.previous) write(`The previous host profile is kept in ${adopted.previous}.`);
  }
  await restartUnits(ROBOTS_SERVER_SERVICES);
  publishTailnetServes(config);
  if (profileSource) {
    const token = await retryUntil(
      `${config.ownerEmail} signs in on the server`,
      () => ownerSignInOnServer(config, identity, config.ownerEmail),
      READY_TIMEOUT_MS,
    );
    const connection = await waitForOwnerConnection(config, token);
    write(`${connection.username} owns ${connection.serverName}.`);
  } else if (previous && previous.ownerEmail !== config.ownerEmail) {
    write(`Moving the server from its previous owner to ${config.ownerEmail}.`);
    const moved = await moveServerOwnership({
      config,
      identity,
      previousOwnerEmail: previous.ownerEmail,
      restartHost: () => restartUnits(["host"]),
    });
    write(moved === "moved" ? "The server has its new owner." : "The owner already owns the server.");
  }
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
  write(`RoBots sign-in:  ${config.robotsAccountUrl} (${config.allowedEmails.length + 1} allowed emails)`);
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

async function transferOwner(args: readonly string[]): Promise<void> {
  const config = readRobotsServerConfig(option(args, "data-dir"));
  const [previousOwnerEmail] = readEmailList(option(args, "from") ?? "");
  if (!previousOwnerEmail) throw new Error("Usage: robots-server transfer-owner --from=<previous owner email>");
  const moved = await moveServerOwnership({
    config,
    identity: ensureRobotsServerIdentity(config.dataDir),
    previousOwnerEmail,
    restartHost: () => restartUnits(["host"]),
  });
  write(moved === "moved" ? `The server now belongs to ${config.ownerEmail}.` : "The owner already owns the server.");
}

async function watchdog(args: readonly string[]): Promise<void> {
  const verdict = await runWatchdog(readRobotsServerConfig(option(args, "data-dir")), (units) =>
    runSync("systemctl", ["--user", "restart", ...units]),
  );
  const counts = `account ${verdict.failedChecks.account}, host ${verdict.failedChecks.host}`;
  write(
    verdict.restart.length > 0
      ? `Restarted ${verdict.restart.join(" and ")} after ${WATCHDOG_FAILED_CHECKS_BEFORE_RESTART} failed checks in a row.`
      : `Failed checks in a row: ${counts}.`,
  );
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "install") return install(args);
  if (command === "status") return printStatus(readRobotsServerConfig(option(args, "data-dir")));
  if (command === "transfer-owner") return transferOwner(args);
  if (command === "watchdog") return watchdog(args);
  if (command === "run") {
    process.exitCode = await run(args);
    return;
  }
  throw new Error(
    "Usage: bun scripts/robots-server/cli.ts <install|status|transfer-owner --from=<email>|watchdog|run <service>>",
  );
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
