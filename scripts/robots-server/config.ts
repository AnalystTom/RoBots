import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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
  publish: "tailnet" | "loopback";
  ownerEmail: string;
  allowedEmails: string[];
  robotsAccountUrl: string;
  localPorts: { account: number; signal: number; signalHealth: number; teamApi: number; hostDebug: number };
  tailnetPorts: { account: number; signal: number; host: number };
  publicHosts: RobotsServerPublicHosts | null;
}

export interface RobotsServerPublicHosts {
  account: string;
  signal: string;
  host: string;
}

interface RobotsServerUrls {
  account: string;
  signal: string;
  host: string;
  localAccount: string;
}

export const DEFAULT_ROBOTS_SERVER_CONFIG = {
  publish: "tailnet",
  robotsAccountUrl: "https://app.tryrobots.app",
  localPorts: { account: 3195, signal: 3196, signalHealth: 3197, teamApi: 3198, hostDebug: 3199 },
  tailnetPorts: { account: 10010, signal: 10011, host: 10012 },
  publicHosts: null,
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
  const localAccount = `http://127.0.0.1:${config.localPorts.account}`;
  if (config.publish === "loopback") {
    return {
      account: localAccount,
      signal: `ws://127.0.0.1:${config.localPorts.signal}/v1/signal`,
      host: `http://127.0.0.1:${config.localPorts.teamApi}`,
      localAccount,
    };
  }
  if (config.publicHosts) {
    return {
      account: `https://${config.publicHosts.account}`,
      signal: `wss://${config.publicHosts.signal}/v1/signal`,
      host: `https://${config.publicHosts.host}`,
      localAccount,
    };
  }
  const origin = (port: number, scheme: "https" | "wss") => `${scheme}://${config.tailnetHost}:${port}`;
  return {
    account: origin(config.tailnetPorts.account, "https"),
    signal: `${origin(config.tailnetPorts.signal, "wss")}/v1/signal`,
    host: origin(config.tailnetPorts.host, "https"),
    localAccount,
  };
}

export function robotsAccountAllowedHosts(config: RobotsServerConfig): string {
  return [config.tailnetHost, ...(config.publicHosts ? [config.publicHosts.account] : [])].join(",");
}

export function robotsServerDataPaths(dataDir: string) {
  return {
    identity: join(dataDir, "identity.json"),
    accountState: join(dataDir, "account-state"),
    hostProfile: join(dataDir, "host-profile"),
    hostRegistry: join(dataDir, "host-registry"),
  };
}

export function readRobotsServerConfig(dataDir: string = defaultRobotsServerDataDir()): RobotsServerConfig {
  const path = robotsServerConfigPath(dataDir);
  if (!existsSync(path)) {
    throw new Error(`No RoBots server is installed in ${dataDir}. Run \`bun run server:install\` first.`);
  }
  return parseRobotsServerConfig(JSON.parse(readFileSync(path, "utf8")));
}

export function readInstalledRobotsServerConfig(dataDir: string): RobotsServerConfig | null {
  return existsSync(robotsServerConfigPath(dataDir)) ? readRobotsServerConfig(dataDir) : null;
}

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[^\s@,]{1,64}@[^\s@,]+\.[^\s@,]+$/u);

export function readEmailList(value: string): string[] {
  return value
    .split(",")
    .map((email) => email.trim())
    .filter((email) => email.length > 0)
    .map((email) => {
      const parsed = emailSchema.safeParse(email);
      if (!parsed.success) throw new Error(`${email} is not an email address.`);
      return parsed.data;
    });
}

export function robotsAccountAllowedEmails(config: RobotsServerConfig): string {
  return [...new Set([config.ownerEmail, ...config.allowedEmails])].join(",");
}

const port = z.number().int().min(1024).max(65535);
const publicHost = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/u)
  .refine((host) => !host.endsWith(".ts.net"));
const robotsServerConfigSchema: z.ZodType<RobotsServerConfig, unknown> = z.object({
  repoRoot: z.string().min(1),
  dataDir: z.string().min(1),
  tailnetHost: z.string().refine(isTailnetHost),
  publish: z.enum(["tailnet", "loopback"]).default("tailnet"),
  ownerEmail: emailSchema,
  allowedEmails: z.array(emailSchema).default([]),
  robotsAccountUrl: z.string().url(),
  localPorts: z.object({ account: port, signal: port, signalHealth: port, teamApi: port, hostDebug: port }),
  tailnetPorts: z.object({ account: port, signal: port, host: port }),
  publicHosts: z.object({ account: publicHost, signal: publicHost, host: publicHost }).nullable().default(null),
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

export const DEVELOPMENT_CODE_KEY = "DEVELOPMENT_CODE_KEY";

export function ensureRobotsServerIdentity(dataDir: string): Record<string, string> {
  const path = robotsServerDataPaths(dataDir).identity;
  const existing: Record<string, string> | null = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  if (existing?.[DEVELOPMENT_CODE_KEY]) return existing;
  const identity = existing ?? {
    ...createDevelopmentDefaults(),
    REMOTE_SESSION_SECRET: randomHex(),
    TURN_SHARED_SECRET: randomHex(),
  };
  identity[DEVELOPMENT_CODE_KEY] = randomHex();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const staging = `${path}.${process.pid}.tmp`;
  writeFileSync(staging, `${JSON.stringify(identity, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  renameSync(staging, path);
  return identity;
}

function randomHex(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
}

export const ROBOTS_SERVER_REPO_ROOT = resolve(import.meta.dirname, "..", "..");
