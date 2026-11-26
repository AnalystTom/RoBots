import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseMobileConnectUrl } from "@openbot/contracts/mobile-connect";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import QRCode from "qrcode";
import { type ConnectOptions, connectToDevApp } from "./dev-automation/cdp-client";
import { type DevInstanceRecord, readDevInstanceRecords, selectDevInstance } from "./dev-automation/instance-registry";
import { type DevStackRecord, isSameWorktree, readDevStackRecords } from "./dev-automation/stack-registry";
import { readRobotsServerConfig, robotsServerUrls } from "./robots-server/config";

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
  robotsServer: boolean;
}

export function parseDevPhoneArgs(args: readonly string[]): DevPhoneOptions {
  const value = (name: string) =>
    args.find((argument) => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length) || null;
  return {
    stackRoot: resolve(value("stack-root") ?? projectRoot),
    serial: value("serial"),
    robotsServer: args.includes("--robots-server"),
  };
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

interface PairingDesktop {
  port: number;
  connect: ConnectOptions;
}

function devInstanceDesktop(record: DevInstanceRecord): PairingDesktop {
  return {
    port: record.remoteDebuggingPort,
    connect: { expectedRendererPort: record.rendererPort, ownerPid: record.pid },
  };
}

function robotsServerDesktop(): { desktop: PairingDesktop; accountUrl: string } {
  const config = readRobotsServerConfig();
  return {
    desktop: { port: config.localPorts.hostDebug, connect: { pageSelector: "/index.html" } },
    accountUrl: robotsServerUrls(config).account,
  };
}

function findStack(stackRoot: string): { ports: PhoneStackPorts; desktop: PairingDesktop } {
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
  return { ports, desktop: devInstanceDesktop(selection.record) };
}

async function evaluateInDesktop<T>(desktop: PairingDesktop, expression: string, parse: (value: unknown) => T) {
  const session = await connectToDevApp(desktop.port, cdpLogger, desktop.connect);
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

async function waitForPairing(desktop: PairingDesktop, since: number): Promise<void> {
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

async function openPairingLink(desktop: PairingDesktop, serial: string): Promise<void> {
  const link = await evaluateInDesktop(desktop, "window.openbot.auth.createMobileConnect()", readPairingLink);
  const sentAt = Date.now() - 1_000;
  await adb(serial, ["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", `'${link}'`, MOBILE_PACKAGE]);
  logger.info("Opened the pairing link in RoBots. Tap Connect on the phone.");
  await waitForPairing(desktop, sentAt);
}

async function pairWithRobotsServer(options: DevPhoneOptions): Promise<void> {
  const { desktop, accountUrl } = robotsServerDesktop();
  logger.info(
    `The phone reaches the always-on server over Tailscale at ${accountUrl}. Keep Tailscale on in the phone.`,
  );
  const serials = readAdbDeviceSerials(await adb(null, ["devices"]).catch(() => ""));
  const serial = options.serial ?? (serials.length === 1 ? serials[0] : null);
  if (serial) {
    await openPairingLink(desktop, serial);
    logger.info(`Paired the phone ${serial} with the always-on server.`);
    return;
  }
  const link = await evaluateInDesktop(desktop, "window.openbot.auth.createMobileConnect()", readPairingLink);
  process.stderr.write(await QRCode.toString(link, { type: "terminal", small: true }));
  logger.info("In RoBots on the phone, select Scan QR code and scan this code within two minutes.");
}

async function main(): Promise<void> {
  const options = parseDevPhoneArgs(process.argv.slice(2));
  if (options.robotsServer) {
    await pairWithRobotsServer(options);
    return;
  }
  const { ports, desktop } = findStack(options.stackRoot);
  const serial = await selectPhone(options.serial);
  for (const port of [ports.api, ports.signal]) await adb(serial, ["reverse", `tcp:${port}`, `tcp:${port}`]);
  logger.info(
    `The phone ${serial} reaches the account API :${ports.api} and signal :${ports.signal} on this computer.`,
  );
  await openPairingLink(desktop, serial);
  logger.info(`Paired the phone ${serial} with the desktop in ${options.stackRoot}.`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
