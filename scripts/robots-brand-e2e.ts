import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { brandProblems, scanVisibleBrand } from "./robots-brand-guard";
import { ROOT } from "./robots-brand-overlay";

const logger = createOpenBotLogger("robots-brand-e2e");
const REPORT = join(ROOT, ".openbot-build/robots-brand/e2e.json");

const real = spawnSync("bun", ["scripts/robots-brand.ts", "check"], { cwd: ROOT, encoding: "utf8" });
assert.equal(real.status, 0, `The real tree must pass the brand check:\n${real.stderr}${real.stdout}`);

const regression = await scanVisibleBrand({
  "src/renderer/src/features/e2e/Probe.tsx": "export const Probe = () => <h1>Welcome to OpenBot</h1>;\n",
});
const regressionProblems = brandProblems(regression);
assert.ok(
  regressionProblems.some((problem) => problem.includes("Probe.tsx:1") && problem.includes("OpenBot")),
  "A new user-visible OpenBot string must fail the check.",
);

const channel = await scanVisibleBrand({
  "src/main/Probe.ts": 'const feed = "https://github.com/nightly-labs/openbot/releases/latest/download/latest.yml";\n',
});
assert.ok(
  channel.updateChannels.some((match) => match.file === "src/main/Probe.ts"),
  "A link to the upstream release feed must fail the check.",
);

const rawMain = await scanVisibleBrand({
  "packages/contracts/src/Probe.ts":
    'const script = "https://raw.githubusercontent.com/nightly-labs/openbot/main/scripts/install-server.sh";\n',
});
assert.ok(
  rawMain.updateChannels.some((match) => match.file === "packages/contracts/src/Probe.ts"),
  "A raw link to the upstream main branch must fail the check.",
);

const upstreamFeeds = await scanVisibleBrand({
  "electron-builder.yml": "publish:\n  provider: github\n  owner: nightly-labs\n  repo: openbot\n",
  "docker/compose.yaml": "    image: ghcr.io/nightly-labs/openbot:latest\n",
});
assert.ok(
  upstreamFeeds.updateChannels.some((match) => match.file === "electron-builder.yml") &&
    upstreamFeeds.updateChannels.some((match) => match.file === "docker/compose.yaml"),
  "An upstream publish owner and an upstream container image must fail the check.",
);

const allowed = await scanVisibleBrand({
  "src/main/Probe.ts": 'const header = { "OpenBot-Protocol-Version": "1" };\n',
});
assert.deepEqual(brandProblems(allowed), [], "An allowed wire header must pass.");

const visibleRemote = await scanVisibleBrand({
  "src/renderer/src/Probe.tsx": "export const Probe = () => <p>OpenBot-Remote is offline</p>;\n",
});
assert.ok(
  brandProblems(visibleRemote).some((problem) => problem.includes("Probe.tsx:1")),
  "A visible OpenBot-Remote text must not pass as a wire header.",
);

const upstreamDownload = await scanVisibleBrand({
  "src/main/Probe.ts": 'const url = "https://openbot.run/download";\n',
});
assert.ok(
  upstreamDownload.updateChannels.some((match) => match.file === "src/main/Probe.ts"),
  "A link to the upstream download page must fail the check.",
);

const docsProse = await scanVisibleBrand({
  "docs/Probe.md": "Install the OpenBot/RoBots app for the team.\n",
});
assert.ok(
  brandProblems(docsProse).some((problem) => problem.includes("docs/Probe.md:1")),
  "A prose OpenBot/ in the docs must fail the check.",
);

const devAppProse = await scanVisibleBrand({
  "docs/Probe.md": "Open the OpenBot Dev app to test.\n",
});
assert.ok(
  brandProblems(devAppProse).some((problem) => problem.includes("docs/Probe.md:1")),
  "Prose OpenBot Dev (not a backticked profile name) must fail the check.",
);

const secondMention = await scanVisibleBrand({
  "docs/Probe.md": "Agents live in ~/OpenBot/Agents, but OpenBot is shown in the app.\n",
});
assert.ok(
  brandProblems(secondMention).some((problem) => problem.includes("docs/Probe.md:1")),
  "A second unrelated OpenBot on a line with an allowed path must fail the check.",
);

const sourceUrl = await scanVisibleBrand({
  "README.md": "See https://github.com/OpenBot/robots for the source.\n",
});
assert.ok(
  brandProblems(sourceUrl).some((problem) => problem.includes("README.md:1")),
  "A URL path segment named OpenBot must fail the check.",
);

const installerProse = await scanVisibleBrand({
  "build/installer.nsh": "Install OpenBot\n",
});
assert.ok(
  brandProblems(installerProse).some((problem) => problem.includes("build/installer.nsh:1")),
  "Prose OpenBot in the installer must fail the check.",
);

const dataUrl = await scanVisibleBrand({
  "README.md": "See https://example.com/data/OpenBot for the source.\n",
});
assert.ok(
  brandProblems(dataUrl).some((problem) => problem.includes("README.md:1")),
  "A URL path /data/OpenBot must fail the check.",
);

const optUrl = await scanVisibleBrand({
  "src/main/Probe.ts": 'const url = "https://example.com/opt/OpenBot";\n',
});
assert.ok(
  brandProblems(optUrl).some((problem) => problem.includes("src/main/Probe.ts:1")),
  "A URL path /opt/OpenBot must fail the check.",
);

const nativeUnlisted = await scanVisibleBrand({
  "apps/mobile/modules/Probe.swift": 'let title = "OpenBot Settings"\n',
});
assert.ok(
  brandProblems(nativeUnlisted).some((problem) => problem.includes("apps/mobile/modules/Probe.swift:1")),
  "A visible OpenBot word in a native module must fail the check.",
);

const escapedBreak = await scanVisibleBrand({
  "packages/i18n/src/messages/en/Probe.ts":
    'export const messages = { "probe.text": "Connected.\\n\\nOpenBot lets people write." };\n',
});
assert.ok(
  brandProblems(escapedBreak).some((problem) => problem.includes("packages/i18n/src/messages/en/Probe.ts:1")),
  "An OpenBot word right after an escaped line break must fail the check.",
);

const docsPath = await scanVisibleBrand({
  "docs/Probe.md": "The agents live in ~/OpenBot/Agents on Linux and %APPDATA%\\OpenBot on Windows.\n",
});
assert.equal(
  brandProblems(docsPath).filter((problem) => problem.includes("docs/Probe.md")).length,
  0,
  "A real on-disk OpenBot path in the docs must pass.",
);

await mkdir(join(ROOT, ".openbot-build/robots-brand"), { recursive: true });
await writeFile(
  REPORT,
  `${JSON.stringify(
    {
      realTreeExit: real.status,
      mentionsInRealTree: regression.mentions,
      injectedRegressionProblems: regressionProblems,
      injectedChannelMatches: channel.updateChannels,
      allowedHeaderProblems: brandProblems(allowed),
    },
    null,
    2,
  )}\n`,
);
logger.info(`RoBots brand e2e passed. Report: ${REPORT}`);
