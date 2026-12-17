import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const MOBILE = join(ROOT, "apps", "mobile");
const EXPO = join(ROOT, "node_modules", ".bin", "expo");
const REPORT = join(ROOT, ".openbot-build", "mobile-app-config-e2e.json");
const OPENBOT_ID = "run.openbot.mobile";
const ROBOTS_TEST_ID = "app.tryrobots.team";
const GOOGLE_SERVICES_FILE = "./google-services.json";

interface PublicConfig {
  android: { package: string; googleServicesFile?: string };
  extra: { androidRemotePush?: boolean };
  updates?: { enabled?: boolean };
}

interface Check {
  name: string;
  passed: boolean;
  detail: string;
}

const checks: Check[] = [];

function check(name: string, passed: boolean, detail: unknown): void {
  checks.push({ name, passed, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
}

function resolvePublicConfig(applicationId: string | undefined): PublicConfig {
  const env: NodeJS.ProcessEnv = { ...process.env, EXPO_NO_DOTENV: "1", EXPO_OFFLINE: "1", CI: "1" };
  delete env.ROBOTS_ANDROID_APPLICATION_ID;
  if (applicationId !== undefined) env.ROBOTS_ANDROID_APPLICATION_ID = applicationId;
  const child = spawnSync(EXPO, ["config", "--type", "public", "--json"], { cwd: MOBILE, env, encoding: "utf8" });
  if (child.status !== 0) throw new Error(`expo config failed (${child.status}): ${child.stderr}`);
  const config: PublicConfig = JSON.parse(child.stdout);
  return config;
}

process.env.ROBOTS_ANDROID_APPLICATION_ID = ROBOTS_TEST_ID;

const defaultConfig = resolvePublicConfig(undefined);
check(
  "a. default keeps the id run.openbot.mobile, Firebase and push, even when the shell exports another id",
  defaultConfig.android.package === OPENBOT_ID &&
    defaultConfig.android.googleServicesFile === GOOGLE_SERVICES_FILE &&
    defaultConfig.extra.androidRemotePush === true,
  defaultConfig.android,
);

const customConfig = resolvePublicConfig(ROBOTS_TEST_ID);
check("b. a custom id sets android.package", customConfig.android.package === ROBOTS_TEST_ID, customConfig.android);
check(
  "c. a custom id without a matching Firebase client omits Firebase and turns push off",
  customConfig.android.googleServicesFile === undefined && customConfig.extra.androidRemotePush === false,
  {
    googleServicesFile: customConfig.android.googleServicesFile,
    androidRemotePush: customConfig.extra.androidRemotePush,
  },
);

const matchingConfig = resolvePublicConfig(OPENBOT_ID);
check(
  "d. the id that google-services.json lists keeps Firebase and push, like the default",
  matchingConfig.android.package === OPENBOT_ID &&
    matchingConfig.android.googleServicesFile === GOOGLE_SERVICES_FILE &&
    matchingConfig.extra.androidRemotePush === true,
  matchingConfig.android,
);

const configs = { default: defaultConfig, custom: customConfig, matching: matchingConfig };
check(
  "e. over-the-air updates stay disabled in every case",
  Object.values(configs).every((config) => config.updates?.enabled === false),
  Object.fromEntries(Object.entries(configs).map(([name, config]) => [name, config.updates])),
);

const passed = checks.every((entry) => entry.passed);
mkdirSync(join(ROOT, ".openbot-build"), { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ passed, checks }, null, 2)}\n`);
for (const entry of checks) process.stdout.write(`${entry.passed ? "pass" : "FAIL"}  ${entry.name}\n`);
for (const entry of checks.filter((candidate) => !candidate.passed))
  process.stdout.write(`\n${entry.name}:\n${entry.detail}\n`);
process.stdout.write(`\nReport: ${REPORT}\n`);
process.exit(passed ? 0 : 1);
