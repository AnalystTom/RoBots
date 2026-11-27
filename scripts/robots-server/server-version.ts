import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import { z } from "zod";
import { teamHeaders } from "./owner-connection";

export const LIVE_BRANCH = "robots/live";
const BUILT_COMMIT_FILE = "built-commit";
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/u;

const compatibilitySchema = z.object({ appVersion: z.string() });

export class ServerVersionSyncRefused extends Error {}

export type ServerVersionSync =
  | { status: "current"; commit: string }
  | { status: "updated"; commit: string; from: string; installedPackages: boolean };

function git(repoRoot: string, args: readonly string[]): { ok: boolean; output: string } {
  const result = spawnSync("git", args, { cwd: repoRoot, encoding: "utf8" });
  return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

function gitOutput(repoRoot: string, args: readonly string[]): string {
  const result = git(repoRoot, args);
  if (!result.ok) throw new Error(`\`git ${args.join(" ")}\` failed: ${result.output}`);
  return result.output;
}

export function shortCommit(commit: string): string {
  return commit.slice(0, 9);
}

export function commitFromAppVersion(appVersion: string): string | null {
  const commit = appVersion.split("+", 2)[1]?.toLowerCase() ?? "";
  return COMMIT_PATTERN.test(commit) ? commit : null;
}

export async function readServerCommit(hostUrl: string): Promise<string | null> {
  const response = await fetch(`${hostUrl}${TEAM_API_ROUTES.compatibility}`, {
    headers: teamHeaders(),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`The server did not report its version (HTTP ${response.status}).`);
  return commitFromAppVersion(compatibilitySchema.parse(await response.json()).appVersion);
}

function builtCommitPath(buildDirectory: string): string {
  return join(buildDirectory, BUILT_COMMIT_FILE);
}

export function readBuiltCommit(buildDirectory: string): string | null {
  try {
    const commit = readFileSync(builtCommitPath(buildDirectory), "utf8").trim();
    return COMMIT_PATTERN.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

export function recordBuiltCommit(repoRoot: string, buildDirectory: string, commit: string): void {
  writeFileSync(builtCommitPath(buildDirectory), `${commit}\n`);
  const published = git(repoRoot, ["push", "--force-with-lease", "origin", `${commit}:refs/heads/${LIVE_BRANCH}`]);
  if (!published.ok) throw new Error(`Could not publish ${LIVE_BRANCH} to origin: ${published.output}`);
}

export function headCommit(repoRoot: string): string {
  return gitOutput(repoRoot, ["rev-parse", "HEAD"]);
}

export function hasLocalChanges(repoRoot: string): boolean {
  return gitOutput(repoRoot, ["status", "--porcelain", "--untracked-files=no"]).length > 0;
}

export function syncToServerCommit(
  repoRoot: string,
  serverCommit: string,
  installPackages: (repoRoot: string) => void,
): ServerVersionSync {
  const from = headCommit(repoRoot);
  if (from.startsWith(serverCommit)) return { status: "current", commit: from };
  if (hasLocalChanges(repoRoot)) {
    throw new ServerVersionSyncRefused(
      `This checkout has local changes, so it cannot move to the server's version ${shortCommit(serverCommit)}. Commit or stash them, or run with --no-sync.`,
    );
  }
  gitOutput(repoRoot, ["fetch", "--quiet", "origin"]);
  const target = git(repoRoot, ["rev-parse", "--verify", "--quiet", `${serverCommit}^{commit}`]);
  if (!target.ok) {
    throw new ServerVersionSyncRefused(
      `The server's version ${shortCommit(serverCommit)} is not on origin. Run \`bun run server:install\` on the server again.`,
    );
  }
  const commit = target.output;
  const liveBranch = git(repoRoot, ["rev-parse", "--verify", "--quiet", `refs/heads/${LIVE_BRANCH}`]);
  if (liveBranch.ok && !git(repoRoot, ["merge-base", "--is-ancestor", liveBranch.output, commit]).ok) {
    throw new ServerVersionSyncRefused(
      `The local branch ${LIVE_BRANCH} has commits that the server does not run. Move them to another branch, or run with --no-sync.`,
    );
  }
  gitOutput(repoRoot, ["switch", "--quiet", "-C", LIVE_BRANCH, commit]);
  const lockChanged = !git(repoRoot, ["diff", "--quiet", from, commit, "--", "bun.lock"]).ok;
  if (lockChanged) installPackages(repoRoot);
  return { status: "updated", commit, from, installedPackages: lockChanged };
}
