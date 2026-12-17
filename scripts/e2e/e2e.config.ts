import { fileURLToPath } from "node:url";
import { claudeCode } from "@e2e-dev/acp";
import { FileCacheStore, MAX_CACHE_WIRE_BYTES } from "@e2e-dev/core/lib/cache/store";
import type { ActionTrace } from "@e2e-dev/core/lib/cache/trace";
import { web } from "@e2e-dev/web";
import type { E2EConfig, StepExecutor } from "e2e";

const url = process.env.OPENBOT_E2E_WEB_URL;
if (!url) throw new Error("Start the journeys with scripts/journeys-e2e.ts.");

const replayOnly: StepExecutor = {
  name: "claude-code",
  version: "1",
  async runStep() {
    throw new Error("This step has no usable recording. Record it locally with --record.");
  },
};

class RecordingStore extends FileCacheStore {
  override write(key: string, trace: ActionTrace) {
    const stableAnchors = (anchors: ActionTrace["endAnchors"]) =>
      anchors?.filter((anchor) => !anchor.text?.startsWith("Development code: "));
    return super.write(key, {
      ...trace,
      endAnchors: stableAnchors(trace.endAnchors),
      goneAnchors: stableAnchors(trace.goneAnchors),
      summary: trace.summary
        .replace(/Development code: [A-Z0-9-]+/giu, "Development code: [redacted]")
        .replace(/openbot-e2e-[a-f0-9-]+@example\.test/gu, "[test email]"),
    });
  }
}

const claudeHome = process.env.OPENBOT_E2E_CLAUDE_HOME;

export default {
  targets: [{ name: "web", engine: web(), app: { identity: "openbot-web-client", url } }],
  ...(claudeHome
    ? {
        cache: {
          store: new RecordingStore({
            directory: fileURLToPath(new URL(".e2e/cache/", import.meta.url)),
            maxBytes: MAX_CACHE_WIRE_BYTES,
            writable: true,
          }),
        },
      }
    : {}),
  workers: 1,
  timeout: 180_000,
  actionTimeout: 60_000,
  assertionTimeout: 30_000,
  agents: {
    default: {
      executor: claudeHome ? claudeCode({ model: "haiku", env: { HOME: claudeHome } }) : replayOnly,
    },
  },
} satisfies E2EConfig;
