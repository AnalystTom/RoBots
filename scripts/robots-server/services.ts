import { createRequire } from "node:module";
import { join } from "node:path";
import { BUILD_COMMIT_VARIABLE } from "../../src/main/build-commit";
import { withoutElectronRuntimeFlags } from "../electron-spawn-env";
import { resolvePackageBin } from "../package-bin";
import {
  DEVELOPMENT_CODE_KEY,
  type RobotsServerConfig,
  type RobotsServerService,
  robotsAccountAllowedEmails,
  robotsAccountAllowedHosts,
  robotsServerDataPaths,
  robotsServerUrls,
} from "./config";
import { readBuiltCommit } from "./server-version";

export interface RobotsServerLaunch {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

const ACCOUNT_IDENTITY_KEYS = [
  "AUTH_EXPOSE_DEVELOPMENT_CODE",
  "SKILLS_ADMIN_TOKEN",
  "SITE_REPORT_HASH_SECRET",
  "COMPANY_SIGN_IN_SECRET",
  "REMOTE_AUTH_WEBHOOK_SECRET",
  "REMOTE_TICKET_PRIVATE_JWK",
  "REMOTE_TICKET_PUBLIC_JWKS",
] as const;

const SIGNAL_IDENTITY_KEYS = [
  "REMOTE_TICKET_PUBLIC_JWKS",
  "REMOTE_AUTH_WEBHOOK_SECRET",
  "REMOTE_SESSION_SECRET",
  "TURN_SHARED_SECRET",
] as const;

const DESKTOP_SESSION_KEYS = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "ELECTRON_RENDERER_URL"] as const;

export const ROBOTS_SERVER_BUILD_DIRECTORY = "out-robots-server";

function pick(identity: Record<string, string>, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((key) => (identity[key] === undefined ? [] : [[key, identity[key]]])));
}

function requiredIdentity(identity: Record<string, string>, key: string): string {
  const value = identity[key];
  if (!value) throw new Error(`The server identity has no ${key}. Run \`bun run server:install\` again.`);
  return value;
}

function baseEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const base = withoutElectronRuntimeFlags(environment);
  for (const key of DESKTOP_SESSION_KEYS) delete base[key];
  for (const key of Object.keys(base)) if (key.startsWith("DOTENV_") || key.startsWith("OPENBOT_")) delete base[key];
  return base;
}

const ROBOTS_SERVER_PUBLIC_STUN_URL = "stun:stun.cloudflare.com:3478";

export function accountMigrationLaunch(config: RobotsServerConfig, environment: NodeJS.ProcessEnv): RobotsServerLaunch {
  const accountDirectory = join(config.repoRoot, "apps", "auth-api");
  return {
    command: resolvePackageBin(config.repoRoot, "wrangler"),
    args: [
      "d1",
      "migrations",
      "apply",
      "openbot-auth",
      "--local",
      "--persist-to",
      robotsServerDataPaths(config.dataDir).accountState,
    ],
    cwd: accountDirectory,
    env: { ...baseEnvironment(environment), CI: "1", WRANGLER_SEND_METRICS: "false" },
  };
}

export function robotsServerLaunch(
  config: RobotsServerConfig,
  service: RobotsServerService,
  identity: Record<string, string>,
  environment: NodeJS.ProcessEnv,
): RobotsServerLaunch {
  const urls = robotsServerUrls(config);
  const base = baseEnvironment(environment);
  const paths = robotsServerDataPaths(config.dataDir);
  if (service === "account") {
    return {
      command: resolvePackageBin(config.repoRoot, "vite"),
      args: ["dev", "--clearScreen", "false"],
      cwd: join(config.repoRoot, "apps", "auth-api"),
      env: {
        ...base,
        ...pick(identity, ACCOUNT_IDENTITY_KEYS),
        AUTH_EXPOSE_DEVELOPMENT_CODE: "true",
        AUTH_DEVELOPMENT_CODE_KEY: requiredIdentity(identity, DEVELOPMENT_CODE_KEY),
        OPENBOT_API_HOST: "127.0.0.1",
        OPENBOT_API_PORT: String(config.localPorts.account),
        OPENBOT_API_ALLOWED_HOSTS: robotsAccountAllowedHosts(config),
        OPENBOT_API_STATE_DIR: paths.accountState,
        REMOTE_SIGNAL_URL: urls.signal,
        REMOTE_SIGNAL_HOMES: "",
        REMOTE_AUTH_WEBHOOK_URL: `http://127.0.0.1:${config.localPorts.signal}/internal/auth-events`,
        REMOTE_AUTH_WEBHOOK_URLS: "",
        HOSTED_SERVERS_ENABLED: "false",
        ROBOTS_ACCOUNT_URL: config.robotsAccountUrl,
        ROBOTS_ACCOUNT_ALLOWED_EMAILS: robotsAccountAllowedEmails(config),
        WRANGLER_SEND_METRICS: "false",
      },
    };
  }
  if (service === "signal") {
    return {
      command: process.execPath,
      args: [join(config.repoRoot, "remote", "api", "src", "index.ts")],
      cwd: join(config.repoRoot, "remote", "api"),
      env: {
        ...base,
        ...pick(identity, SIGNAL_IDENTITY_KEYS),
        REMOTE_SIGNAL_HOST: "127.0.0.1",
        REMOTE_SIGNAL_PORT: String(config.localPorts.signal),
        REMOTE_HEALTH_PORT: String(config.localPorts.signalHealth),
        REMOTE_TLS_DISABLED: "true",
        REMOTE_CONTROL_PLANE_URL: urls.localAccount,
        TURN_HOST: "127.0.0.1",
        STUN_URLS: ROBOTS_SERVER_PUBLIC_STUN_URL,
      },
    };
  }
  const electron: string = createRequire(join(config.repoRoot, "package.json"))("electron");
  return {
    command: electron,
    args: [
      "--ozone-platform=headless",
      "--disable-gpu",
      "--password-store=basic",
      `--user-data-dir=${paths.hostProfile}`,
      join(config.repoRoot, ROBOTS_SERVER_BUILD_DIRECTORY, "main", "start.js"),
    ],
    cwd: config.repoRoot,
    env: {
      ...base,
      OPENBOT_APP_VARIANT: "dev",
      [BUILD_COMMIT_VARIABLE]: readBuiltCommit(join(config.repoRoot, ROBOTS_SERVER_BUILD_DIRECTORY)) ?? "",
      OPENBOT_DEV_REMOTE_ROLE: "host",
      OPENBOT_DEV_TEST_CLIENT_ENABLED: "0",
      OPENBOT_DEV_CONNECTION_ACCOUNT: "owner",
      OPENBOT_DEV_HOST_EMAIL: config.ownerEmail,
      OPENBOT_DEV_ACCOUNT_CODE_KEY: requiredIdentity(identity, DEVELOPMENT_CODE_KEY),
      OPENBOT_DEV_REGISTRY_DIR: paths.hostRegistry,
      OPENBOT_DEV_WINDOW_FOCUS: "background",
      OPENBOT_DEV_TEAM_API_PORT: String(config.localPorts.teamApi),
      OPENBOT_DEV_REMOTE_DEBUGGING_PORT: String(config.localPorts.hostDebug),
      OPENBOT_AUTH_API_URL: urls.localAccount,
      OPENBOT_MOBILE_AUTH_API_URL: urls.account,
      ...(config.publish === "tailnet" ? { OPENBOT_REMOTE_SIGNAL_URL: urls.signal } : {}),
    },
  };
}
