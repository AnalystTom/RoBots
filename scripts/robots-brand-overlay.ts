import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ROBOTS_COLORS, type RobotsIconOptions, robotsIconSvg } from "@openbot/brand/robots-mark";

export const ROOT = resolve(import.meta.dirname, "..");
export const UPSTREAM_NAME = "OpenBot";
export const BRAND_NAME = "RoBots";
export const UPSTREAM_REPOSITORY = /nightly-labs\/openbot(?!\w)/;
const UPSTREAM_IMAGE = /ghcr\.io\/nightly-labs\/openbot(?![\w-])/g;
export const ROBOTS_REPOSITORY = "AnalystTom/RoBots";
export const ROBOTS_IMAGE = "ghcr.io/analysttom/robots";

export function robotsRepositoryUrls(text: string): string {
  return text
    .replace(UPSTREAM_IMAGE, ROBOTS_IMAGE)
    .replace(new RegExp(UPSTREAM_REPOSITORY.source, "g"), ROBOTS_REPOSITORY);
}
const KEPT_PHRASES = [" Dev"] as const;
const HEBREW_LETTER = /[֐-׿]/;
const WORD_OR_PATH = /[A-Za-z0-9_@/.\\]/;
const ESCAPED_PUNCTUATION = /[.,;:!?)'"]/;
const WORD_OR_JOINER = /[A-Za-z0-9_/@-]/;

export interface ExplicitEdit {
  file: string;
  from: string;
  to: string;
}

export function renamed(file: string, line: string): ExplicitEdit {
  return { file, from: line, to: line.replaceAll(UPSTREAM_NAME, BRAND_NAME) };
}

export function replaced(file: string, from: string, to: string): ExplicitEdit {
  return { file, from, to };
}

export type TextStyle = "prose" | "code";

export function rebrandProse(text: string, style: TextStyle = "prose", english = true): string {
  let result = "";
  let cursor = 0;
  for (let index = text.indexOf(UPSTREAM_NAME); index !== -1; index = text.indexOf(UPSTREAM_NAME, index + 1)) {
    if (!isProseMention(text, index, style)) continue;
    const lead = text.slice(cursor, index);
    result += (english ? withArticleFor(lead) : lead) + BRAND_NAME;
    cursor = index + UPSTREAM_NAME.length;
  }
  return result + text.slice(cursor);
}

const ARTICLE_BEFORE_VOWEL = /(^|[^\p{L}\p{N}_])([Aa])n $/u;

const NON_ENGLISH_TEXT = /^packages\/i18n\/src\/messages\/(?!en\/)|\/whats-new\/(?!en\.json$)/;

export function isEnglishText(path: string): boolean {
  return !NON_ENGLISH_TEXT.test(path);
}

function withArticleFor(lead: string): string {
  return lead.replace(ARTICLE_BEFORE_VOWEL, "$1$2 ");
}

function isProseMention(text: string, index: number, style: TextStyle): boolean {
  const before = text[index - 1] ?? "";
  const end = index + UPSTREAM_NAME.length;
  const after = text[end] ?? "";
  if (before === "-" && !HEBREW_LETTER.test(text[index - 2] ?? "")) return false;
  if (before !== "-" && WORD_OR_PATH.test(before) && !isEscapedBreak(text, index - 2)) return false;
  if (WORD_OR_JOINER.test(after) && !(style === "prose" && isCompoundWord(text, end))) return false;
  if (after === "\\" && !ESCAPED_PUNCTUATION.test(text[end + 1] ?? "") && !isEscapedBreak(text, end)) return false;
  if (after === "." && /[A-Za-z0-9]/.test(text[end + 1] ?? "")) return false;
  if (style === "code" && (isBareLiteral(before, after) || isCommentLine(text, index))) return false;
  return !KEPT_PHRASES.some((phrase) => text.startsWith(phrase, end));
}

function isEscapedBreak(text: string, slash: number): boolean {
  return text[slash] === "\\" && text[slash - 1] !== "\\" && (text[slash + 1] === "n" || text[slash + 1] === "t");
}

function isCompoundWord(text: string, end: number): boolean {
  return text[end] === "-" && /[\p{L}\s]/u.test(text[end + 1] ?? "");
}

const QUOTES = new Set(["'", '"', "`"]);

function isBareLiteral(before: string, after: string): boolean {
  return QUOTES.has(before) && before === after;
}

const COMMENT_START = /^\s*(\/\*|\*|\{\/\*)|(^|\s)\/\/\s/;

function isCommentLine(text: string, index: number): boolean {
  return COMMENT_START.test(text.slice(text.lastIndexOf("\n", index) + 1, index));
}

export interface PlannedFile {
  path: string;
  content: Buffer;
}

export interface TextScope {
  root: string;
  files: RegExp;
  style: TextStyle;
  skip?: readonly string[];
}

export const CODE_FILE = /\.(ts|tsx|mts|mjs|js|html|swift|kt)$/;

export function renderSvg(svg: string, size: number): Buffer {
  const result = spawnSync("rsvg-convert", ["--width", String(size), "--height", String(size), "--format", "png"], {
    input: svg,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error)
    throw new Error("rsvg-convert is missing. Install librsvg (pacman -S librsvg or brew install librsvg).");
  if (result.status !== 0) throw new Error(`rsvg-convert failed: ${result.stderr.toString()}`);
  return result.stdout;
}

export function icoFile(pngs: readonly { size: number; png: Buffer }[]): Buffer {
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

export function icnsFile(svg: string): Buffer {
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

export const DESKTOP_ICON = {
  canvas: 1024,
  panelInset: 32,
  panelRadius: 216,
  panel: ROBOTS_COLORS.panel,
  markScale: 0.72,
};
export const MACOS_ICON = {
  canvas: 1024,
  panelInset: 100,
  panelRadius: 185,
  panel: ROBOTS_COLORS.panel,
  markScale: 0.78,
};
export const FULL_BLEED_ICON = {
  canvas: 1024,
  panelInset: 0,
  panelRadius: 0,
  panel: ROBOTS_COLORS.panel,
  markScale: 0.62,
};
export const MARK_ONLY = { canvas: 1024, panelInset: 0, panelRadius: 0, panel: null, markScale: 0.9 };
export const ADAPTIVE_FOREGROUND = { ...MARK_ONLY, markScale: 0.5 };

export type IconShape = Omit<RobotsIconOptions, "antennaBall" | "eye">;

export function iconSvg(shape: IconShape, colors: { antennaBall?: string; eye?: string } = {}): string {
  return robotsIconSvg({
    ...shape,
    antennaBall: colors.antennaBall ?? ROBOTS_COLORS.antennaBall,
    eye: colors.eye ?? ROBOTS_COLORS.eye,
  });
}

export function png(path: string, svg: string, size: number): PlannedFile {
  return { path, content: renderSvg(svg, size) };
}
