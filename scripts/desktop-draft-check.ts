import { readFileSync } from "node:fs";

const releaseScript = readFileSync("scripts/desktop-draft-release.sh", "utf8");
const workflows = {
  windows: readFileSync(".github/workflows/desktop-draft-windows.yml", "utf8"),
  mac: readFileSync(".github/workflows/desktop-draft-macos.yml", "utf8"),
};
const expectedRunners = {
  windows: "runs-on: [self-hosted, ci-linux]",
  mac: "runs-on: [self-hosted, macOS, ARM64, ci-macos]",
};

const problems: string[] = [];
for (const platform of ["windows", "mac"] as const) {
  if (!workflows[platform].includes(expectedRunners[platform])) {
    problems.push(`${platform} workflow must run only on ${expectedRunners[platform]}`);
  }
  if (/ubuntu-|windows-|macos-\d|macos-latest/.test(workflows[platform])) {
    problems.push(`${platform} workflow names a GitHub-hosted runner`);
  }
}
if (!releaseScript.includes("--draft")) problems.push("release script must create a draft release");
if (/--latest(?!=false)/.test(releaseScript)) problems.push("release script must never mark a release latest");
if (/gh release (edit|create)[^\n]*--draft=false/.test(releaseScript))
  problems.push("release script must never publish");
if (/nightly-labs/.test(releaseScript)) problems.push("release script must not touch the upstream OpenBot repository");
if (/notarize=true|CSC_LINK|APPLE_ID/.test(releaseScript)) problems.push("release script must not sign or notarize");

const report = { checked: ["windows", "mac"], problems };
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (problems.length > 0) process.exit(1);
