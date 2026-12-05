import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type RobotsServerConfig, robotsServerUnitName } from "./config";

export const WATCHDOG_FAILED_CHECKS_BEFORE_RESTART = 3;
const WATCHDOG_CHECK_TIMEOUT_MS = 20_000;
const WATCHED_SERVICES = ["account", "host"] as const;
type WatchedService = (typeof WATCHED_SERVICES)[number];

const failedChecksSchema = z.object({ account: z.number().int().min(0), host: z.number().int().min(0) });
export type FailedChecks = z.infer<typeof failedChecksSchema>;
const NO_FAILED_CHECKS: FailedChecks = { account: 0, host: 0 };

export interface WatchdogVerdict {
  failedChecks: FailedChecks;
  restart: WatchedService[];
}

export function judgeWatchdogChecks(
  previous: FailedChecks,
  answered: Record<WatchedService, boolean>,
): WatchdogVerdict {
  const counted: FailedChecks = {
    account: answered.account ? 0 : previous.account + 1,
    host: answered.host ? 0 : previous.host + 1,
  };
  const restart = WATCHED_SERVICES.filter((service) => counted[service] >= WATCHDOG_FAILED_CHECKS_BEFORE_RESTART);
  for (const service of restart) counted[service] = 0;
  return { failedChecks: counted, restart };
}

function healthUrl(config: RobotsServerConfig, service: WatchedService): string {
  return service === "account"
    ? `http://127.0.0.1:${config.localPorts.account}/health/live`
    : `http://127.0.0.1:${config.localPorts.teamApi}/v1/compatibility`;
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(WATCHDOG_CHECK_TIMEOUT_MS) });
    return response.ok;
  } catch {
    return false;
  }
}

function watchdogStatePath(config: RobotsServerConfig): string {
  return join(config.dataDir, "watchdog.json");
}

function readFailedChecks(path: string): FailedChecks {
  if (!existsSync(path)) return NO_FAILED_CHECKS;
  const parsed = failedChecksSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
  return parsed.success ? parsed.data : NO_FAILED_CHECKS;
}

export async function runWatchdog(
  config: RobotsServerConfig,
  restartUnits: (units: string[]) => void,
): Promise<WatchdogVerdict> {
  const path = watchdogStatePath(config);
  const [account, host] = await Promise.all(WATCHED_SERVICES.map((service) => answers(healthUrl(config, service))));
  const verdict = judgeWatchdogChecks(readFailedChecks(path), { account: account ?? false, host: host ?? false });
  writeFileSync(path, `${JSON.stringify(verdict.failedChecks)}\n`, { mode: 0o600 });
  if (verdict.restart.length > 0) restartUnits(verdict.restart.map(robotsServerUnitName));
  return verdict;
}
