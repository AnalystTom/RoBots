import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { extractFile } from "@electron/asar";
import { createOpenBotLogger } from "@openbot/logging";
import { BUILT_IN_SERVER_APP, type BuiltInServer, readBuiltInServer } from "../src/main/built-in-server";
import { DEFAULT_ROBOTS_SERVER_CONFIG, isTailnetHost } from "./robots-server/config";
import { readScriptArguments } from "./script-arguments";

const repositoryRoot = resolve(import.meta.dirname, "..");
const mobileRoot = join(repositoryRoot, "apps/mobile");
const logger = createOpenBotLogger("robots-clients");
const ANDROID_ABIS = ["armeabi-v7a", "arm64-v8a", "x86", "x86_64"];

const USAGE = `Build a RoBots client that connects to one RoBots server.

  bun run build:robots-android --server=<machine>.<tailnet>.ts.net [--abi=arm64-v8a,x86_64] [--out=<dir>]
  bun run build:robots-mac --server=<machine>.<tailnet>.ts.net

--server is the tailnet name of the always-on server (\`bun run server:install\`). The account service
and Signal URLs come from its Tailscale ports. --account-url and --signal-url replace them.`;

export function serverForBuild(input: {
  server?: string | undefined;
  accountUrl?: string | undefined;
  signalUrl?: string | undefined;
}): BuiltInServer {
  const host = input.server?.replace(/^\w+:\/\//u, "").replace(/[:/].*$/u, "");
  if (input.server && !isTailnetHost(host))
    throw new Error(`${input.server} is not a <machine>.<tailnet>.ts.net name.`);
  const { account, signal } = DEFAULT_ROBOTS_SERVER_CONFIG.tailnetPorts;
  const accountUrl = input.accountUrl ?? (host ? `https://${host}:${account}` : undefined);
  const signalUrl = input.signalUrl ?? (host ? `wss://${host}:${signal}/v1/signal` : undefined);
  const server = readBuiltInServer({ ROBOTS_BUILT_IN_ACCOUNT_URL: accountUrl, ROBOTS_BUILT_IN_SIGNAL_URL: signalUrl });
  if (!server) throw new Error("Give --server=<machine>.<tailnet>.ts.net.");
  return server;
}

function run(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  logger.info(`$ ${[command, ...args].join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", cwd: repositoryRoot, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited with ${result.status ?? "a signal"}.`);
}

function output(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function megabytes(path: string): string {
  return `${(statSync(path).size / 1024 / 1024).toFixed(1)} MB`;
}

function androidSdk(): string {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(homedir(), "Android/Sdk");
  if (!existsSync(join(sdk, "platform-tools"))) throw new Error(`No Android SDK in ${sdk}. Set ANDROID_HOME.`);
  return sdk;
}

function javaHome(): string {
  if (process.env.JAVA_HOME) return process.env.JAVA_HOME;
  const fromMise = spawnSync("mise", ["where", "java@temurin-17"], { encoding: "utf8" });
  if (fromMise.status === 0 && fromMise.stdout.trim()) return fromMise.stdout.trim();
  throw new Error("Set JAVA_HOME to a Java 17 JDK.");
}

function newestBuildTool(sdk: string, name: string): string {
  const directory = join(sdk, "build-tools");
  const version = readdirSync(directory)
    .filter((candidate) => existsSync(join(directory, candidate, name)))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
    .at(-1);
  if (!version) throw new Error(`The Android build tools in ${directory} have no ${name}.`);
  return join(directory, version, name);
}

export function updatesDisabled(manifestTree: string): boolean {
  const lines = manifestTree.split("\n");
  const name = lines.findIndex((line) => line.includes('"expo.modules.updates.ENABLED"'));
  return name !== -1 && /android:value\([^)]*\)="?false"?\s*$/u.test(lines[name + 1] ?? "");
}

function readAbis(value: string | undefined): string[] {
  const abis = (value ?? "arm64-v8a,x86_64").split(",").map((abi) => abi.trim());
  const unknown = abis.filter((abi) => !ANDROID_ABIS.includes(abi));
  if (unknown.length > 0)
    throw new Error(`Unknown Android ABI: ${unknown.join(", ")}. Use ${ANDROID_ABIS.join(", ")}.`);
  return abis;
}

function buildAndroid(server: BuiltInServer, abis: string[], outDirectory: string): void {
  const sdk = androidSdk();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ANDROID_HOME: sdk,
    JAVA_HOME: javaHome(),
    NODE_ENV: "production",
    EXPO_PUBLIC_APP_ENV: "preview",
    EXPO_PUBLIC_OPENBOT_API_URL: server.accountUrl,
    ROBOTS_ANDROID_APPLICATION_ID: BUILT_IN_SERVER_APP.androidApplicationId,
  };
  const expo = join(repositoryRoot, "node_modules/expo/bin/cli");
  run("node", [expo, "prebuild", "--platform", "android", "--clean", "--no-install"], { cwd: mobileRoot, env });
  run("./gradlew", ["app:assembleRelease", `-PreactNativeArchitectures=${abis.join(",")}`, "--console=plain"], {
    cwd: join(mobileRoot, "android"),
    env,
  });
  const built = join(mobileRoot, "android/app/build/outputs/apk/release/app-release.apk");
  const badging = output(newestBuildTool(sdk, "aapt2"), ["dump", "badging", built]);
  const label = /^application-label:'([^']*)'/mu.exec(badging)?.[1];
  const versionName = /versionName='([^']*)'/u.exec(badging)?.[1];
  if (label !== "RoBots") throw new Error(`The APK is named ${label ?? "nothing"}, not RoBots.`);
  const applicationId = /^package: name='([^']*)'/mu.exec(badging)?.[1];
  if (applicationId !== BUILT_IN_SERVER_APP.androidApplicationId) {
    throw new Error(`The APK is ${applicationId ?? "nothing"}, not ${BUILT_IN_SERVER_APP.androidApplicationId}.`);
  }
  const bundle = output("unzip", ["-p", built, "assets/index.android.bundle"]);
  if (!bundle.includes(server.accountUrl)) throw new Error(`The embedded bundle does not name ${server.accountUrl}.`);
  const manifest = output(newestBuildTool(sdk, "aapt2"), ["dump", "xmltree", "--file", "AndroidManifest.xml", built]);
  if (!updatesDisabled(manifest)) throw new Error("The APK would take over-the-air updates from openbot.run.");
  mkdirSync(outDirectory, { recursive: true });
  const host = new URL(server.accountUrl).hostname.split(".")[0];
  const target = join(outDirectory, `RoBots-${applicationId}-${versionName}-${host}-${abis.join("+")}.apk`);
  copyFileSync(built, target);
  logger.info(`APK: ${target} (${megabytes(target)}, sha256 ${sha256(target)})`);
  logger.info(`Account service: ${server.accountUrl}. Install with \`adb install -r ${target}\`.`);
}

function buildMac(server: BuiltInServer): void {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("Build the Mac app on an Apple Silicon Mac.");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ROBOTS_BUILT_IN_ACCOUNT_URL: server.accountUrl,
    ROBOTS_BUILT_IN_SIGNAL_URL: server.signalUrl,
  };
  for (const step of [
    "voice:prepare-runtime",
    "prepare:remote-desktop-runtime",
    "verify:remote-desktop-runtime",
    "prepare:cua-driver",
    "build",
  ]) {
    run("bun", ["run", step], { env });
  }
  const builder = join(repositoryRoot, "node_modules/.bin/electron-builder");
  run(
    builder,
    [
      "--dir",
      "--mac",
      "--arm64",
      "--publish",
      "never",
      `--config.productName=${BUILT_IN_SERVER_APP.productName}`,
      `--config.appId=${BUILT_IN_SERVER_APP.appId}`,
      "--config.mac.identity=null",
      "--config.mac.notarize=false",
      "--config.publish=null",
    ],
    { env },
  );
  const app = join(repositoryRoot, `dist/mac-arm64/${BUILT_IN_SERVER_APP.productName}.app`);
  const resources = join(app, "Contents/Resources");
  if (existsSync(join(resources, "app-update.yml"))) {
    throw new Error("The app has app-update.yml, so it would update itself from OpenBot releases.");
  }
  const start = extractFile(join(resources, "app.asar"), "out/main/start.js").toString("utf8");
  if (!start.includes(server.accountUrl)) throw new Error(`The app does not name ${server.accountUrl}.`);
  run("codesign", ["--verify", "--deep", "--strict", app]);
  rmSync(join(repositoryRoot, "dist/builder-debug.yml"), { force: true });
  logger.info(`App: ${app}`);
  logger.info(`Account service: ${server.accountUrl}, Signal: ${server.signalUrl}.`);
}

function main(): void {
  const parsed = readScriptArguments({
    usage: USAGE,
    maxPositionals: 1,
    options: {
      server: { type: "string" },
      "account-url": { type: "string" },
      "signal-url": { type: "string" },
      abi: { type: "string" },
      out: { type: "string" },
    },
  });
  if (!parsed) return;
  const target = parsed.positionals[0];
  if (target !== "android" && target !== "mac") throw new Error(`Build android or mac, not ${target ?? "nothing"}.`);
  const server = serverForBuild({
    server: parsed.values.server,
    accountUrl: parsed.values["account-url"],
    signalUrl: parsed.values["signal-url"],
  });
  if (target === "android") {
    buildAndroid(
      server,
      readAbis(parsed.values.abi),
      resolve(parsed.values.out ?? join(homedir(), "DEV/robots-builds")),
    );
  } else {
    buildMac(server);
  }
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
