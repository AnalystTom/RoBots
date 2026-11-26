import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import {
  ROBOTS_COLORS,
  ROBOTS_VARIANT_ANTENNA,
  type RobotsIconOptions,
  robotsIconSvg,
  robotsMonoMarkSvg,
} from "@openbot/brand/robots-mark";
import { APP_LOGO_COLOR_HEX, DEFAULT_APP_LOGO_COLOR } from "@openbot/contracts/app-logo-color";
import { createOpenBotLogger } from "@openbot/logging";

const ROOT = resolve(import.meta.dirname, "..");
const UPSTREAM_NAME = "OpenBot";
const BRAND_NAME = "RoBots";
const CATALOG_DIRECTORY = "packages/i18n/src/messages";
const KEPT_PHRASES = [" Host", " Dev"] as const;
const HEBREW_LETTER = /[֐-׿]/;
const WORD_OR_PATH = /[A-Za-z0-9_@/.]/;
const WORD_OR_JOINER = /[A-Za-z0-9_/@-]/;
const logger = createOpenBotLogger("robots-brand");

interface ExplicitEdit {
  file: string;
  from: string;
  to: string;
}

function renamed(file: string, line: string): ExplicitEdit {
  return { file, from: line, to: line.replace(UPSTREAM_NAME, BRAND_NAME) };
}

const EXPLICIT_EDITS: readonly ExplicitEdit[] = [
  renamed("package.json", `"productName": "OpenBot",`),
  renamed("electron-builder.yml", "productName: OpenBot"),
  renamed("electron-builder.yml", "  - name: OpenBot invitations"),
  renamed("apps/mobile/app.json", `"name": "OpenBot",`),
  renamed("src/main/index.ts", `app.setName("OpenBot");`),
  renamed("src/main/index.ts", `new Notification({ title: "OpenBot", body: translate("notification.welcome") })`),
  renamed(
    "src/main/ipc/notification-handlers.ts",
    `new Notification({ title: "OpenBot", body: translate("notification.test") })`,
  ),
  renamed("src/main/browser-picture-in-picture.ts", `title: "OpenBot Browser",`),
  renamed("src/main/linux-desktop-entry.ts", `"Name=OpenBot",`),
  renamed("src/main/host-service.ts", `this.configure({ serverName: "OpenBot" }, true)`),
  renamed("src/main/mobile-connect-host.ts", `host.configure({ serverName: "OpenBot" })`),
  renamed("src/renderer/src/features/onboarding/SetupReadError.tsx", `const PRODUCT_NAME = "OpenBot";`),
  renamed("src/renderer/src/features/server-setup/ServerSetupScreen.tsx", `const PRODUCT_NAME = "OpenBot";`),
  renamed("src/renderer/src/features/web-client/WebExtensionConnect.tsx", `const PRODUCT_NAME = "OpenBot";`),
  renamed("src/renderer/src/features/web-client/WebPhoneAppScreen.tsx", `const PRODUCT_NAME = "OpenBot";`),
  renamed(
    "src/renderer/src/features/computer-use/ComputerUsePermissionHelp.tsx",
    `const OPENBOT_APP_NAME = "OpenBot";`,
  ),
  renamed("apps/browser-extension/src/SignInScreen.tsx", `const PRODUCT_NAME = "OpenBot";`),
  renamed("apps/browser-extension/src/client-browser-messages.ts", `export const OPENBOT_GROUP_TITLE = "OpenBot";`),
  renamed("apps/browser-extension/vite.config.ts", `name: development ? "OpenBot (Dev)" : "OpenBot",`),
  renamed("apps/browser-extension/vite.config.ts", `action: { default_title: "OpenBot",`),
  ...[
    "src/renderer/index.html",
    "src/renderer/helper.html",
    "src/renderer/server-setup.html",
    "src/renderer/browser-pip.html",
    "src/renderer/browser-window.html",
    "apps/browser-extension/microphone.html",
    "apps/browser-extension/offscreen.html",
    "apps/browser-extension/sidepanel.html",
  ].map((file) => renamed(file, "<title>OpenBot")),
  renamed("src/main/loopback-callback-server.ts", "<title>OpenBot</title>"),
];

export function rebrandProse(text: string): string {
  let result = "";
  let cursor = 0;
  for (let index = text.indexOf(UPSTREAM_NAME); index !== -1; index = text.indexOf(UPSTREAM_NAME, index + 1)) {
    if (!isProseMention(text, index)) continue;
    result += text.slice(cursor, index) + BRAND_NAME;
    cursor = index + UPSTREAM_NAME.length;
  }
  return result + text.slice(cursor);
}

function isProseMention(text: string, index: number): boolean {
  const before = text[index - 1] ?? "";
  const end = index + UPSTREAM_NAME.length;
  const after = text[end] ?? "";
  if (before === "-" && !HEBREW_LETTER.test(text[index - 2] ?? "")) return false;
  if (before !== "-" && WORD_OR_PATH.test(before)) return false;
  if (WORD_OR_JOINER.test(after)) return false;
  if (after === "." && /[A-Za-z0-9]/.test(text[end + 1] ?? "")) return false;
  return !KEPT_PHRASES.some((phrase) => text.startsWith(phrase, end));
}

interface PlannedFile {
  path: string;
  content: Buffer;
}

async function catalogFiles(): Promise<string[]> {
  const entries = await readdir(join(ROOT, CATALOG_DIRECTORY), { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)))
    .sort();
}

async function planText(problems: string[]): Promise<PlannedFile[]> {
  const contents = new Map<string, string>();
  const read = async (path: string) => contents.get(path) ?? (await readFile(join(ROOT, path), "utf8"));
  for (const path of await catalogFiles()) contents.set(path, rebrandProse(await read(path)));
  for (const edit of EXPLICIT_EDITS) {
    const text = await read(edit.file);
    if (text.includes(edit.from)) contents.set(edit.file, text.replace(edit.from, edit.to));
    else if (!text.includes(edit.to))
      problems.push(`${edit.file}: neither the upstream nor the RoBots text is there: ${edit.from}`);
    else contents.set(edit.file, text);
  }
  return [...contents].map(([path, text]) => ({ path, content: Buffer.from(text) }));
}

function renderSvg(svg: string, size: number): Buffer {
  const result = spawnSync("rsvg-convert", ["--width", String(size), "--height", String(size), "--format", "png"], {
    input: svg,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error)
    throw new Error("rsvg-convert is missing. Install librsvg (pacman -S librsvg or brew install librsvg).");
  if (result.status !== 0) throw new Error(`rsvg-convert failed: ${result.stderr.toString()}`);
  return result.stdout;
}

function icoFile(pngs: readonly { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + pngs.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pngs.map(({ png }) => png)]);
}

const ICNS_TYPES = [
  ["icp4", 16],
  ["icp5", 32],
  ["icp6", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
] as const;

function icnsFile(svg: string): Buffer {
  const chunks = ICNS_TYPES.map(([type, size]) => {
    const png = renderSvg(svg, size);
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const head = Buffer.alloc(8);
  head.write("icns", 0, "latin1");
  head.writeUInt32BE(8 + chunks.reduce((total, chunk) => total + chunk.length, 0), 4);
  return Buffer.concat([head, ...chunks]);
}

const DESKTOP_ICON = { canvas: 1024, panelInset: 32, panelRadius: 216, panel: ROBOTS_COLORS.panel, markScale: 0.72 };
const MACOS_ICON = { canvas: 1024, panelInset: 100, panelRadius: 185, panel: ROBOTS_COLORS.panel, markScale: 0.78 };
const FULL_BLEED_ICON = { canvas: 1024, panelInset: 0, panelRadius: 0, panel: ROBOTS_COLORS.panel, markScale: 0.62 };
const MARK_ONLY = { canvas: 1024, panelInset: 0, panelRadius: 0, panel: null, markScale: 0.9 };
const ADAPTIVE_FOREGROUND = { ...MARK_ONLY, markScale: 0.5 };

type IconShape = Omit<RobotsIconOptions, "antennaBall" | "eye">;

function iconSvg(shape: IconShape, colors: { antennaBall?: string; eye?: string } = {}): string {
  return robotsIconSvg({
    ...shape,
    antennaBall: colors.antennaBall ?? ROBOTS_COLORS.antennaBall,
    eye: colors.eye ?? ROBOTS_COLORS.eye,
  });
}

function png(path: string, svg: string, size: number): PlannedFile {
  return { path, content: renderSvg(svg, size) };
}

function iconComposerJson(): Buffer {
  const panel = ROBOTS_COLORS.panel;
  const channel = (start: number) => (Number.parseInt(panel.slice(start, start + 2), 16) / 255).toFixed(5);
  const icon = {
    fill: { solid: `extended-srgb:${channel(1)},${channel(3)},${channel(5)},1.00000` },
    groups: [
      {
        layers: [{ glass: false, "image-name": "robot-mark.png", name: "robot-mark" }],
        position: { scale: 1, "translation-in-points": [0, 0] },
        shadow: { kind: "neutral", opacity: 0.5 },
        translucency: { enabled: true, value: 0.5 },
      },
    ],
    "supported-platforms": { circles: ["watchOS"], squares: "shared" },
  };
  return Buffer.from(`${JSON.stringify(icon, null, 2)}\n`);
}

function planIcons(): PlannedFile[] {
  const files: PlannedFile[] = [];
  for (const [variant, antennaBall] of Object.entries(ROBOTS_VARIANT_ANTENNA)) {
    const desktop = iconSvg(DESKTOP_ICON, { antennaBall });
    files.push(png(`build/icon-${variant}.png`, desktop, 1600));
    files.push(png(`build/icon-${variant}-macos-safe-area.png`, iconSvg(MACOS_ICON, { antennaBall }), 1600));
    files.push({
      path: `build/icon-${variant}.ico`,
      content: icoFile([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: renderSvg(desktop, size) }))),
    });
  }
  const production = iconSvg(DESKTOP_ICON);
  files.push({ path: "build/icon.svg", content: Buffer.from(`${production}\n`) });
  files.push({
    path: "build/icon.ico",
    content: icoFile([16, 32, 48, 256].map((size) => ({ size, png: renderSvg(production, size) }))),
  });
  files.push({ path: "build/icon-production.icns", content: icnsFile(iconSvg(MACOS_ICON)) });
  for (const [color, eye] of Object.entries(APP_LOGO_COLOR_HEX)) {
    if (color === DEFAULT_APP_LOGO_COLOR) continue;
    files.push(png(`build/logo-colors/icon-${color}.png`, iconSvg(DESKTOP_ICON, { eye }), 1600));
    files.push(png(`build/logo-colors/icon-${color}-macos-safe-area.png`, iconSvg(MACOS_ICON, { eye }), 1600));
  }
  const trayMark = robotsMonoMarkSvg("#000000");
  files.push({ path: "build/macos/tray/tray-template.svg", content: Buffer.from(`${trayMark}\n`) });
  files.push(png("build/macos/tray/trayTemplate.png", trayMark, 18));
  files.push(png("build/macos/tray/trayTemplate@2x.png", trayMark, 36));
  for (const directory of ["build/icon-production.icon", "apps/mobile/assets/icons/app-icon.icon"]) {
    files.push({ path: `${directory}/icon.json`, content: iconComposerJson() });
    files.push(png(`${directory}/Assets/robot-mark.png`, iconSvg(MARK_ONLY), 1024));
  }
  files.push(png("apps/mobile/assets/icons/app-icon.png", iconSvg(FULL_BLEED_ICON), 1024));
  files.push(
    png(
      "apps/mobile/assets/icons/android-adaptive-background.png",
      iconSvg({ ...FULL_BLEED_ICON, markScale: 0 }),
      1024,
    ),
  );
  files.push(png("apps/mobile/assets/icons/android-adaptive-eyes.png", iconSvg(ADAPTIVE_FOREGROUND), 1024));
  files.push(png("apps/mobile/assets/icons/notification-icon.png", robotsMonoMarkSvg("#ffffff"), 96));
  files.push(png("apps/mobile/assets/splash/eyes.png", iconSvg(MARK_ONLY), 960));
  for (const size of [16, 32, 48, 128]) {
    files.push(
      png(
        `apps/browser-extension/public/icons/icon-${size}.png`,
        iconSvg({ ...DESKTOP_ICON, panelInset: 0, panelRadius: 220 }),
        size,
      ),
    );
  }
  return files;
}

const RETIRED_FILES = [
  "build/icon-production.icon/Assets/eyes.png",
  "apps/mobile/assets/icons/app-icon.icon/Assets/eyes.png",
];

const FORMATTED_FILE = /\.(ts|tsx|json|css)$/;

function formatted(file: PlannedFile): PlannedFile {
  if (!FORMATTED_FILE.test(file.path)) return file;
  const result = spawnSync(join(ROOT, "node_modules/.bin/biome"), ["format", `--stdin-file-path=${file.path}`], {
    cwd: ROOT,
    input: file.content,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`biome could not format ${file.path}: ${result.stderr.toString()}`);
  return { path: file.path, content: result.stdout };
}

function formatInPlace(paths: readonly string[]): void {
  if (paths.length === 0) return;
  const result = spawnSync(join(ROOT, "node_modules/.bin/biome"), ["format", "--write", ...paths], { cwd: ROOT });
  if (result.status !== 0) throw new Error(`biome could not format the rebranded files: ${result.stderr.toString()}`);
}

async function differs(file: PlannedFile): Promise<boolean> {
  const current = await readFile(join(ROOT, file.path)).catch(() => null);
  return current === null || !current.equals(file.content);
}

async function exists(path: string): Promise<boolean> {
  return readFile(join(ROOT, path)).then(
    () => true,
    () => false,
  );
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "apply";
  if (mode !== "apply" && mode !== "check") throw new Error("Usage: bun scripts/robots-brand.ts [apply|check]");
  const problems: string[] = [];
  const text = await planText(problems);
  const icons = mode === "apply" ? planIcons() : [];
  if (problems.length > 0) {
    for (const problem of problems) logger.error(problem);
    process.exit(1);
  }
  const changed: string[] = [];
  for (const file of [...text, ...icons]) {
    if (!(await differs(file))) continue;
    if (file.path.endsWith(".json") && !(await differs(formatted(file)))) continue;
    changed.push(file.path);
    if (mode === "apply") {
      await mkdir(dirname(join(ROOT, file.path)), { recursive: true });
      await writeFile(join(ROOT, file.path), file.content);
    }
  }
  if (mode === "apply") formatInPlace(changed.filter((path) => FORMATTED_FILE.test(path)));
  for (const path of RETIRED_FILES) {
    if (!(await exists(path))) continue;
    changed.push(path);
    if (mode === "apply") await rm(join(ROOT, path));
  }
  if (mode === "check") {
    if (changed.length === 0) {
      logger.info(`The ${BRAND_NAME} brand is applied.`);
      return;
    }
    logger.error(
      `These files still show ${UPSTREAM_NAME}. Run bun run robots:brand:\n${changed.map((path) => `  ${path}`).join("\n")}`,
    );
    process.exit(1);
  }
  logger.info(changed.length === 0 ? "Nothing to change." : `Rebranded ${changed.length} files to ${BRAND_NAME}.`);
}

if (import.meta.main) await main();
