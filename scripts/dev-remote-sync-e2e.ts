import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import {
  headCommit,
  LIVE_BRANCH,
  readBuiltCommit,
  recordBuiltCommit,
  ServerVersionSyncRefused,
  syncToServerCommit,
} from "./robots-server/server-version";

const logger = createOpenBotLogger("dev-remote-sync-e2e");

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function commitFile(repo: string, file: string, text: string, message: string): string {
  writeFileSync(join(repo, file), text);
  git(repo, "add", file);
  git(repo, "-c", "user.name=e2e", "-c", "user.email=e2e@example.com", "commit", "--quiet", "-m", message);
  return headCommit(repo);
}

function refusal(run: () => unknown): string {
  try {
    run();
    return "none";
  } catch (error) {
    return error instanceof ServerVersionSyncRefused ? "refused" : `error: ${String(error)}`;
  }
}

const root = mkdtempSync(join(tmpdir(), "dev-remote-sync-"));
const checks: { name: string; observed: string; expected: string }[] = [];
const check = (name: string, observed: string, expected: string) => checks.push({ name, observed, expected });
try {
  const origin = join(root, "origin.git");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  const server = join(root, "server");
  git(root, "clone", "--quiet", origin, server);
  commitFile(server, "bun.lock", "lock one\n", "Start");
  const commitA = commitFile(server, "app.txt", "version A\n", "Version A");
  git(server, "push", "--quiet", "origin", "HEAD:refs/heads/main");
  const buildDirectory = join(server, "out-robots-server");
  mkdirSync(buildDirectory);
  recordBuiltCommit(server, buildDirectory, commitA);
  check("server:install records the built commit", String(readBuiltCommit(buildDirectory) === commitA), "true");
  check(
    `server:install publishes origin/${LIVE_BRANCH}`,
    git(origin, "rev-parse", LIVE_BRANCH) === commitA ? "A" : "?",
    "A",
  );

  const client = join(root, "client");
  git(root, "clone", "--quiet", origin, client);
  const commitB = commitFile(client, "app.txt", "version B\n", "Version B");
  check("The client starts at commit B", headCommit(client) === commitB ? "B" : "?", "B");

  const installs: string[] = [];
  const install = (repo: string) => installs.push(repo);
  const first = syncToServerCommit(client, commitA.slice(0, 12), install);
  check("dev:remote moves the client to the server commit A", headCommit(client) === commitA ? "A" : "B", "A");
  check("dev:remote reports the update", first.status, "updated");
  check(`The client is on the branch ${LIVE_BRANCH}`, git(client, "branch", "--show-current"), LIVE_BRANCH);
  check("An unchanged bun.lock skips bun install", String(installs.length), "0");
  check("A second dev:remote run changes nothing", syncToServerCommit(client, commitA, install).status, "current");

  const commitC = commitFile(server, "bun.lock", "lock two\n", "New packages");
  recordBuiltCommit(server, buildDirectory, commitC);
  const second = syncToServerCommit(client, commitC, install);
  check(
    "A changed bun.lock runs bun install once",
    `${second.status}, installs ${installs.length}`,
    "updated, installs 1",
  );
  check(`origin/${LIVE_BRANCH} fast-forwards the local branch`, headCommit(client) === commitC ? "C" : "?", "C");

  writeFileSync(join(client, "app.txt"), "local edit\n");
  check(
    "Local changes stop the update",
    refusal(() => syncToServerCommit(client, commitA, install)),
    "refused",
  );
  check("Local changes stay in place", headCommit(client) === commitC ? "C" : "moved", "C");
  git(client, "checkout", "--quiet", "--", "app.txt");
  check(
    "An unknown server commit stops the update",
    refusal(() => syncToServerCommit(client, "0123456789abcdef", install)),
    "refused",
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
for (const item of checks)
  logger.info(`${item.observed === item.expected ? "PASS" : "FAIL"} ${item.name} (observed: ${item.observed})`);
const failed = checks.filter((item) => item.observed !== item.expected).length;
assert.equal(failed, 0, `${failed} of ${checks.length} checks failed.`);
