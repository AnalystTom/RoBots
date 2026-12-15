import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect } from "effect";
import { type VoiceModelFile, VoiceModelService } from "../src/main/voice-model-service";

const logger = createOpenBotLogger("voice-model-download-e2e");
const MODEL_ID = "parakeet-tdt-0.6b-v3";
const REPORT_DIRECTORY = resolve(".openbot-build/voice-model-download-e2e");
const REPORT_PATH = join(REPORT_DIRECTORY, "report.json");
const RESERVE_BYTES = 134_217_728;

const ENCODER = Buffer.alloc(4_096, 7);
const TOKENS = Buffer.from("a 0\nb 1\n");
const CONTENTS = new Map<string, Buffer>([
  ["encoder.onnx", ENCODER],
  ["tokens.txt", TOKENS],
]);
const TOTAL_BYTES = ENCODER.byteLength + TOKENS.byteLength;
const PARTIAL_BYTES = 1_024;

const NO_SPACE = () => sourceText("error.voice.downloadDiskSpace");
const NO_ACCESS = () => sourceText("error.voice.downloadNoAccess");
const DAMAGED = () => sourceText("error.voice.downloadDamaged");

type ServeMode = "ok" | "truncate" | "corrupt" | "hold";

interface ModelServer {
  readonly baseUrl: string;
  readonly requests: string[];
  readonly held: Promise<void>;
  setMode(mode: ServeMode): void;
  close(): Promise<void>;
}

interface CaseContext {
  readonly root: string;
  readonly cleanups: Array<() => Promise<unknown>>;
}

interface CaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

const results: CaseResult[] = [];

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function modelFiles(baseUrl: string): VoiceModelFile[] {
  return [...CONTENTS].map(([name, bytes]) => ({
    name,
    url: `${baseUrl}/${name}`,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
  }));
}

async function startModelServer(): Promise<ModelServer> {
  const requests: string[] = [];
  let mode: ServeMode = "ok";
  let markHeld: () => void = () => undefined;
  const held = new Promise<void>((resolveHeld) => {
    markHeld = resolveHeld;
  });
  const server = createServer((request, response) => {
    const name = decodeURIComponent((request.url ?? "").slice(1));
    requests.push(name);
    const bytes = CONTENTS.get(name);
    if (bytes === undefined) {
      response.statusCode = 404;
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes.byteLength });
    if (mode === "ok") {
      response.end(bytes);
      return;
    }
    if (mode === "corrupt") {
      const altered = Buffer.from(bytes);
      altered[0] = (altered[0] ?? 0) ^ 0xff;
      response.end(altered);
      return;
    }
    const half = bytes.subarray(0, Math.floor(bytes.byteLength / 2));
    response.write(half, () => {
      if (mode === "truncate") response.destroy();
      else markHeld();
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("model server has no TCP address");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    held,
    setMode(next) {
      mode = next;
    },
    close: () =>
      new Promise<void>((resolveClose) => {
        server.closeAllConnections();
        server.close(() => resolveClose());
      }),
  };
}

async function bytesUnder(path: string): Promise<number> {
  if (!existsSync(path)) return 0;
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    total += entry.isDirectory() ? await bytesUnder(child) : (await stat(child)).size;
  }
  return total;
}

function fakeDisk(root: string, capacityBytes: number): (directory: string) => Promise<number> {
  return async () => capacityBytes - (await bytesUnder(root));
}

function createService(
  directory: string,
  files: readonly VoiceModelFile[],
  availableBytes: (directory: string) => Promise<number>,
  context: CaseContext,
): VoiceModelService<typeof MODEL_ID> {
  const service = new VoiceModelService({ modelId: MODEL_ID, directory, files, availableBytes });
  context.cleanups.push(() => Effect.runPromise(service.shutdown()));
  return service;
}

async function trackServer(context: CaseContext): Promise<ModelServer> {
  const server = await startModelServer();
  context.cleanups.push(() => server.close());
  return server;
}

function partialFiles(directory: string): Promise<string[]> {
  return readdir(directory).then((names) => names.filter((name) => name.endsWith(".part")));
}

async function runCase(id: string, name: string, body: (context: CaseContext) => Promise<string>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "openbot-voice-download-e2e-"));
  const context: CaseContext = { root, cleanups: [] };
  try {
    results.push({ id, name, passed: true, detail: await body(context) });
  } catch (error) {
    results.push({ id, name, passed: false, detail: error instanceof Error ? error.message : String(error) });
  } finally {
    for (const cleanup of context.cleanups.reverse()) await cleanup().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}

await runCase(
  "1-exact-headroom",
  "Downloads and verifies when free space is needed bytes plus reserve",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    const status = await Effect.runPromise(service.prepare());
    strictEqual(status.phase, "ready");
    deepStrictEqual(server.requests, [...CONTENTS.keys()]);
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(directory, name)), bytes);
    strictEqual((await stat(join(directory, "encoder.onnx"))).mode & 0o777, 0o600);
    strictEqual((await stat(directory)).mode & 0o777, 0o700);
    return `ready, ${server.requests.length} files fetched, sha256 and size verified, modes 0600/0700`;
  },
);

await runCase(
  "2-one-byte-short",
  "Refuses one byte below needed plus reserve, with no request and no files",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES - 1),
      ctx,
    );
    const status = await Effect.runPromise(service.prepare());
    strictEqual(status.phase, "error");
    strictEqual(status.message, NO_SPACE());
    deepStrictEqual(server.requests, []);
    deepStrictEqual(await readdir(directory), []);
    return `refused with the disk-space message, 0 requests, ${(await readdir(directory)).length} files left`;
  },
);

await runCase(
  "3-missing-only-and-stale-partial",
  "Counts only missing files and removes a stale partial first",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, "encoder.onnx"), ENCODER);
    await writeFile(join(directory, "tokens.txt.part"), Buffer.alloc(PARTIAL_BYTES));
    const service = createService(
      directory,
      modelFiles(server.baseUrl),
      fakeDisk(ctx.root, ENCODER.byteLength + TOKENS.byteLength + RESERVE_BYTES),
      ctx,
    );
    const status = await Effect.runPromise(service.prepare());
    strictEqual(status.phase, "ready");
    deepStrictEqual(server.requests, ["tokens.txt"]);
    deepStrictEqual((await readdir(directory)).sort(), ["encoder.onnx", "tokens.txt"]);
    return "ready; only tokens.txt fetched; the 1024-byte stale .part was removed before the check";
  },
);

await runCase("4-concurrent-services", "Two services starting together share one headroom", async (ctx) => {
  const server = await trackServer(ctx);
  const capacity = TOTAL_BYTES + RESERVE_BYTES;
  const dictation = createService(
    join(ctx.root, "dictation"),
    modelFiles(server.baseUrl),
    fakeDisk(ctx.root, capacity),
    ctx,
  );
  const speech = createService(join(ctx.root, "speech"), modelFiles(server.baseUrl), fakeDisk(ctx.root, capacity), ctx);
  const [first, second] = await Promise.all([
    Effect.runPromise(dictation.prepare()),
    Effect.runPromise(speech.prepare()),
  ]);
  const phases = [first.phase, second.phase].sort();
  deepStrictEqual(phases, ["error", "ready"]);
  const refused = first.phase === "error" ? first : second;
  strictEqual(refused.message, NO_SPACE());
  strictEqual(server.requests.length, CONTENTS.size);
  const used = await bytesUnder(ctx.root);
  ok(used <= TOTAL_BYTES, `admitted ${used} bytes, headroom allows ${TOTAL_BYTES}`);
  return `one ready, one refused with the disk-space message; ${used} bytes written, headroom ${TOTAL_BYTES}`;
});

await runCase("5a-release-after-cancel", "Releases the reservation after cancellation; retry succeeds", async (ctx) => {
  const server = await trackServer(ctx);
  const directory = join(ctx.root, "model");
  const service = createService(
    directory,
    modelFiles(server.baseUrl),
    fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
    ctx,
  );
  server.setMode("hold");
  const pending = Effect.runPromise(service.prepare());
  await server.held;
  const cancelled = await Effect.runPromise(service.cancel());
  strictEqual(cancelled.phase, "missing");
  await pending;
  deepStrictEqual(await partialFiles(directory), []);
  server.setMode("ok");
  const retried = await Effect.runPromise(service.prepare());
  strictEqual(retried.phase, "ready");
  return "cancelled at a half-written file, no .part left, retry ready on the same exact headroom";
});

await runCase(
  "5b-release-after-body-failure",
  "Releases the reservation after a server error mid-body; retry succeeds",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    server.setMode("truncate");
    const failed = await Effect.runPromise(service.prepare());
    strictEqual(failed.phase, "error");
    deepStrictEqual(await partialFiles(directory), []);
    server.setMode("ok");
    strictEqual((await Effect.runPromise(service.prepare())).phase, "ready");
    return `failed mid-body (${failed.message}), no .part left, retry ready on the same exact headroom`;
  },
);

await runCase(
  "5c-release-after-integrity-failure",
  "Releases the reservation after a checksum failure; retry succeeds",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    server.setMode("corrupt");
    const failed = await Effect.runPromise(service.prepare());
    strictEqual(failed.message, DAMAGED());
    deepStrictEqual(await partialFiles(directory), []);
    server.setMode("ok");
    strictEqual((await Effect.runPromise(service.prepare())).phase, "ready");
    return "checksum mismatch rejected with the damaged message, no .part left, retry ready";
  },
);

await runCase("6-statfs-unavailable", "Downloads when the free disk space cannot be read", async (ctx) => {
  const server = await trackServer(ctx);
  const service = createService(
    join(ctx.root, "model"),
    modelFiles(server.baseUrl),
    async () => {
      throw Object.assign(new Error("statfs is not supported"), { code: "ENOSYS" });
    },
    ctx,
  );
  strictEqual((await Effect.runPromise(service.prepare())).phase, "ready");
  strictEqual(server.requests.length, CONTENTS.size);
  return "ready after statfs failure; both files fetched";
});

await runCase(
  "7-read-only-folder",
  "Read-only model folder gives the no-access message (non-root only)",
  async (ctx) => {
    if (process.getuid?.() === 0) throw new Error("this case needs a non-root user; run the script as a normal user");
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    ctx.cleanups.push(() => chmod(directory, 0o700));
    await chmod(directory, 0o500);
    const service = createService(directory, modelFiles(server.baseUrl), async () => Number.POSITIVE_INFINITY, ctx);
    const status = await Effect.runPromise(service.prepare());
    strictEqual(status.phase, "error");
    strictEqual(status.message, NO_ACCESS());
    return "read-only folder (0500) refused with the no-access message, not the try-again message";
  },
);

const report = {
  finishedAt: new Date().toISOString(),
  uid: process.getuid?.() ?? null,
  passed: results.every((result) => result.passed),
  cases: results,
};
await mkdir(REPORT_DIRECTORY, { recursive: true });
await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
for (const result of results) logger.info(`${result.passed ? "PASS" : "FAIL"} ${result.id}: ${result.detail}`);
logger.info(`report: ${REPORT_PATH}`);
if (!report.passed) process.exitCode = 1;
