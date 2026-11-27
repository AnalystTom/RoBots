import { type SpawnOptions, spawn } from "node:child_process";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createDevelopmentDefaults } from "./development-secrets";
import { resolvePackageBin } from "./package-bin";

export function start(command: string, args: string[], options: SpawnOptions) {
  const child = spawn(command, args, { stdio: "inherit", ...options });
  const exit = new Promise<number>((resolveExit, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolveExit(code ?? 1));
  });
  return { child, exit };
}

export async function ready(
  url: string,
  processExit: Promise<number>,
  validate = async (response: Response) => {
    await response.arrayBuffer();
    return true;
  },
) {
  const stopPolling = new AbortController();
  const deadline = AbortSignal.timeout(180_000);
  const signal = AbortSignal.any([stopPolling.signal, deadline]);
  const poll = async () => {
    while (!signal.aborted) {
      const response = await fetch(url, { signal }).catch(() => null);
      if (response?.ok && (await validate(response))) return;
      if (response && !response.bodyUsed) await response.body?.cancel();
      await delay(250, undefined, { signal }).catch(() => undefined);
    }
    throw new Error(`Timed out waiting for ${url}.`);
  };
  try {
    await Promise.race([
      poll(),
      processExit.then((code) => {
        throw new Error(`The local service exited with status ${code} before ${url} was ready.`);
      }),
    ]);
  } finally {
    stopPolling.abort();
  }
}

export function availablePort(): number {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = listener.port;
  listener.stop();
  return port;
}

export type LocalAuthApi = {
  origin: string;
  exit: Promise<number>;
  stop: () => void;
};

export async function startLocalAuthApi(
  root: string,
  profile: string,
  env: NodeJS.ProcessEnv,
  stdio: SpawnOptions["stdio"] = "inherit",
): Promise<LocalAuthApi> {
  const apiDirectory = join(root, "apps/auth-api");
  const apiState = join(profile, "api");
  const migration = await start(
    resolvePackageBin(root, "wrangler"),
    ["d1", "migrations", "apply", "openbot-auth", "--local", "--persist-to", apiState],
    { cwd: apiDirectory, env: { ...env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "ignore", "inherit"] },
  ).exit;
  if (migration !== 0) throw new Error("Could not initialize the isolated account database.");
  process.stdout.write("Applied migrations to the local test database.\n");

  const port = availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const api = start(resolvePackageBin(root, "vite"), ["dev"], {
    cwd: apiDirectory,
    env: {
      ...env,
      ...createDevelopmentDefaults(),
      OPENBOT_API_PORT: String(port),
      OPENBOT_AUTH_API_URL: origin,
      OPENBOT_DEV_API_STATE_PATH: apiState,
      REMOTE_SIGNAL_URL: "ws://127.0.0.1:9/v1/signal",
      REMOTE_SIGNAL_HOMES: "",
      REMOTE_SIGNAL_HOME_LOCATIONS: "",
      REMOTE_SIGNAL_HOME_COUNTRIES: "",
      VITE_CONFIG_NATIVE_IGNORE_WARNING: "true",
    },
    stdio,
  });
  await ready(`${origin}/health/live`, api.exit);
  return { origin, exit: api.exit, stop: () => api.child.kill("SIGTERM") };
}
