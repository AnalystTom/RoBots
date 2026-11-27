import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

type Platform = "windows" | "mac";
type WorkflowFile = { concurrency: { group: string }; jobs: Record<string, { "runs-on": unknown }> };

const repo = "AnalystTom/robots-openbot";
const platforms: Platform[] = ["windows", "mac"];
const workflowFiles: Record<Platform, string> = {
  windows: ".github/workflows/desktop-draft-windows.yml",
  mac: ".github/workflows/desktop-draft-macos.yml",
};
const runnerLabels: Record<Platform, string[]> = {
  windows: ["self-hosted", "ci-linux"],
  mac: ["self-hosted", "macOS", "ARM64", "ci-macos"],
};
const installers: Record<Platform, string[]> = {
  windows: ["setup-x64.exe"],
  mac: ["app-arm64.dmg", "app-arm64.zip", "app-x64.dmg", "app-x64.zip"],
};

const fakeGh = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
case "$*" in
  "release view "*targetCommitish*) [ -n "\${FAKE_GH_EXISTING:-}" ] || exit 1; printf '%s\\n' "$FAKE_GH_EXISTING" ;;
  "release view "*) printf '{}\\n' ;;
esac
`;

const fakeBun = `#!/usr/bin/env bash
printf 'bun %s GH_TOKEN=%s\\n' "$*" "\${GH_TOKEN:-unset}" >> "$FAKE_BUILD_LOG"
`;

const fakeBunx = `#!/usr/bin/env bash
printf 'bunx %s GH_TOKEN=%s\\n' "$*" "\${GH_TOKEN:-unset}" >> "$FAKE_BUILD_LOG"
mkdir -p dist
case " $* " in
  *" --win "*) : > dist/setup-x64.exe ;;
  *" --arm64 "*) : > dist/app-arm64.dmg; : > dist/app-arm64.zip ;;
  *" --x64 "*) : > dist/app-x64.dmg; : > dist/app-x64.zip ;;
esac
`;

const readLines = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").filter(Boolean) : [];

const writeExecutable = (dir: string, name: string, body: string) => {
  const file = join(dir, name);
  writeFileSync(file, body);
  chmodSync(file, 0o755);
};

const runRelease = (root: string, platform: Platform, existing: string | undefined) => {
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeExecutable(bin, "gh", fakeGh);
  writeExecutable(bin, "bun", fakeBun);
  writeExecutable(bin, "bunx", fakeBunx);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    DESKTOP_DRAFT_BUILD_ROOT: join(root, "build"),
    FAKE_GH_LOG: join(root, "gh.log"),
    FAKE_BUILD_LOG: join(root, "build.log"),
    GH_TOKEN: "test-token",
  };
  delete env.FAKE_GH_EXISTING;
  if (existing !== undefined) env.FAKE_GH_EXISTING = existing;
  const result = spawnSync("bash", ["scripts/desktop-draft-release.sh", platform, "--upload"], {
    env,
    encoding: "utf8",
  });
  return {
    status: result.status,
    gh: readLines(join(root, "gh.log")),
    build: readLines(join(root, "build.log")),
  };
};

const problems: string[] = [];
const check = (condition: boolean, problem: string) => {
  if (!condition) problems.push(problem);
};

const groups: string[] = [];
for (const platform of platforms) {
  const workflow: WorkflowFile = parse(readFileSync(workflowFiles[platform], "utf8"));
  groups.push(workflow.concurrency.group);
  for (const job of Object.values(workflow.jobs)) {
    check(
      JSON.stringify(job["runs-on"]) === JSON.stringify(runnerLabels[platform]),
      `${platform} workflow must run only on ${runnerLabels[platform].join(", ")}`,
    );
  }
}
check(groups[0] === groups[1], "windows and mac draft workflows must share one concurrency group");

const packageJson: { version: string } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = `desktop-v${packageJson.version}-unsigned`;
const sha = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
const otherSha = "0".repeat(40);

const scenarios: { name: string; platform: Platform; existing?: string; expectedGh: string[]; expectOk: boolean }[] = [
  {
    name: "new mac draft",
    platform: "mac",
    expectedGh: ["release view", "release create", "release upload", "release view"],
    expectOk: true,
  },
  {
    name: "new windows draft",
    platform: "windows",
    expectedGh: ["release view", "release create", "release upload", "release view"],
    expectOk: true,
  },
  {
    name: "existing draft from same commit",
    platform: "mac",
    existing: `true ${sha}`,
    expectedGh: ["release view", "release upload", "release view"],
    expectOk: true,
  },
  {
    name: "existing draft from other commit",
    platform: "windows",
    existing: `true ${otherSha}`,
    expectedGh: ["release view"],
    expectOk: false,
  },
  {
    name: "existing release that is not a draft",
    platform: "mac",
    existing: `false ${sha}`,
    expectedGh: ["release view"],
    expectOk: false,
  },
];

const base = mkdtempSync(join(tmpdir(), "desktop-draft-check-"));
try {
  const results = scenarios.map((scenario, index) => {
    const root = join(base, `${index}`);
    mkdirSync(root);
    const run = runRelease(root, scenario.platform, scenario.existing);
    const calls = run.gh.map((line) => line.split(" ").slice(0, 2).join(" "));
    const label = scenario.name;

    check((run.status === 0) === scenario.expectOk, `${label}: exit status ${run.status}`);
    check(JSON.stringify(calls) === JSON.stringify(scenario.expectedGh), `${label}: gh calls ${JSON.stringify(calls)}`);
    check(
      run.gh.every((line) => line.includes(`-R ${repo}`)),
      `${label}: every gh call must target ${repo}`,
    );
    check(
      run.gh.every((line) => !line.includes("--draft=false") && !/--latest(?!=false)/.test(line)),
      `${label}: must never publish or mark latest`,
    );
    check(
      run.build.length > 0 && run.build.every((line) => line.endsWith("GH_TOKEN=unset")),
      `${label}: build commands must not see GH_TOKEN`,
    );

    const create = run.gh.find((line) => line.startsWith("release create"));
    if (create !== undefined) {
      check(
        create.includes(`${tag} `) && create.includes(`--target ${sha}`) && create.includes("--draft"),
        `${label}: draft create must name ${tag} at ${sha}`,
      );
    }
    const upload = run.gh.find((line) => line.startsWith("release upload"));
    if (scenario.expectOk) {
      for (const name of installers[scenario.platform]) {
        check(upload?.includes(name) === true, `${label}: upload must include ${name}`);
      }
    } else {
      check(upload === undefined, `${label}: must not upload to an existing release`);
    }
    return { scenario: label, status: run.status, gh: calls };
  });

  process.stdout.write(`${JSON.stringify({ checked: platforms, results, problems }, null, 2)}\n`);
} finally {
  rmSync(base, { recursive: true, force: true });
}

if (problems.length > 0) process.exit(1);
