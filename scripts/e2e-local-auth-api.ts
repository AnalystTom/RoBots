import { type SpawnOptions, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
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

function reserveLoopbackPort() {
  return Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
}

export function availablePort(): number {
  const listener = reserveLoopbackPort();
  const port = listener.port;
  listener.stop();
  return port;
}

function allocateLocalPorts(withSignal: boolean) {
  const reservations: ReturnType<typeof reserveLoopbackPort>[] = [];
  const reserve = () => {
    const listener = reserveLoopbackPort();
    reservations.push(listener);
    return listener.port;
  };
  try {
    return {
      port: reserve(),
      signalPort: withSignal ? reserve() : 9,
      signalHealthPort: withSignal ? reserve() : null,
    };
  } finally {
    for (const listener of reservations) listener.stop();
  }
}

export async function buildWebClient(root: string) {
  const build = await start(process.execPath, ["run", "build:web"], { cwd: join(root, "apps/auth-api") }).exit;
  if (build !== 0) throw new Error("Could not build the web client.");
}

export type LocalWebClient = {
  origin: string;
  exit: Promise<number>;
  stop: () => void;
};

export async function startBuiltWebClient(
  root: string,
  profile: string,
  env: NodeJS.ProcessEnv,
  stdio: SpawnOptions["stdio"] = "inherit",
): Promise<LocalWebClient> {
  const port = availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = start(
    resolvePackageBin(root, "wrangler"),
    [
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      String(availablePort()),
      "--persist-to",
      join(profile, "web-state"),
      "--show-interactive-dev-session=false",
      "--log-level",
      "error",
    ],
    {
      cwd: join(root, "apps/web"),
      env: { ...env, WRANGLER_SEND_METRICS: "false", X_LOCAL_OBSERVABILITY: "false" },
      stdio,
    },
  );
  const stop = () => server.child.kill("SIGTERM");
  try {
    await ready(`${origin}/app`, server.exit);
  } catch (error) {
    stop();
    await server.exit;
    throw error;
  }
  return { origin, exit: server.exit, stop };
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
  withSignal = false,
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

  const { port, signalPort, signalHealthPort } = allocateLocalPorts(withSignal);
  const origin = `http://127.0.0.1:${port}`;
  const defaults = createDevelopmentDefaults();
  const signal =
    signalHealthPort === null
      ? null
      : start(process.execPath, ["src/index.ts"], {
          cwd: join(root, "remote/api"),
          env: {
            ...env,
            REMOTE_SIGNAL_HOST: "127.0.0.1",
            REMOTE_SIGNAL_PORT: String(signalPort),
            REMOTE_HEALTH_PORT: String(signalHealthPort),
            REMOTE_CONTROL_PLANE_URL: origin,
            REMOTE_TLS_DISABLED: "true",
            REMOTE_TICKET_PUBLIC_JWKS: defaults.REMOTE_TICKET_PUBLIC_JWKS,
            REMOTE_AUTH_WEBHOOK_SECRET: defaults.REMOTE_AUTH_WEBHOOK_SECRET,
            REMOTE_SESSION_SECRET: randomBytes(32).toString("hex"),
            TURN_SHARED_SECRET: randomBytes(32).toString("hex"),
            TURN_HOST: "127.0.0.1",
          },
          stdio,
        });
  const api = start(resolvePackageBin(root, "vite"), ["dev"], {
    cwd: apiDirectory,
    env: {
      ...env,
      ...defaults,
      OPENBOT_API_PORT: String(port),
      OPENBOT_AUTH_API_URL: origin,
      OPENBOT_DEV_API_STATE_PATH: apiState,
      REMOTE_SIGNAL_URL: `ws://127.0.0.1:${signalPort}/v1/signal`,
      ...(withSignal ? { REMOTE_AUTH_WEBHOOK_URL: `http://127.0.0.1:${signalPort}/internal/auth-events` } : {}),
      REMOTE_SIGNAL_HOMES: "",
      REMOTE_SIGNAL_HOME_LOCATIONS: "",
      REMOTE_SIGNAL_HOME_COUNTRIES: "",
      CLOUDFLARE_CF_FETCH_ENABLED: "false",
      WRANGLER_SEND_METRICS: "false",
      VITE_CONFIG_NATIVE_IGNORE_WARNING: "true",
    },
    stdio,
  });
  const stop = () => {
    api.child.kill("SIGTERM");
    signal?.child.kill("SIGTERM");
  };
  const exit = signal ? Promise.all([api.exit, signal.exit]).then(([code]) => code) : api.exit;
  try {
    await ready(`${origin}/health/live`, api.exit);
    if (signal && signalHealthPort !== null)
      await ready(`http://127.0.0.1:${signalHealthPort}/health/ready`, signal.exit);
  } catch (error) {
    stop();
    await exit;
    throw error;
  }
  return { origin, exit, stop };
}
