import { type RobotsServerService, robotsServerUnitName } from "./config";

interface RobotsServerUnitInput {
  service: RobotsServerService;
  bun: string;
  cli: string;
  repoRoot: string;
  dataDir: string;
  path: string;
}

const HOST_DEPENDENCIES: readonly RobotsServerService[] = ["account", "signal"];

const DESCRIPTIONS: Record<RobotsServerService, string> = {
  account: "RoBots always-on server: account service",
  signal: "RoBots always-on server: signal",
  host: "RoBots always-on server: host",
};

function systemdValue(value: string): string {
  if (/[\s"\\%$]/u.test(value)) throw new Error(`The unit value has characters systemd cannot keep: ${value}`);
  return value;
}

export function renderRobotsServerUnit(input: RobotsServerUnitInput): string {
  const dependencies = input.service === "host" ? HOST_DEPENDENCIES.map(robotsServerUnitName).join(" ") : "";
  return [
    "[Unit]",
    `Description=${DESCRIPTIONS[input.service]}`,
    "After=network-online.target",
    ...(dependencies ? [`Wants=${dependencies}`, `After=${dependencies}`] : []),
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    "Type=simple",
    `WorkingDirectory=${systemdValue(input.repoRoot)}`,
    `Environment=PATH=${systemdValue(input.path)}`,
    `ExecStart=${systemdValue(input.bun)} ${systemdValue(input.cli)} run ${input.service} --data-dir=${systemdValue(input.dataDir)}`,
    "Restart=always",
    "RestartSec=5",
    "TimeoutStopSec=30",
    "CPUWeight=1000",
    "IOWeight=1000",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

export const ROBOTS_SERVER_WATCHDOG_UNIT = "robots-server-watchdog.service";
export const ROBOTS_SERVER_WATCHDOG_TIMER = "robots-server-watchdog.timer";

export function renderRobotsServerWatchdogUnits(input: Omit<RobotsServerUnitInput, "service" | "repoRoot">): {
  service: string;
  timer: string;
} {
  return {
    service: [
      "[Unit]",
      "Description=Restart RoBots server units that stop answering for several checks in a row",
      "",
      "[Service]",
      "Type=oneshot",
      `Environment=PATH=${systemdValue(input.path)}`,
      `ExecStart=${systemdValue(input.bun)} ${systemdValue(input.cli)} watchdog --data-dir=${systemdValue(input.dataDir)}`,
      "",
    ].join("\n"),
    timer: [
      "[Unit]",
      "Description=Check RoBots server health every 2 minutes",
      "",
      "[Timer]",
      "OnBootSec=5min",
      "OnUnitActiveSec=2min",
      "",
      "[Install]",
      "WantedBy=timers.target",
      "",
    ].join("\n"),
  };
}
