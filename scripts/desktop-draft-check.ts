import { spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { resolveBuildArchitecture, resolveBuildPlatform } from "./build-target";
import { extractRuntimeArchive } from "./install-remote-desktop-runtime";

type Platform = "windows" | "mac";
type Step = { run?: string; env?: Record<string, string> };
type Workflow = {
  concurrency: { group: string };
  env?: Record<string, string>;
  jobs: Record<string, { "runs-on": unknown; env?: Record<string, string>; steps: Step[] }>;
};
type Scenario = {
  name: string;
  platform: Platform;
  tag: "version" | "commit";
  existing?: string;
  loseRace?: boolean;
  winnerSha?: string;
  skipBuild?: boolean;
  lookupFails?: boolean;
  missingArtifact?: string;
  expectOk: boolean;
  expectedGh: string[];
};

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
const publishOverrides = [
  "--publish never",
  "--config.publish.provider=github",
  "--config.publish.owner=AnalystTom",
  "--config.publish.repo=robots-openbot",
  "--config.publish.releaseType=draft",
];
const scriptPath = "scripts/desktop-draft-release.sh";

const fakeGh = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
case "$1 $2" in
  "api --paginate")
    [ -z "\${FAKE_GH_API_FAIL:-}" ] || exit 1
    tag=$(printf '%s\\n' "$5" | sed -n 's/.*tag_name == "\\([^"]*\\)".*/\\1/p')
    cat "$FAKE_GH_RELEASES/$tag" 2>/dev/null || true ;;
  "release view")
    printf '{}\\n' ;;
  "release create")
    tag=$3
    target=
    while [ $# -gt 0 ]; do
      if [ "$1" = --target ]; then target=$2; fi
      shift
    done
    if [ "$tag" = "\${FAKE_GH_LOSE_RACE:-}" ]; then
      printf 'true %s\\n' "\${FAKE_GH_WINNER_SHA}" > "$FAKE_GH_RELEASES/$tag"
      exit 1
    fi
    printf 'true %s\\n' "$target" > "$FAKE_GH_RELEASES/$tag" ;;
esac
`;

const fakeBun = `#!/usr/bin/env bash
darwin_tree=$(ls build/remote-desktop-runtime/darwin 2>/dev/null | paste -sd, -)
voice_tree=$(LC_ALL=C ls .openbot-build/voice/runtime 2>/dev/null | paste -sd, -)
printf 'bun %s darwin=[%s] voice=[%s] GH_TOKEN=%s\\n' "$*" "$darwin_tree" "$voice_tree" "\${GH_TOKEN:-unset}" >> "$FAKE_BUILD_LOG"
case "$1" in
  scripts/prepare-remote-desktop-runtime.ts) mkdir -p "build/remote-desktop-runtime/$2/$3" ;;
  run)
    if [ "$2" = voice:prepare-runtime ]; then
      platform=host
      arch=host
      for arg in "$@"; do
        case "$arg" in
          --platform=*) platform=\${arg#--platform=} ;;
          --arch=*) arch=\${arg#--arch=} ;;
        esac
      done
      dir=.openbot-build/voice/runtime
      rm -rf "$dir"
      mkdir -p "$dir"
      : > "$dir/$platform-$arch"
      case "$platform" in
        win32) : > "$dir/sherpa-onnx-c-api.dll"; : > "$dir/onnxruntime.dll" ;;
        darwin) : > "$dir/libsherpa-onnx-c-api.dylib"; : > "$dir/libonnxruntime.dylib" ;;
        linux) : > "$dir/libsherpa-onnx-c-api.so"; : > "$dir/libonnxruntime.so" ;;
      esac
    fi ;;
esac
`;

const fakeBunx = `#!/usr/bin/env bash
darwin_tree=$(ls build/remote-desktop-runtime/darwin 2>/dev/null | paste -sd, -)
voice_tree=$(LC_ALL=C ls .openbot-build/voice/runtime 2>/dev/null | paste -sd, -)
printf 'bunx %s darwin=[%s] voice=[%s] GH_TOKEN=%s\\n' "$*" "$darwin_tree" "$voice_tree" "\${GH_TOKEN:-unset}" >> "$FAKE_BUILD_LOG"
mkdir -p dist
case " $* " in
  *" --win "*) : > dist/setup-x64.exe ;;
  *" --arm64 "*) : > dist/app-arm64.dmg; : > dist/app-arm64.zip ;;
  *" --x64 "*) : > dist/app-x64.dmg; : > dist/app-x64.zip ;;
esac
`;

const problems: string[] = [];
const check = (condition: boolean, problem: string) => {
  if (!condition) problems.push(problem);
};

const readLines = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").filter(Boolean) : [];

const writeExecutable = (dir: string, name: string, body: string) => {
  const file = join(dir, name);
  writeFileSync(file, body);
  chmodSync(file, 0o755);
};

const makeBin = (root: string) => {
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, "releases"));
  writeExecutable(bin, "gh", fakeGh);
  writeExecutable(bin, "bun", fakeBun);
  writeExecutable(bin, "bunx", fakeBunx);
  return bin;
};

const scriptEnv = (root: string, bin: string, extra: Record<string, string>): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    FAKE_GH_LOG: join(root, "gh.log"),
    FAKE_GH_RELEASES: join(root, "releases"),
    FAKE_BUILD_LOG: join(root, "build.log"),
  };
  delete env.GH_TOKEN;
  delete env.FAKE_GH_LOSE_RACE;
  delete env.FAKE_GH_WINNER_SHA;
  return { ...env, ...extra };
};

const workflowProblems = (platform: Platform) => {
  const workflow: Workflow = parse(readFileSync(workflowFiles[platform], "utf8"));
  check(workflow.env?.GH_TOKEN === undefined, `${platform} workflow must not set GH_TOKEN for every job`);
  for (const job of Object.values(workflow.jobs)) {
    check(
      JSON.stringify(job["runs-on"]) === JSON.stringify(runnerLabels[platform]),
      `${platform} workflow must run only on ${runnerLabels[platform].join(", ")}`,
    );
    check(job.env?.GH_TOKEN === undefined, `${platform} job must not set GH_TOKEN for every step`);
    const releaseSteps = job.steps
      .filter((step) => step.run?.trim().startsWith(scriptPath) === true)
      .map((step) => {
        const [, scriptPlatform, mode] = (step.run ?? "").trim().split(/\s+/);
        return { scriptPlatform, mode, hasToken: step.env?.GH_TOKEN !== undefined };
      });
    check(
      JSON.stringify(releaseSteps) ===
        JSON.stringify([
          { scriptPlatform: platform, mode: "build", hasToken: false },
          { scriptPlatform: platform, mode: "upload", hasToken: true },
        ]),
      `${platform} workflow must build without a token, then upload with one`,
    );
  }
  return workflow.concurrency.group;
};

const groups = platforms.map(workflowProblems);
check(groups[0] !== groups[1], "windows and mac draft workflows must use separate concurrency groups");

const workParent = join(process.cwd(), ".openbot-build");
mkdirSync(workParent, { recursive: true });
const workRoot = mkdtempSync(join(workParent, "desktop-draft-check-"));
const checkRepo = join(workRoot, "repo");
const cloned = spawnSync("git", ["clone", "--quiet", "--shared", process.cwd(), checkRepo], { encoding: "utf8" });
if (cloned.status !== 0) throw new Error(`git clone failed: ${cloned.stderr}`);
copyFileSync(scriptPath, join(checkRepo, scriptPath));
const checkScript = join(checkRepo, scriptPath);
const buildDir = join(checkRepo, ".openbot-build", "desktop-draft");

const packageJson: { version: string } = JSON.parse(readFileSync(join(checkRepo, "package.json"), "utf8"));
const sha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: checkRepo, encoding: "utf8" }).stdout.trim();
const versionTag = `desktop-v${packageJson.version}-unsigned`;
const commitTag = `desktop-v${packageJson.version}-${sha.slice(0, 7)}-unsigned`;
const tagOf = (scenario: Scenario) => (scenario.tag === "version" ? versionTag : commitTag);
const otherSha = "0".repeat(40);

const rejects = (resolve: () => string) => {
  try {
    resolve();
    return false;
  } catch {
    return true;
  }
};
check(
  resolveBuildPlatform(["bun", "scripts/prepare-voice.ts", "--platform=win32"], "linux") === "win32",
  "--platform must select win32 over the host",
);
check(resolveBuildArchitecture(["--arch=x64"], "arm64") === "x64", "--arch must select x64 over the host");
check(
  resolveBuildPlatform(["--platform=darwin", "--arch=x64"], "linux") === "darwin",
  "darwin must be selectable on a Linux host",
);
check(resolveBuildPlatform([], "linux") === "linux", "without --platform the host platform must be used");
check(
  rejects(() => resolveBuildArchitecture(["--arch=ia32"], "x64")),
  "an unknown --arch must be rejected",
);
check(
  rejects(() => resolveBuildPlatform(["--platform=aix"], "linux")),
  "an unknown --platform must be rejected",
);

const scenarios: Scenario[] = [
  {
    name: "new mac draft",
    platform: "mac",
    tag: "version",
    expectOk: true,
    expectedGh: ["api --paginate", "release create", "api --paginate", "release upload", "release view"],
  },
  {
    name: "new windows draft",
    platform: "windows",
    tag: "version",
    expectOk: true,
    expectedGh: ["api --paginate", "release create", "api --paginate", "release upload", "release view"],
  },
  {
    name: "existing draft from same commit",
    platform: "mac",
    tag: "version",
    existing: `true ${sha}`,
    expectOk: true,
    expectedGh: ["api --paginate", "release upload", "release view"],
  },
  {
    name: "existing draft from other commit",
    platform: "windows",
    tag: "commit",
    existing: `true ${otherSha}`,
    expectOk: true,
    expectedGh: [
      "api --paginate",
      "api --paginate",
      "release create",
      "api --paginate",
      "release upload",
      "release view",
    ],
  },
  {
    name: "existing release that is not a draft",
    platform: "mac",
    tag: "commit",
    existing: `false ${sha}`,
    expectOk: true,
    expectedGh: [
      "api --paginate",
      "api --paginate",
      "release create",
      "api --paginate",
      "release upload",
      "release view",
    ],
  },
  {
    name: "create lost to a run of the same commit",
    platform: "windows",
    tag: "version",
    loseRace: true,
    winnerSha: sha,
    expectOk: true,
    expectedGh: ["api --paginate", "release create", "api --paginate", "release upload", "release view"],
  },
  {
    name: "create lost to a run of another commit",
    platform: "mac",
    tag: "commit",
    loseRace: true,
    winnerSha: otherSha,
    expectOk: true,
    expectedGh: [
      "api --paginate",
      "release create",
      "api --paginate",
      "api --paginate",
      "release create",
      "api --paginate",
      "release upload",
      "release view",
    ],
  },
  {
    name: "release lookup fails",
    platform: "mac",
    tag: "version",
    lookupFails: true,
    expectOk: false,
    expectedGh: ["api --paginate"],
  },
  {
    name: "upload without a build",
    platform: "mac",
    tag: "version",
    skipBuild: true,
    expectOk: false,
    expectedGh: [],
  },
  {
    name: "upload with one macOS installer missing",
    platform: "mac",
    tag: "version",
    missingArtifact: "app-x64.zip",
    expectOk: false,
    expectedGh: [],
  },
];

const resolvePreparedTarget = (args: string[]) =>
  spawnSync(process.execPath, ["scripts/prepare-voice.ts", "--runtime-only", "--dry-run", ...args], {
    encoding: "utf8",
  });
const windowsTarget = resolvePreparedTarget(["--platform=win32", "--arch=x64"]);
check(
  windowsTarget.status === 0 && windowsTarget.stdout === "win32-x64\n",
  `the Windows voice target must resolve to win32-x64, got ${JSON.stringify(windowsTarget.stdout)}`,
);
const darwinTarget = resolvePreparedTarget(["--platform=darwin", "--arch=x64"]);
check(
  darwinTarget.status === 0 && darwinTarget.stdout === "darwin-x64\n",
  `the macOS x64 voice target must resolve to darwin-x64, got ${JSON.stringify(darwinTarget.stdout)}`,
);
check(
  resolvePreparedTarget(["--platform=win32", "--arch=arm64"]).status !== 0,
  "a voice target without a runtime package must fail",
);

const isUserWritable = (path: string) => {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

const runtimeArchiveRoot = mkdtempSync(join(tmpdir(), "desktop-draft-runtime-"));
try {
  const archiveSource = join(runtimeArchiveRoot, "source");
  const runtimeDir = join(archiveSource, "remote-desktop-runtime", "darwin");
  mkdirSync(runtimeDir, { recursive: true });
  writeFileSync(join(runtimeDir, "runtime.bin"), "runtime\n");
  chmodSync(join(runtimeDir, "runtime.bin"), 0o444);
  chmodSync(runtimeDir, 0o555);
  const archive = join(runtimeArchiveRoot, "runtime.tar.gz");
  const packed = spawnSync("tar", ["-czf", archive, "-C", archiveSource, "remote-desktop-runtime"], {
    encoding: "utf8",
  });
  check(packed.status === 0, `the read-only runtime fixture must pack, got ${packed.stderr}`);
  const extracted = join(runtimeArchiveRoot, "extracted");
  await extractRuntimeArchive(archive, extracted);
  const extractedDir = join(extracted, "remote-desktop-runtime", "darwin");
  check(isUserWritable(extractedDir), "the extracted runtime directory must be user-writable");
  check(isUserWritable(join(extractedDir, "runtime.bin")), "the extracted runtime file must be user-writable");
} finally {
  spawnSync("chmod", ["-R", "u+rwX", runtimeArchiveRoot]);
  rmSync(runtimeArchiveRoot, { recursive: true, force: true });
}

const base = mkdtempSync(join(tmpdir(), "desktop-draft-check-"));
try {
  scenarios.forEach((scenario, index) => {
    rmSync(buildDir, { recursive: true, force: true });
    const root = join(base, `${index}`);
    mkdirSync(root);
    const bin = makeBin(root);
    const label = scenario.name;
    if (scenario.existing !== undefined) writeFileSync(join(root, "releases", versionTag), `${scenario.existing}\n`);

    if (!scenario.skipBuild) {
      const build = spawnSync("bash", [checkScript, scenario.platform, "build"], {
        cwd: checkRepo,
        env: scriptEnv(root, bin, {}),
        encoding: "utf8",
      });
      const buildLines = readLines(join(root, "build.log"));
      const bunxLines = buildLines.filter((line) => line.startsWith("bunx "));
      check(build.status === 0, `${label}: build must succeed`);
      check(!existsSync(join(root, "gh.log")), `${label}: build must not call gh`);
      check(
        bunxLines.length > 0 && bunxLines.every((line) => publishOverrides.every((flag) => line.includes(flag))),
        `${label}: every electron-builder call must override publish to the draft repo`,
      );
      check(
        buildLines.every((line) => line.endsWith("GH_TOKEN=unset")),
        `${label}: build commands must not see GH_TOKEN`,
      );
      if (scenario.platform === "windows") {
        const windowsBuilder = bunxLines.find((line) => line.includes(" --win "));
        check(
          windowsBuilder?.includes("voice=[onnxruntime.dll,sherpa-onnx-c-api.dll,win32-x64] ") === true,
          `${label}: the .exe must carry the win32 voice runtime and no Linux libraries`,
        );
        check(
          buildLines.some((line) => line.includes("run voice:prepare-runtime --platform=win32 --arch=x64 ")),
          `${label}: the Windows voice runtime must target win32 x64`,
        );
      }
      if (scenario.platform === "mac") {
        const arm64Builder = bunxLines.find((line) => line.includes(" --arm64 "));
        const x64Builder = bunxLines.find((line) => line.includes(" --x64 "));
        check(
          arm64Builder?.includes("darwin=[arm64] ") === true,
          `${label}: arm64 .dmg/.zip must carry only the arm64 runtime`,
        );
        check(
          x64Builder?.includes("darwin=[x64] ") === true,
          `${label}: x64 .dmg/.zip must carry only the x64 runtime`,
        );
        check(
          arm64Builder?.includes("voice=[darwin-arm64,libonnxruntime.dylib,libsherpa-onnx-c-api.dylib] ") === true,
          `${label}: arm64 .dmg/.zip must carry only the arm64 voice runtime`,
        );
        check(
          x64Builder?.includes("voice=[darwin-x64,libonnxruntime.dylib,libsherpa-onnx-c-api.dylib] ") === true,
          `${label}: x64 .dmg/.zip must carry only the x64 voice runtime`,
        );
        const x64VoicePrepare = buildLines.find((line) =>
          line.includes("run voice:prepare-runtime --platform=darwin --arch=x64 "),
        );
        check(
          x64VoicePrepare?.includes("voice=[] ") === true,
          `${label}: x64 voice runtime must be prepared on a cleared runtime tree`,
        );
        const x64Prepare = buildLines.find((line) => line.includes("prepare-remote-desktop-runtime.ts darwin x64"));
        check(
          x64Prepare?.includes("darwin=[] ") === true,
          `${label}: x64 runtime must be prepared on a cleared darwin tree`,
        );
        check(
          buildLines.some((line) => line.includes("run verify:remote-desktop-runtime --arch=x64 ")),
          `${label}: x64 runtime must be verified as x64`,
        );
        check(
          buildLines.some((line) => line.includes("run verify:remote-desktop-runtime --arch=arm64 ")),
          `${label}: arm64 runtime must be verified as arm64`,
        );
      }
    }

    if (scenario.missingArtifact !== undefined) {
      rmSync(join(buildDir, `${scenario.platform}-${sha.slice(0, 12)}`, "dist", scenario.missingArtifact));
    }

    const upload = spawnSync("bash", [checkScript, scenario.platform, "upload"], {
      cwd: checkRepo,
      env: scriptEnv(root, bin, {
        GH_TOKEN: "test-token",
        FAKE_BUILD_LOG: join(root, "upload-build.log"),
        ...(scenario.loseRace ? { FAKE_GH_LOSE_RACE: versionTag } : {}),
        ...(scenario.lookupFails ? { FAKE_GH_API_FAIL: "1" } : {}),
        ...(scenario.winnerSha !== undefined ? { FAKE_GH_WINNER_SHA: scenario.winnerSha } : {}),
      }),
      encoding: "utf8",
    });
    const gh = readLines(join(root, "gh.log"));
    const calls = gh.map((line) => line.split(" ").slice(0, 2).join(" "));

    check((upload.status === 0) === scenario.expectOk, `${label}: upload exit status ${upload.status}`);
    check(JSON.stringify(calls) === JSON.stringify(scenario.expectedGh), `${label}: gh calls ${JSON.stringify(calls)}`);
    check(
      gh.every((line) => line.includes(repo)),
      `${label}: every gh call must target ${repo}`,
    );
    check(
      gh.every((line) => !line.includes("--draft=false") && !/--latest(?!=false)/.test(line)),
      `${label}: must never publish or mark latest`,
    );
    check(!existsSync(join(root, "upload-build.log")), `${label}: upload must not run the build`);
    const create = gh.findLast((line) => line.startsWith("release create"));
    if (create !== undefined) {
      check(
        create.startsWith(`release create ${tagOf(scenario)} `) &&
          create.includes(`--target ${sha}`) &&
          create.includes("--draft"),
        `${label}: draft create must name ${tagOf(scenario)} at ${sha}`,
      );
    }
    const uploadLine = gh.find((line) => line.startsWith("release upload"));
    if (scenario.expectOk) {
      check(
        uploadLine?.startsWith(`release upload ${tagOf(scenario)} `) === true,
        `${label}: upload must target ${tagOf(scenario)}`,
      );
      for (const name of installers[scenario.platform]) {
        check(uploadLine?.includes(name) === true, `${label}: upload must include ${name}`);
      }
    } else {
      check(uploadLine === undefined, `${label}: must not upload to a refused draft`);
    }
  });

  const brokenCases = [
    {
      name: "empty version",
      packageJson: '{"name":"check","version":""}\n',
      builder: "productName: RoBots\n",
      expectedError: "no version",
    },
    {
      name: "empty productName",
      packageJson: '{"name":"check","version":"1.0.0"}\n',
      builder: "productName:\n",
      expectedError: "no productName",
    },
  ];
  const identity = {
    GIT_AUTHOR_NAME: "check",
    GIT_AUTHOR_EMAIL: "check@example.invalid",
    GIT_COMMITTER_NAME: "check",
    GIT_COMMITTER_EMAIL: "check@example.invalid",
  };
  brokenCases.forEach((brokenCase, index) => {
    const brokenRepo = join(base, `broken-${index}`);
    mkdirSync(join(brokenRepo, "scripts"), { recursive: true });
    writeFileSync(join(brokenRepo, "scripts", "desktop-draft-release.sh"), readFileSync(scriptPath, "utf8"));
    writeFileSync(join(brokenRepo, "package.json"), brokenCase.packageJson);
    writeFileSync(join(brokenRepo, "electron-builder.yml"), brokenCase.builder);
    const git = (args: string[]) => spawnSync("git", args, { cwd: brokenRepo, env: { ...process.env, ...identity } });
    git(["init", "--quiet"]);
    git(["add", "-A"]);
    git(["commit", "--quiet", "-m", "check"]);
    const brokenRoot = join(base, `broken-run-${index}`);
    mkdirSync(brokenRoot);
    const brokenBin = makeBin(brokenRoot);
    const brokenBuild = spawnSync("bash", [join(brokenRepo, scriptPath), "mac", "build"], {
      cwd: brokenRepo,
      env: scriptEnv(brokenRoot, brokenBin, {}),
      encoding: "utf8",
    });
    check(brokenBuild.status !== 0, `${brokenCase.name} must fail the build`);
    check(
      brokenBuild.stderr.includes(brokenCase.expectedError),
      `${brokenCase.name} must report ${brokenCase.expectedError}`,
    );
    check(
      readLines(join(brokenRoot, "build.log")).length === 0,
      `${brokenCase.name} must fail before any build command runs`,
    );
  });
} finally {
  rmSync(base, { recursive: true, force: true });
  rmSync(workRoot, { recursive: true, force: true });
}

process.stdout.write(
  `${JSON.stringify({ checked: platforms, scenarios: scenarios.map((s) => s.name), problems }, null, 2)}\n`,
);
if (problems.length > 0) process.exit(1);
