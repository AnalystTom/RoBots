import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseMobileConnectUrl } from "@openbot/contracts/mobile-connect";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { type DevInstanceRecord, readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import { type DevStackRecord, isSameWorktree, readDevStackRecords } from "./dev-automation/stack-registry";

const projectRoot = resolve(import.meta.dirname, "..");
const MOBILE_PACKAGE = "run.openbot.mobile";
const PAIRING_CONFIRM_MS = 60_000;
const POLL_INTERVAL_MS = 1_000;

const writeLine = (line: string) => process.stderr.write(`${line}\n`);
const logger = createOpenBotLogger("dev-phone", writeLine, "info");
const cdpLogger = createOpenBotLogger("dev-phone", writeLine, "warn");
const runCommand = promisify(execFile);

export interface DevPhoneOptions {
  stackRoot: string;
  serial: string | null;
}

export function parseDevPhoneArgs(args: readonly string[]): DevPhoneOptions {
  const value = (name: string) =>
    args.find((argument) => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length) || null;
  return { stackRoot: resolve(value("stack-root") ?? projectRoot), serial: value("serial") };
}

export interface PhoneStackPorts {
  api: number;
  signal: number;
}

export function readPhoneStackPorts(record: Pick<DevStackRecord, "ports">): PhoneStackPorts | null {
  const port = (name: string) => record.ports.find((entry) => entry.name === name)?.port;
  const api = port("api");
  const signal = port("signal");
  return api && signal ? { api, signal } : null;
}

export function readAdbDeviceSerials(output: string): string[] {
  return output
    .split("\n")
    .slice(1)
    .flatMap((line) => {
      const [serial, state] = line.trim().split(/\s+/u);
      return serial && state === "device" ? [serial] : [];
    });
}

export function hasNewAndroidDevice(devices: unknown, since: number): boolean {
  return (
    Array.isArray(devices) &&
    devices.some(
      (device) =>
        isDynamicRecord(device) &&
        device.platform === "android" &&
        isNumber(device.connectedAt) &&
        device.connectedAt >= since,
    )
  );
}

function adbPath(): string {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(process.env.HOME ?? "", "Android/Sdk");
  const sdkAdb = join(sdk, "platform-tools/adb");
  return existsSync(sdkAdb) ? sdkAdb : "adb";
}

async function adb(serial: string | null, args: string[]): Promise<string> {
  const { stdout } = await runCommand(adbPath(), [...(serial ? ["-s", serial] : []), ...args]);
  return stdout;
}

async function selectPhone(requested: string | null): Promise<string> {
  const serials = readAdbDeviceSerials(await adb(null, ["devices"]));
  if (requested) {
    if (serials.includes(requested)) return requested;
    throw new Error(`adb does not list ${requested}. Connected: ${serials.join(", ") || "none"}.`);
  }
  const [serial, ...extra] = serials;
  if (!serial) {
    throw new Error(
      "adb lists no phone. Turn on Wireless debugging on the phone, then run `adb pair <ip:port>` and " +
        "`adb connect <ip:port>` with the address that the phone shows.",
    );
  }
  if (extra.length > 0) throw new Error(`adb lists several phones. Pass --serial=<serial>: ${serials.join(", ")}`);
  return serial;
}

function findStack(stackRoot: string): { ports: PhoneStackPorts; desktop: DevInstanceRecord } {
  const stack = readDevStackRecords()
    .filter((record) => isSameWorktree(record, stackRoot) && record.services.includes("remote"))
    .at(-1);
  const ports = stack ? readPhoneStackPorts(stack) : null;
  if (!ports) {
    throw new Error(
      `No dev stack with the account API and signal runs in ${stackRoot}. Start one with \`bun run dev:share\`.`,
    );
  }
  const selection = selectDevInstance(readDevInstanceRecords(), { projectRoot: stackRoot, service: "app" });
  if (selection.kind !== "selected" || selection.match !== "worktree") {
    throw new Error(`The dev stack in ${stackRoot} has no single desktop app to pair with.`);
  }
  return { ports, desktop: selection.record };
}

async function evaluateInDesktop<T>(desktop: DevInstanceRecord, expression: string, parse: (value: unknown) => T) {
  const session = await connectToDevApp(desktop.remoteDebuggingPort, cdpLogger, {
    expectedRendererPort: desktop.rendererPort,
    ownerPid: desktop.pid,
  });
  try {
    return parse(await session.page.evaluate(expression));
  } finally {
    await session.close();
  }
}

function readPairingLink(ticket: unknown): string {
  const link = isDynamicRecord(ticket) && isString(ticket.qrData) ? ticket.qrData : null;
  if (!link || !parseMobileConnectUrl(link)) throw new Error("The desktop returned an invalid Mobile Connect link.");
  return link;
}

async function waitForPairing(desktop: DevInstanceRecord, since: number): Promise<void> {
  const deadline = Date.now() + PAIRING_CONFIRM_MS;
  while (Date.now() < deadline) {
    const paired = await evaluateInDesktop(desktop, "window.openbot.auth.listMobileConnectedDevices()", (devices) =>
      hasNewAndroidDevice(devices, since),
    );
    if (paired) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, POLL_INTERVAL_MS));
  }
  throw new Error("The phone did not confirm the pairing within a minute. Tap Connect in RoBots, then run again.");
}

async function main(): Promise<void> {
  const options = parseDevPhoneArgs(process.argv.slice(2));
  const { ports, desktop } = findStack(options.stackRoot);
  const serial = await selectPhone(options.serial);
  for (const port of [ports.api, ports.signal]) await adb(serial, ["reverse", `tcp:${port}`, `tcp:${port}`]);
  logger.info(
    `The phone ${serial} reaches the account API :${ports.api} and signal :${ports.signal} on this computer.`,
  );
  const link = await evaluateInDesktop(desktop, "window.openbot.auth.createMobileConnect()", readPairingLink);
  const sentAt = Date.now() - 1_000;
  await adb(serial, ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", `'${link}'`, MOBILE_PACKAGE]);
  logger.info("Opened the pairing link in RoBots. Tap Connect on the phone.");
  await waitForPairing(desktop, sentAt);
  logger.info(`Paired the phone ${serial} with the desktop in ${options.stackRoot}.`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
