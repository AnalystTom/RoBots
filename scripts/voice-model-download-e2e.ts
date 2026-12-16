import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect } from "effect";
import { type DownloadedModelStatus, type VoiceModelFile, VoiceModelService } from "../src/main/voice-model-service";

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
const DOWNLOAD_FAILED = () => sourceText("error.voice.downloadFailed");

type Script = "ok" | "truncate" | "corrupt" | "hold" | "hold-truncate" | "hold-corrupt";

interface RequestRecord {
  readonly owner: string;
  readonly name: string;
  readonly startSeq: number;
  endSeq: number | null;
}

interface HeldResponse {
  readonly response: ServerResponse;
  readonly rest: Buffer;
  readonly script: Script;
}

interface ModelServer {
  readonly baseUrl: string;
  readonly records: RequestRecord[];
  script(scripts: readonly Script[]): void;
  waitForHolds(count: number): Promise<void>;
  waitForClosed(owner: string): Promise<void>;
  releaseHolds(): void;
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
let sequence = 0;

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function modelFiles(baseUrl: string, owner: string): VoiceModelFile[] {
  return [...CONTENTS].map(([name, bytes]) => ({
    name,
    url: `${baseUrl}/${owner}/${name}`,
    bytes: bytes.byteLength,
    sha256: sha256(bytes),
  }));
}

function corrupted(bytes: Buffer): Buffer {
  const altered = Buffer.from(bytes);
  altered[0] = (altered[0] ?? 0) ^ 0xff;
  return altered;
}

async function startModelServer(): Promise<ModelServer> {
  const records: RequestRecord[] = [];
  const queued: Script[] = [];
  const held: HeldResponse[] = [];
  let heldCount = 0;
  const holdWaiters: Array<{ count: number; resolve: () => void }> = [];
  const closeWaiters: Array<{ owner: string; resolve: () => void }> = [];
  const isClosed = (owner: string) => records.some((record) => record.owner === owner && record.endSeq !== null);
  const server = createServer((request, response) => {
    const [owner = "", name = ""] = decodeURIComponent((request.url ?? "").slice(1)).split("/");
    const record: RequestRecord = { owner, name, startSeq: ++sequence, endSeq: null };
    records.push(record);
    const finish = () => {
      record.endSeq ??= ++sequence;
      for (const waiter of closeWaiters.splice(0)) {
        if (isClosed(waiter.owner)) waiter.resolve();
        else closeWaiters.push(waiter);
      }
    };
    response.on("finish", finish);
    response.on("close", finish);
    const bytes = CONTENTS.get(name);
    if (bytes === undefined) {
      response.statusCode = 404;
      response.end();
      return;
    }
    const script = queued.shift() ?? "ok";
    response.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes.byteLength });
    if (script === "ok") {
      response.end(bytes);
      return;
    }
    if (script === "corrupt") {
      response.end(corrupted(bytes));
      return;
    }
    if (script === "truncate") {
      response.write(bytes.subarray(0, Math.floor(bytes.byteLength / 2)), () => response.destroy());
      return;
    }
    const half = Math.floor(bytes.byteLength / 2);
    response.write(bytes.subarray(0, half), () => {
      held.push({ response, rest: bytes.subarray(half), script });
      heldCount += 1;
      for (const waiter of holdWaiters.splice(0)) {
        if (waiter.count <= heldCount) waiter.resolve();
        else holdWaiters.push(waiter);
      }
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("model server has no TCP address");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    records,
    script(scripts) {
      queued.push(...scripts);
    },
    waitForHolds(count) {
      return settledWithin(
        new Promise<void>((resolveWait) => {
          if (heldCount >= count) resolveWait();
          else holdWaiters.push({ count, resolve: resolveWait });
        }),
        `${count} held request(s)`,
      );
    },
    waitForClosed(owner) {
      return new Promise<void>((resolveWait) => {
        if (isClosed(owner)) resolveWait();
        else closeWaiters.push({ owner, resolve: resolveWait });
      });
    },
    releaseHolds() {
      for (const { response, rest, script } of held.splice(0)) {
        if (script === "hold") response.end(rest);
        else if (script === "hold-corrupt") response.end(corrupted(rest));
        else response.destroy();
      }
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

function ownerRecords(server: ModelServer, owner: string): RequestRecord[] {
  return server.records.filter((record) => record.owner === owner);
}

function assertNoCrossOwnerOverlap(server: ModelServer): void {
  for (const a of server.records) {
    ok(a.endSeq !== null, `request ${a.owner}/${a.name} never finished`);
    for (const b of server.records) {
      if (a.owner === b.owner) continue;
      ok(b.endSeq !== null, `request ${b.owner}/${b.name} never finished`);
      ok(
        a.endSeq < b.startSeq || b.endSeq < a.startSeq,
        `requests ${a.owner}/${a.name} and ${b.owner}/${b.name} overlap`,
      );
    }
  }
}

async function transportClosed(server: ModelServer, owner: string): Promise<void> {
  await settledWithin(server.waitForClosed(owner), `the ${owner} transport close`);
}

function waitForPhase(service: VoiceModelService<typeof MODEL_ID>, phase: string): Promise<void> {
  return settledWithin(
    new Promise<void>((resolveWait) => {
      const listener = (status: { readonly phase: string }) => {
        if (status.phase !== phase) return;
        service.off("status", listener);
        resolveWait();
      };
      service.on("status", listener);
    }),
    `the ${phase} status`,
  );
}

function runServiceWithin<T, E>(effect: Effect.Effect<T, E>, label: string): Promise<T> {
  return settledWithin(Effect.runPromise(effect), label);
}

function settledWithin<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not settle in time`)), 20_000);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

async function waitForFile(path: string): Promise<void> {
  for (let attempt = 0; attempt < 4000 && !existsSync(path); attempt += 1)
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 5));
  ok(existsSync(path), `the partial file ${path} never appeared`);
}

function partialNames(directory: string): Promise<string[]> {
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
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    strictEqual((await runServiceWithin(service.prepare(), "service.prepare()")).phase, "ready");
    deepStrictEqual(
      ownerRecords(server, "model").map((record) => record.name),
      [...CONTENTS.keys()],
    );
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(directory, name)), bytes);
    strictEqual((await stat(join(directory, "encoder.onnx"))).mode & 0o777, 0o600);
    strictEqual((await stat(directory)).mode & 0o777, 0o700);
    return "ready at exactly needed + 134217728 bytes free; sha256 and size verified; modes 0600/0700";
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
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES - 1),
      ctx,
    );
    const status = await runServiceWithin(service.prepare(), "service.prepare()");
    strictEqual(status.phase, "error");
    strictEqual(status.message, NO_SPACE());
    deepStrictEqual(server.records, []);
    deepStrictEqual(await readdir(directory), []);
    return "refused at needed + 134217727 bytes with the disk-space message; 0 requests; no files";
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
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, ENCODER.byteLength + TOKENS.byteLength + RESERVE_BYTES),
      ctx,
    );
    strictEqual((await runServiceWithin(service.prepare(), "service.prepare()")).phase, "ready");
    deepStrictEqual(
      ownerRecords(server, "model").map((record) => record.name),
      ["tokens.txt"],
    );
    deepStrictEqual((await readdir(directory)).sort(), ["encoder.onnx", "tokens.txt"]);
    return "ready; only tokens.txt fetched; the 1024-byte stale .part was removed before the check";
  },
);

await runCase(
  "3b-invalid-file-removed-before-check",
  "A complete but corrupt missing file is removed before the free-space check, so exact headroom is enough",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, "encoder.onnx"), corrupted(ENCODER));
    await writeFile(join(directory, "tokens.txt"), TOKENS);
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    strictEqual((await runServiceWithin(service.prepare(), "service.prepare()")).phase, "ready");
    deepStrictEqual(
      ownerRecords(server, "model").map((record) => record.name),
      ["encoder.onnx"],
    );
    deepStrictEqual(await readFile(join(directory, "encoder.onnx")), ENCODER);
    deepStrictEqual(await readFile(join(directory, "tokens.txt")), TOKENS);
    return "corrupt encoder.onnx removed before the check; ready at exact headroom; one request; bytes match";
  },
);

await runCase(
  "4a-concurrent-both-fit",
  "Two services start together; the second samples after the first and both fit",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = TOTAL_BYTES + RESERVE_BYTES + TOTAL_BYTES;
    const dictation = createService(
      join(ctx.root, "dictation"),
      modelFiles(server.baseUrl, "dictation"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const speech = createService(
      join(ctx.root, "speech"),
      modelFiles(server.baseUrl, "speech"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const [first, second] = await Promise.all([
      runServiceWithin(dictation.prepare(), "dictation.prepare()"),
      runServiceWithin(speech.prepare(), "speech.prepare()"),
    ]);
    deepStrictEqual([first.phase, second.phase], ["ready", "ready"]);
    assertNoCrossOwnerOverlap(server);
    strictEqual(await bytesUnder(ctx.root), 2 * TOTAL_BYTES);
    return "both ready; no request of one overlaps the other; 2 models written at 2T+R capacity";
  },
);

await runCase(
  "4b-concurrent-second-short",
  "Second service refused after the first, on a fresh sample, with no request",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = TOTAL_BYTES + RESERVE_BYTES + TOTAL_BYTES - 1;
    const dictation = createService(
      join(ctx.root, "dictation"),
      modelFiles(server.baseUrl, "dictation"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const speech = createService(
      join(ctx.root, "speech"),
      modelFiles(server.baseUrl, "speech"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const [first, second] = await Promise.all([
      runServiceWithin(dictation.prepare(), "dictation.prepare()"),
      runServiceWithin(speech.prepare(), "speech.prepare()"),
    ]);
    const refused = first.phase === "error" ? first : second;
    const admitted = first.phase === "error" ? second : first;
    strictEqual(admitted.phase, "ready");
    strictEqual(refused.message, NO_SPACE());
    strictEqual(ownerRecords(server, first.phase === "error" ? "dictation" : "speech").length, 0);
    assertNoCrossOwnerOverlap(server);
    return "one ready; the other refused with the disk-space message after the first wrote T; no overlap";
  },
);

await runCase(
  "5-waiting-cancel",
  "Cancelling a queued service stops it without a request and frees the lock",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 3 * (TOTAL_BYTES + RESERVE_BYTES);
    const first = createService(
      join(ctx.root, "first"),
      modelFiles(server.baseUrl, "first"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const waiting = createService(
      join(ctx.root, "waiting"),
      modelFiles(server.baseUrl, "waiting"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const later = createService(
      join(ctx.root, "later"),
      modelFiles(server.baseUrl, "later"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold"]);
    const firstPending = Effect.runPromise(first.prepare());
    await server.waitForHolds(1);
    const waitingQueued = waitForPhase(waiting, "downloading");
    const waitingPending = Effect.runPromise(waiting.prepare());
    await waitingQueued;
    const cancelled = await settledWithin(Effect.runPromise(waiting.cancel()), "cancel of the queued download");
    strictEqual(cancelled.phase, "missing");
    strictEqual((await settledWithin(waitingPending, "queued prepare")).phase, "missing");
    deepStrictEqual(ownerRecords(server, "waiting"), []);
    server.releaseHolds();
    strictEqual((await settledWithin(firstPending, "first download")).phase, "ready");
    deepStrictEqual(ownerRecords(server, "waiting"), []);
    deepStrictEqual(await readdir(join(ctx.root, "waiting")).catch(() => []), []);
    strictEqual((await settledWithin(Effect.runPromise(later.prepare()), "later prepare")).phase, "ready");
    return "queued service cancelled and settled while the first download was held; 0 requests and 0 files; a later download proceeded";
  },
);

await runCase(
  "5e-immediate-retry-while-held",
  "Retry after a cancelled queued download queues again and runs once after release",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 3 * (TOTAL_BYTES + RESERVE_BYTES);
    const first = createService(
      join(ctx.root, "first"),
      modelFiles(server.baseUrl, "first"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const waiting = createService(
      join(ctx.root, "waiting"),
      modelFiles(server.baseUrl, "waiting"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold"]);
    const firstPending = Effect.runPromise(first.prepare());
    await server.waitForHolds(1);
    const queuedOnce = waitForPhase(waiting, "downloading");
    const cancelledPending = Effect.runPromise(waiting.prepare());
    await queuedOnce;
    strictEqual(
      (await settledWithin(Effect.runPromise(waiting.cancel()), "cancel of the queued download")).phase,
      "missing",
    );
    strictEqual((await settledWithin(cancelledPending, "queued prepare")).phase, "missing");
    const retryQueued = waitForPhase(waiting, "downloading");
    const retryPending = Effect.runPromise(waiting.prepare());
    await retryQueued;
    deepStrictEqual(ownerRecords(server, "waiting"), []);
    server.releaseHolds();
    strictEqual((await settledWithin(firstPending, "first download")).phase, "ready");
    strictEqual((await settledWithin(retryPending, "retry prepare")).phase, "ready");
    deepStrictEqual(
      ownerRecords(server, "waiting").map((record) => record.name),
      [...CONTENTS.keys()],
    );
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(ctx.root, "waiting", name)), bytes);
    deepStrictEqual(await partialNames(join(ctx.root, "waiting")), []);
    return "retry queued after the cancel and ran once after release: one request per file, verified";
  },
);

await runCase(
  "5f-shutdown-during-hold",
  "Shutting down a queued service settles while the first download is held and leaks no permit",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 3 * (TOTAL_BYTES + RESERVE_BYTES);
    const first = createService(
      join(ctx.root, "first"),
      modelFiles(server.baseUrl, "first"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const waiting = createService(
      join(ctx.root, "waiting"),
      modelFiles(server.baseUrl, "waiting"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const third = createService(
      join(ctx.root, "third"),
      modelFiles(server.baseUrl, "third"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold"]);
    const firstPending = Effect.runPromise(first.prepare());
    await server.waitForHolds(1);
    const queued = waitForPhase(waiting, "downloading");
    const waitingPending = Effect.runPromise(waiting.prepare());
    await queued;
    await settledWithin(Effect.runPromise(waiting.shutdown()), "shutdown of the queued service");
    strictEqual((await settledWithin(waitingPending, "queued prepare")).phase, "error");
    strictEqual((await runServiceWithin(first.getStatus(), "first.getStatus()")).phase, "downloading");
    deepStrictEqual(ownerRecords(server, "waiting"), []);
    server.releaseHolds();
    strictEqual((await settledWithin(firstPending, "first download")).phase, "ready");
    strictEqual((await settledWithin(Effect.runPromise(third.prepare()), "third prepare")).phase, "ready");
    return "queued service shut down and settled while held; 0 requests; third download proceeded after release";
  },
);

await runCase(
  "5g-retries-during-cancel-coalesce",
  "Retries that arrive while a cancel is in progress share one fresh download after the cancelled attempt exits",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    server.script(["hold"]);
    const firstPending = Effect.runPromise(service.prepare());
    await server.waitForHolds(1);
    const cancelPending = Effect.runPromise(service.cancel());
    const retryA = Effect.runPromise(service.prepare());
    const retryB = Effect.runPromise(service.prepare());
    strictEqual((await settledWithin(cancelPending, "cancel of the running download")).phase, "missing");
    await transportClosed(server, "model");
    deepStrictEqual(await partialNames(directory), []);
    const [statusA, statusB] = await Promise.all([
      settledWithin(retryA, "first retry during cancel"),
      settledWithin(retryB, "second retry during cancel"),
    ]);
    strictEqual(statusA.phase, "ready");
    strictEqual(statusB.phase, "ready");
    strictEqual((await settledWithin(firstPending, "cancelled first prepare")).phase, "missing");
    const records = ownerRecords(server, "model");
    strictEqual(records.length, 1 + CONTENTS.size);
    const [cancelledRecord, ...freshRecords] = records;
    ok(cancelledRecord !== undefined && typeof cancelledRecord.endSeq === "number");
    for (const record of freshRecords)
      ok(cancelledRecord.endSeq < record.startSeq, "a fresh request overlapped the cancelled one");
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(directory, name)), bytes);
    return "two retries during the cancel shared one fresh download: 1 cancelled + one request per file; verified";
  },
);

await runCase(
  "5h-shutdown-with-pending-retry",
  "Shutdown during a cancel makes a pending retry return the stopped status and start no request",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    server.script(["hold"]);
    const firstPending = Effect.runPromise(service.prepare());
    await server.waitForHolds(1);
    const cancelPending = Effect.runPromise(service.cancel());
    const retry = Effect.runPromise(service.prepare());
    await settledWithin(Effect.runPromise(service.shutdown()), "shutdown during the cancel");
    await settledWithin(cancelPending, "cancel of the running download");
    const retryStatus = await settledWithin(retry, "pending retry");
    strictEqual(retryStatus.phase, "error");
    strictEqual(retryStatus.message, sourceText("error.voice.downloadStopped"));
    strictEqual((await settledWithin(firstPending, "cancelled first prepare")).phase, "missing");
    strictEqual(ownerRecords(server, "model").length, 1);
    deepStrictEqual(await partialNames(directory), []);
    const later = createService(
      join(ctx.root, "later"),
      modelFiles(server.baseUrl, "later"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    strictEqual((await settledWithin(Effect.runPromise(later.prepare()), "download after shutdown")).phase, "ready");
    return "pending retry returned the stopped status; 0 new requests; no .part; a later service proceeded";
  },
);

await runCase(
  "5a-cancel-while-downloading",
  "Cancelling a running download releases the lock; retry succeeds",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    server.script(["hold"]);
    const pending = Effect.runPromise(service.prepare());
    await server.waitForHolds(1);
    strictEqual(
      (await settledWithin(Effect.runPromise(service.cancel()), "cancel of the running download")).phase,
      "missing",
    );
    await transportClosed(server, "model");
    deepStrictEqual(await partialNames(directory), []);
    await settledWithin(pending, "held download");
    strictEqual((await settledWithin(Effect.runPromise(service.prepare()), "prepare after release")).phase, "ready");
    return "cancelled at a half-written file; no .part left; retry ready on the same exact headroom";
  },
);

await runCase(
  "5b-release-after-body-failure",
  "A server error mid-body releases the lock; the next download proceeds; retry succeeds",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 3 * (TOTAL_BYTES + RESERVE_BYTES);
    const failing = createService(
      join(ctx.root, "failing"),
      modelFiles(server.baseUrl, "failing"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const next = createService(
      join(ctx.root, "next"),
      modelFiles(server.baseUrl, "next"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold-truncate"]);
    const failedPending = Effect.runPromise(failing.prepare());
    await server.waitForHolds(1);
    const nextQueued = waitForPhase(next, "downloading");
    const nextPending = Effect.runPromise(next.prepare());
    await nextQueued;
    server.releaseHolds();
    const failed = await settledWithin(failedPending, "failing prepare");
    strictEqual(failed.phase, "error");
    deepStrictEqual(await partialNames(join(ctx.root, "failing")), []);
    strictEqual((await settledWithin(nextPending, "next prepare")).phase, "ready");
    strictEqual((await settledWithin(Effect.runPromise(failing.prepare()), "failing retry")).phase, "ready");
    assertNoCrossOwnerOverlap(server);
    return `failed mid-body (${failed.phase}); next proceeded after release; retry ready; no request overlap`;
  },
);

await runCase(
  "5c-release-after-integrity-failure",
  "A checksum failure releases the lock; the next download proceeds; retry succeeds",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 3 * (TOTAL_BYTES + RESERVE_BYTES);
    const failing = createService(
      join(ctx.root, "failing"),
      modelFiles(server.baseUrl, "failing"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    const next = createService(
      join(ctx.root, "next"),
      modelFiles(server.baseUrl, "next"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold-corrupt"]);
    const failedPending = Effect.runPromise(failing.prepare());
    await server.waitForHolds(1);
    const nextQueued = waitForPhase(next, "downloading");
    const nextPending = Effect.runPromise(next.prepare());
    await nextQueued;
    server.releaseHolds();
    const failed = await settledWithin(failedPending, "failing prepare");
    strictEqual(failed.message, DAMAGED());
    deepStrictEqual(await partialNames(join(ctx.root, "failing")), []);
    strictEqual((await settledWithin(nextPending, "next prepare")).phase, "ready");
    strictEqual((await settledWithin(Effect.runPromise(failing.prepare()), "failing retry")).phase, "ready");
    return "checksum mismatch rejected with the damaged message; next proceeded; retry ready";
  },
);

await runCase(
  "5d-restart-from-cache",
  "A new instance over a verified folder is ready without the lock or a request",
  async (ctx) => {
    const server = await trackServer(ctx);
    const capacity = 2 * (TOTAL_BYTES + RESERVE_BYTES);
    const directory = join(ctx.root, "model");
    const first = createService(directory, modelFiles(server.baseUrl, "model"), fakeDisk(ctx.root, capacity), ctx);
    strictEqual((await runServiceWithin(first.prepare(), "first.prepare()")).phase, "ready");
    const requestsBefore = server.records.length;
    const busy = createService(
      join(ctx.root, "busy"),
      modelFiles(server.baseUrl, "busy"),
      fakeDisk(ctx.root, capacity),
      ctx,
    );
    server.script(["hold"]);
    const busyPending = Effect.runPromise(busy.prepare());
    await server.waitForHolds(1);
    const restarted = createService(directory, modelFiles(server.baseUrl, "model"), fakeDisk(ctx.root, capacity), ctx);
    strictEqual((await settledWithin(Effect.runPromise(restarted.prepare()), "restarted prepare")).phase, "ready");
    server.releaseHolds();
    strictEqual((await settledWithin(busyPending, "busy download")).phase, "ready");
    strictEqual(server.records.filter((record) => record.owner === "model").length, requestsBefore);
    return "restarted instance ready while another download held the lock; 0 requests for the cached model";
  },
);

await runCase(
  "5i-cancel-during-last-file-transfer",
  "A cancel during the last file's transfer still reports ready: the file commits inside the same body",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const files = modelFiles(server.baseUrl, "model");
    const lastFile = files[files.length - 1];
    ok(lastFile !== undefined);
    const lastBytes = CONTENTS.get(lastFile.name);
    ok(lastBytes !== undefined);
    let cancelPending: Promise<DownloadedModelStatus<typeof MODEL_ID>> | undefined;
    const service: VoiceModelService<typeof MODEL_ID> = new VoiceModelService({
      modelId: MODEL_ID,
      directory,
      files,
      availableBytes: fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      fetch: (input, init) => {
        if (String(input) !== lastFile.url) return fetch(input, init);
        let sent = false;
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!sent) {
              sent = true;
              controller.enqueue(new Uint8Array(lastBytes));
              return;
            }
            cancelPending = Effect.runPromise(service.cancel());
            controller.close();
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      },
    });
    ctx.cleanups.push(() => Effect.runPromise(service.shutdown()));
    const status = await settledWithin(
      Effect.runPromise(service.prepare()),
      "prepare cancelled during the last transfer",
    );
    ok(cancelPending !== undefined, "the cancel was not issued during the last file transfer");
    strictEqual((await settledWithin(cancelPending, "cancel during the last file transfer")).phase, "ready");
    strictEqual(status.phase, "ready");
    strictEqual(status.message, null);
    deepStrictEqual(await partialNames(directory), []);
    return "cancel during the last file transfer: cancel and prepare report ready; file committed; no .part";
  },
);

await runCase(
  "5j-folder-locked-during-failed-download",
  "A failed download whose partial cannot be removed keeps the error status; the retry clears the partial and is ready",
  async (ctx) => {
    if (process.getuid?.() === 0) throw new Error("this case needs a non-root user; run the script as a normal user");
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    ctx.cleanups.push(() => chmod(directory, 0o700));
    server.script(["hold-truncate"]);
    const pending = Effect.runPromise(service.prepare());
    await server.waitForHolds(1);
    const partial = join(directory, "encoder.onnx.part");
    await waitForFile(partial);
    await chmod(directory, 0o500);
    server.releaseHolds();
    const failed = await settledWithin(pending, "failing prepare with a locked folder");
    strictEqual(failed.phase, "error");
    strictEqual(failed.message, sourceText("error.voice.downloadUnreachable"));
    deepStrictEqual(await partialNames(directory), ["encoder.onnx.part"]);
    await chmod(directory, 0o700);
    strictEqual((await settledWithin(Effect.runPromise(service.prepare()), "retry after unlock")).phase, "ready");
    deepStrictEqual(await partialNames(directory), []);
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(directory, name)), bytes);
    return "truncated body (connection reset) with the folder locked: error status with the unreachable message; partial kept; retry removed it and was ready";
  },
);

await runCase(
  "5k-close-failure-simulated",
  "A simulated close() failure on the destination file gives the error status with no partial; the retry is ready",
  async (ctx) => {
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    const probe = await open(join(ctx.root, "probe"), "w");
    const handlePrototype = Object.getPrototypeOf(probe) as { close: (this: unknown) => Promise<void> };
    await probe.close();
    const originalClose = handlePrototype.close;
    let fired = false;
    handlePrototype.close = function failOnce(this: unknown) {
      handlePrototype.close = originalClose;
      fired = true;
      return originalClose.call(this).then(() => {
        throw Object.assign(new Error("simulated close failure"), { code: "EIO" });
      });
    };
    ctx.cleanups.push(async () => {
      handlePrototype.close = originalClose;
    });
    const failed = await settledWithin(Effect.runPromise(service.prepare()), "prepare with a failing close");
    strictEqual(fired, true);
    strictEqual(failed.phase, "error");
    strictEqual(failed.message, DOWNLOAD_FAILED());
    deepStrictEqual(await partialNames(directory), []);
    strictEqual(
      (await settledWithin(Effect.runPromise(service.prepare()), "retry after close failure")).phase,
      "ready",
    );
    for (const [name, bytes] of CONTENTS) deepStrictEqual(await readFile(join(directory, name)), bytes);
    return "simulated close() failure: error status with the download-failed message; no partial; retry ready";
  },
);

await runCase("6-statfs-unavailable", "Downloads when the free disk space cannot be read", async (ctx) => {
  const server = await trackServer(ctx);
  const service = createService(
    join(ctx.root, "model"),
    modelFiles(server.baseUrl, "model"),
    async () => {
      throw Object.assign(new Error("statfs is not supported"), { code: "ENOSYS" });
    },
    ctx,
  );
  strictEqual((await runServiceWithin(service.prepare(), "service.prepare()")).phase, "ready");
  strictEqual(ownerRecords(server, "model").length, CONTENTS.size);
  return "ready after statfs failure; both files fetched";
});

await runCase(
  "7a-socket-permission-error-is-network",
  "A socket EPERM under a failed fetch shows the generic message, not the no-access message, and leaves no files",
  async (ctx) => {
    const directory = join(ctx.root, "model");
    const socketError = Object.assign(new Error("connect EPERM 127.0.0.1:9"), { code: "EPERM", syscall: "connect" });
    const service = new VoiceModelService({
      modelId: MODEL_ID,
      directory,
      files: modelFiles("http://127.0.0.1:9", "model"),
      fetch: async () => {
        throw new TypeError("fetch failed", { cause: socketError });
      },
      availableBytes: fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
    });
    ctx.cleanups.push(() => Effect.runPromise(service.shutdown()));
    const status = await runServiceWithin(service.prepare(), "service.prepare()");
    strictEqual(status.phase, "error");
    strictEqual(status.message, DOWNLOAD_FAILED());
    deepStrictEqual(await readdir(directory), []);
    return "socket EPERM under fetch failed: generic message, not the no-access message; no files or .part";
  },
);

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
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      async () => Number.POSITIVE_INFINITY,
      ctx,
    );
    const status = await runServiceWithin(service.prepare(), "service.prepare()");
    strictEqual(status.phase, "error");
    strictEqual(status.message, NO_ACCESS());
    return "read-only folder (0500) refused with the no-access message, not the try-again message";
  },
);

await runCase(
  "7b-unreadable-model-file",
  "A correctly sized but unreadable model file gives the no-access message on every prepare, with no request",
  async (ctx) => {
    if (process.getuid?.() === 0) throw new Error("this case needs a non-root user; run the script as a normal user");
    const server = await trackServer(ctx);
    const directory = join(ctx.root, "model");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const encoderPath = join(directory, "encoder.onnx");
    await writeFile(encoderPath, ENCODER, { mode: 0o600 });
    ctx.cleanups.push(() => chmod(encoderPath, 0o600));
    await chmod(encoderPath, 0o000);
    const service = createService(
      directory,
      modelFiles(server.baseUrl, "model"),
      fakeDisk(ctx.root, TOTAL_BYTES + RESERVE_BYTES),
      ctx,
    );
    const first = await settledWithin(Effect.runPromise(service.prepare()), "first prepare of unreadable model");
    strictEqual(first.phase, "error");
    strictEqual(first.message, NO_ACCESS());
    const second = await settledWithin(Effect.runPromise(service.prepare()), "second prepare of unreadable model");
    strictEqual(second.phase, "error");
    strictEqual(second.message, NO_ACCESS());
    strictEqual(ownerRecords(server, "model").length, 0);
    return "unreadable 4 KiB encoder (0000): both prepares return error with the no-access message; 0 requests";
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
