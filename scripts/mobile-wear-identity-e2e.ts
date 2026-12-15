import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const MOBILE = join(ROOT, "apps", "mobile");
const EXPO = join(ROOT, "node_modules", ".bin", "expo");
const REPORT = join(ROOT, ".openbot-build", "mobile-wear-identity-e2e.json");
const OPENBOT_ID = "run.openbot.mobile";
const ROBOTS_TEST_ID = "app.tryrobots.team";
const FIXTURE_APP_ID = "1:111111111111:android:0000000000000000000000";
const NONE = "<none>";
const SKIPPED_COPY = new Set(["node_modules", "android", "ios", ".expo", ".openbot-build"]);
const GRADLEW = join("android", "gradlew");
const INIT_SCRIPT = `gradle.projectsEvaluated {
  if (gradle.parent != null) return
  def android = gradle.rootProject.project(':wear').extensions.getByName('android')
  def googleAppId = android.defaultConfig.resValues.get('string/google_app_id')
  println("WEAR_APPLICATION_ID=" + android.defaultConfig.applicationId)
  println("WEAR_GOOGLE_APP_ID=" + (googleAppId ? googleAppId.value : "${NONE}"))
}
`;

interface GoogleServices {
  client: { client_info: { mobilesdk_app_id: string; android_client_info: { package_name: string } } }[];
}

interface WearIdentity {
  applicationId: string;
  googleAppId: string;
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

function outputValue(output: string, key: string): string {
  const line = output.split("\n").find((candidate) => candidate.startsWith(`${key}=`));
  if (line === undefined) throw new Error(`gradle printed no ${key}:\n${output}`);
  return line.slice(key.length + 1).trim();
}

function resolveWearIdentity(applicationId: string | undefined, googleServices?: GoogleServices): WearIdentity {
  const work = mkdtempSync(join(tmpdir(), "openbot-mobile-wear-e2e-"));
  try {
    const app = join(work, "apps", "mobile");
    cpSync(MOBILE, app, { recursive: true, filter: (source) => !SKIPPED_COPY.has(relative(MOBILE, source)) });
    symlinkSync(join(ROOT, "node_modules"), join(work, "node_modules"));
    symlinkSync(join(ROOT, "packages"), join(work, "packages"));
    if (googleServices !== undefined)
      writeFileSync(join(app, "google-services.json"), `${JSON.stringify(googleServices, null, 2)}\n`);
    const init = join(work, "wear-identity.init.gradle");
    writeFileSync(init, INIT_SCRIPT);

    const env: NodeJS.ProcessEnv = { ...process.env, EXPO_NO_DOTENV: "1", EXPO_OFFLINE: "1", CI: "1" };
    delete env.ROBOTS_ANDROID_APPLICATION_ID;
    if (applicationId !== undefined) env.ROBOTS_ANDROID_APPLICATION_ID = applicationId;

    const prebuild = spawnSync(EXPO, ["prebuild", "--platform", "android", "--no-install"], {
      cwd: app,
      env,
      encoding: "utf8",
    });
    if (prebuild.status !== 0) throw new Error(`expo prebuild failed (${prebuild.status}):\n${prebuild.stderr}`);

    const gradle = spawnSync(join(app, GRADLEW), ["--no-daemon", "--console=plain", "-q", "-I", init, "help"], {
      cwd: join(app, "android"),
      env,
      encoding: "utf8",
    });
    if (gradle.status !== 0) throw new Error(`gradle failed (${gradle.status}):\n${gradle.stdout}${gradle.stderr}`);
    return {
      applicationId: outputValue(gradle.stdout, "WEAR_APPLICATION_ID"),
      googleAppId: outputValue(gradle.stdout, "WEAR_GOOGLE_APP_ID"),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const committed: GoogleServices = JSON.parse(readFileSync(join(MOBILE, "google-services.json"), "utf8"));
const openbotClient = committed.client.find(
  (client) => client.client_info.android_client_info.package_name === OPENBOT_ID,
);
if (openbotClient === undefined) throw new Error(`google-services.json has no client for ${OPENBOT_ID}`);
const [template] = committed.client;
const matchingFixture: GoogleServices = {
  ...committed,
  client: [
    {
      ...template,
      client_info: {
        ...template.client_info,
        mobilesdk_app_id: FIXTURE_APP_ID,
        android_client_info: { package_name: ROBOTS_TEST_ID },
      },
    },
  ],
};

process.env.ROBOTS_ANDROID_APPLICATION_ID = ROBOTS_TEST_ID;

const defaultWear = resolveWearIdentity(undefined);
check(
  "a. default identity: Wear uses run.openbot.mobile and the committed Firebase client",
  defaultWear.applicationId === OPENBOT_ID && defaultWear.googleAppId === openbotClient.client_info.mobilesdk_app_id,
  defaultWear,
);

const customWear = resolveWearIdentity(ROBOTS_TEST_ID);
check(
  "b. custom id without a matching client: Wear uses the custom id and no Firebase resources",
  customWear.applicationId === ROBOTS_TEST_ID && customWear.googleAppId === NONE,
  customWear,
);

const fixtureWear = resolveWearIdentity(ROBOTS_TEST_ID, matchingFixture);
check(
  "c. custom id with a matching client: Wear takes Firebase from that client",
  fixtureWear.applicationId === ROBOTS_TEST_ID && fixtureWear.googleAppId === FIXTURE_APP_ID,
  fixtureWear,
);

const passed = checks.every((entry) => entry.passed);
mkdirSync(join(ROOT, ".openbot-build"), { recursive: true });
writeFileSync(REPORT, `${JSON.stringify({ passed, checks }, null, 2)}\n`);
for (const entry of checks) process.stdout.write(`${entry.passed ? "pass" : "FAIL"}  ${entry.name}\n`);
for (const entry of checks.filter((candidate) => !candidate.passed))
  process.stdout.write(`\n${entry.name}:\n${entry.detail}\n`);
process.stdout.write(`\nReport: ${REPORT}\n`);
process.exit(passed ? 0 : 1);
