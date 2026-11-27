import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BRAND_ALLOWLIST, BRAND_EXCLUSIONS, type BrandAllowance, USER_VISIBLE_ROOTS } from "./robots-brand-allowlist";
import { ROOT, UPSTREAM_REPOSITORY } from "./robots-brand-overlay";

const UPSTREAM_MENTION = /\bOpenBot\b|\bOPENBOT\b|\bOpenbot\b/;
const BINARY_FILE = /\.(png|jpe?g|gif|ico|icns|webp|mp4|mov|woff2?|ttf|otf|pdf|lock|wasm|zip|gz|bin|node|a|so|dylib)$/;
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|;|<!--|\{\/\*)/;
const HASH_COMMENT_LINE = /^\s*#/;
const HASH_COMMENT_FILE = /(\.(sh|yml|yaml|apparmor)$)|\/(postinstall|preinstall)$/;
const REPORT_PATH = ".openbot-build/robots-brand/report.json";

interface UpdateChannelPattern {
  id: string;
  files: RegExp;
  text: RegExp;
}

const UPDATE_CHANNEL_PATTERNS: readonly UpdateChannelPattern[] = [
  { id: "upstream-repository", files: /./, text: UPSTREAM_REPOSITORY },
  {
    id: "upstream-app-channel",
    files: /./,
    text: /id6807024266|details\?id=run\.openbot\.mobile|openbot\.run\/(download|changelog)\b/,
  },
  { id: "upstream-mobile-ota", files: /^apps\/mobile\/app\.json$/, text: /updates\.openbot\.run/ },
  { id: "builder-publish-feed", files: /^electron-builder\.yml$/, text: /^\s*owner:\s*nightly-labs\b/ },
];

export interface BrandLeftover {
  file: string;
  line: number;
  text: string;
}

export interface BrandGuardReport {
  filesScanned: number;
  mentions: number;
  allowed: number;
  leftovers: BrandLeftover[];
  updateChannels: BrandLeftover[];
  staleAllowances: string[];
  allowedByReason: Record<string, number>;
}

function listTracked(): string[] {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error(`git could not list files: ${listed.stderr.toString()}`);
  return listed.stdout
    .toString()
    .split("\0")
    .filter((path) => path.length > 0 && !BINARY_FILE.test(path));
}

function trackedFiles(): string[] {
  return listTracked().filter(
    (path) =>
      USER_VISIBLE_ROOTS.some((root) => path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`)) &&
      !BRAND_EXCLUSIONS.some((excluded) => excluded.files.test(path)),
  );
}

function isCommentLine(file: string, text: string): boolean {
  return COMMENT_LINE.test(text) || (HASH_COMMENT_FILE.test(file) && HASH_COMMENT_LINE.test(text));
}

interface LineJudgment {
  leftover: boolean;
  matched: BrandAllowance[];
}

function judgeLine(file: string, text: string): LineJudgment {
  const wholeLine = BRAND_ALLOWLIST.find((allowance) => !allowance.text && allowance.files.test(file));
  if (wholeLine) return { leftover: false, matched: [wholeLine] };
  let residue = text;
  const matched: BrandAllowance[] = [];
  for (const allowance of BRAND_ALLOWLIST) {
    if (!allowance.text || !allowance.files.test(file)) continue;
    const span = new RegExp(allowance.text.source, `${allowance.text.flags}g`);
    const stripped = residue.replace(span, " ");
    if (stripped === residue) continue;
    matched.push(allowance);
    residue = stripped;
  }
  return { leftover: UPSTREAM_MENTION.test(residue), matched };
}

function channelMatches(file: string, content: string): BrandLeftover[] {
  const patterns = UPDATE_CHANNEL_PATTERNS.filter((pattern) => pattern.files.test(file));
  if (patterns.length === 0 || BRAND_EXCLUSIONS.some((excluded) => excluded.files.test(file))) return [];
  return content
    .split("\n")
    .map((text, index) => ({ file, line: index + 1, text: text.trim().slice(0, 160) }))
    .filter(({ text }) => patterns.some((pattern) => pattern.text.test(text)));
}

export async function scanVisibleBrand(probes: Readonly<Record<string, string>> = {}): Promise<BrandGuardReport> {
  const files = trackedFiles();
  const leftovers: BrandLeftover[] = [];
  const updateChannels: BrandLeftover[] = [];
  const used = new Set<BrandAllowance>();
  const allowedByReason: Record<string, number> = {};
  let mentions = 0;
  let allowed = 0;
  const scan = (file: string, content: string) => {
    updateChannels.push(...channelMatches(file, content));
    if (!UPSTREAM_MENTION.test(content)) return;
    content.split("\n").forEach((text, index) => {
      if (!UPSTREAM_MENTION.test(text) || isCommentLine(file, text)) return;
      mentions += 1;
      const judgment = judgeLine(file, text);
      for (const allowance of judgment.matched) used.add(allowance);
      const reason = judgment.matched[0];
      if (judgment.leftover || !reason) {
        leftovers.push({ file, line: index + 1, text: text.trim().slice(0, 160) });
        return;
      }
      allowed += 1;
      allowedByReason[reason.id] = (allowedByReason[reason.id] ?? 0) + 1;
    });
  };
  for (const file of files) {
    scan(file, await readFile(join(ROOT, file), "utf8").catch(() => ""));
  }
  for (const [file, content] of Object.entries(probes)) scan(file, content);
  const staleAllowances = BRAND_ALLOWLIST.filter((allowance) => !used.has(allowance)).map((allowance) => allowance.id);
  return {
    filesScanned: files.length,
    mentions,
    allowed,
    leftovers,
    updateChannels,
    staleAllowances,
    allowedByReason,
  };
}

export async function writeBrandReport(report: BrandGuardReport): Promise<void> {
  const path = join(ROOT, REPORT_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`);
}

export function brandProblems(report: BrandGuardReport): string[] {
  return [
    ...report.leftovers.map(({ file, line, text }) => `${file}:${line}: ${text}`),
    ...report.updateChannels.map(
      ({ file, line, text }) => `${file}:${line}: update channel of the upstream app: ${text}`,
    ),
    ...report.staleAllowances.map((id) => `The allowlist entry "${id}" matches nothing. Delete it.`),
  ];
}
