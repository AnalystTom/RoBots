import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DOWNLOAD_FREE_SPACE_RESERVE_BYTES, type VoiceModelFile, VoiceModelService } from "./voice-model-service";

const contents: Record<string, Buffer> = {
  "encoder.onnx": Buffer.alloc(4_096, 7),
  "tokens.txt": Buffer.from("a 0\nb 1\n"),
};

const files: VoiceModelFile[] = Object.entries(contents).map(([name, bytes]) => ({
  name,
  url: `https://models.example.test/${name}`,
  bytes: bytes.byteLength,
  sha256: createHash("sha256").update(bytes).digest("hex"),
}));

const totalBytes = files.reduce((total, file) => total + file.bytes, 0);

let root: string;
let directory: string;
let requested: string[];
let service: VoiceModelService<"parakeet-tdt-0.6b-v3"> | null;

const fetchModel = async (input: string | URL | Request) => {
  const url = String(input);
  requested.push(url);
  const name = url.slice(url.lastIndexOf("/") + 1);
  return new Response(new Uint8Array(contents[name] ?? Buffer.alloc(0)));
};

function model(availableBytes: (directory: string) => Promise<number>): VoiceModelService<"parakeet-tdt-0.6b-v3"> {
  service = new VoiceModelService({
    modelId: "parakeet-tdt-0.6b-v3",
    directory,
    files,
    fetch: fetchModel,
    availableBytes,
  });
  return service;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "openbot-voice-model-"));
  directory = join(root, "model");
  requested = [];
  service = null;
});

afterEach(async () => {
  if (service) await Effect.runPromise(service.shutdown());
  await chmod(directory, 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

describe("VoiceModelService free disk space", () => {
  it("does not start a download that the free disk space cannot hold", async () => {
    const status = await Effect.runPromise(
      model(async () => totalBytes + DOWNLOAD_FREE_SPACE_RESERVE_BYTES - 1).prepare(),
    );

    expect(status).toMatchObject({ phase: "error", message: sourceText("error.voice.downloadDiskSpace") });
    expect(requested).toEqual([]);
    expect(await readdir(directory)).toEqual([]);
  });

  it("downloads and verifies the model when the disk has room for it and the reserve", async () => {
    const status = await Effect.runPromise(model(async () => totalBytes + DOWNLOAD_FREE_SPACE_RESERVE_BYTES).prepare());

    expect(status).toMatchObject({ phase: "ready", progress: 100, message: null });
    expect(requested).toEqual(files.map((file) => file.url));
    for (const file of files) expect(await readFile(join(directory, file.name))).toEqual(contents[file.name]);
  });

  it("counts only the files that are still missing", async () => {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "encoder.onnx"), contents["encoder.onnx"] ?? "");
    const tokens = files.find((file) => file.name === "tokens.txt");

    const status = await Effect.runPromise(
      model(async () => (tokens?.bytes ?? 0) + DOWNLOAD_FREE_SPACE_RESERVE_BYTES).prepare(),
    );

    expect(status.phase).toBe("ready");
    expect(requested).toEqual([tokens?.url]);
  });

  it("removes a partial download that a stopped app left before it checks the free disk space", async () => {
    await mkdir(directory, { recursive: true });
    const partial = join(directory, "encoder.onnx.part");
    await writeFile(partial, Buffer.alloc(1_024));

    const status = await Effect.runPromise(
      model(async () => (existsSync(partial) ? 0 : totalBytes + DOWNLOAD_FREE_SPACE_RESERVE_BYTES)).prepare(),
    );

    expect(status.phase).toBe("ready");
    expect((await readdir(directory)).sort()).toEqual(files.map((file) => file.name).sort());
  });

  it.skipIf(process.getuid?.() === 0)(
    "tells the user to give write access when the model folder is read-only",
    async () => {
      await mkdir(directory, { recursive: true, mode: 0o500 });

      const status = await Effect.runPromise(model(async () => Number.POSITIVE_INFINITY).prepare());

      expect(status).toMatchObject({ phase: "error", message: sourceText("error.voice.downloadNoAccess") });
    },
  );

  it("downloads when the free disk space cannot be read", async () => {
    const status = await Effect.runPromise(
      model(async () => {
        throw Object.assign(new Error("statfs is not supported"), { code: "ENOSYS" });
      }).prepare(),
    );

    expect(status.phase).toBe("ready");
    expect(requested).toHaveLength(files.length);
  });

  it("downloads after the user frees disk space", async () => {
    let available = 0;
    const voice = model(async () => available);
    expect((await Effect.runPromise(voice.prepare())).phase).toBe("error");

    available = totalBytes + DOWNLOAD_FREE_SPACE_RESERVE_BYTES;

    expect(await Effect.runPromise(voice.prepare())).toMatchObject({ phase: "ready", message: null });
    expect(requested).toHaveLength(files.length);
  });
});
