import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { createDevelopmentDefaults } from "../development-secrets";

export const ROBOTS_SERVER_SERVICES = ["account", "signal", "host"] as const;
export type RobotsServerService = (typeof ROBOTS_SERVER_SERVICES)[number];

export interface RobotsServerConfig {
  repoRoot: string;
  dataDir: string;
  tailnetHost: string;
  ownerEmail: string;
  robotsAccountUrl: string;
  localPorts: { account: number; signal: number; signalHealth: number; teamApi: number; hostDebug: number };
  tailnetPorts: { account: number; signal: number; host: number };
}

interface RobotsServerUrls {
  account: string;
  signal: string;
  host: string;
  localAccount: string;
}

export const DEFAULT_ROBOTS_SERVER_CONFIG = {
  ownerEmail: "openbot-dev-host@example.com",
  robotsAccountUrl: "http://127.0.0.1:3193",
  localPorts: { account: 3195, signal: 3196, signalHealth: 3197, teamApi: 3198, hostDebug: 3199 },
  tailnetPorts: { account: 10010, signal: 10011, host: 10012 },
} as const;

export const ROBOTS_SERVER_RESERVED_TAILNET_PORTS = [10000, 10001, 10002, 10003] as const;

export function defaultRobotsServerDataDir(environment: NodeJS.ProcessEnv = process.env): string {
  const dataHome = environment.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(dataHome, "robots-server");
}

function robotsServerConfigPath(dataDir: string): string {
  return join(dataDir, "server.json");
}

export function robotsServerUnitName(service: RobotsServerService): string {
  return `robots-server-${service}.service`;
}

export function robotsServerUrls(config: RobotsServerConfig): RobotsServerUrls {
  const origin = (port: number, scheme: "https" | "wss") => `${scheme}://${config.tailnetHost}:${port}`;
  return {
    account: origin(config.tailnetPorts.account, "https"),
    signal: `${origin(config.tailnetPorts.signal, "wss")}/v1/signal`,
    host: origin(config.tailnetPorts.host, "https"),
    localAccount: `http://127.0.0.1:${config.localPorts.account}`,
  };
}

export function robotsServerDataPaths(dataDir: string) {
  return {
    identity: join(dataDir, "identity.json"),
    accountState: join(dataDir, "account-state"),
    hostProfile: join(dataDir, "host-profile"),
  };
}

export function readRobotsServerConfig(dataDir: string = defaultRobotsServerDataDir()): RobotsServerConfig {
  const path = robotsServerConfigPath(dataDir);
  if (!existsSync(path)) {
    throw new Error(`No RoBots server is installed in ${dataDir}. Run \`bun run server:install\` first.`);
  }
  return parseRobotsServerConfig(JSON.parse(readFileSync(path, "utf8")));
}

const port = z.number().int().min(1024).max(65535);
const robotsServerConfigSchema: z.ZodType<RobotsServerConfig> = z.object({
  repoRoot: z.string().min(1),
  dataDir: z.string().min(1),
  tailnetHost: z.string().refine(isTailnetHost),
  ownerEmail: z.string().min(3),
  robotsAccountUrl: z.string().url(),
  localPorts: z.object({ account: port, signal: port, signalHealth: port, teamApi: port, hostDebug: port }),
  tailnetPorts: z.object({ account: port, signal: port, host: port }),
});

export function parseRobotsServerConfig(value: unknown): RobotsServerConfig {
  const parsed = robotsServerConfigSchema.safeParse(value);
  if (!parsed.success) throw new Error("The RoBots server config is invalid. Run `bun run server:install` again.");
  return parsed.data;
}

export function isTailnetHost(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net$/u.test(value);
}

export function writeRobotsServerConfig(config: RobotsServerConfig): void {
  mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  writeFileSync(robotsServerConfigPath(config.dataDir), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export function ensureRobotsServerIdentity(dataDir: string): Record<string, string> {
  const path = robotsServerDataPaths(dataDir).identity;
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  const identity = {
    ...createDevelopmentDefaults(),
    REMOTE_SESSION_SECRET: randomHex(),
    TURN_SHARED_SECRET: randomHex(),
  };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(identity, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  return identity;
}

function randomHex(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
}

export const ROBOTS_SERVER_REPO_ROOT = resolve(import.meta.dirname, "..", "..");
