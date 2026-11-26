import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { developmentChildEnvironment } from "../../../scripts/development-environment";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const AUTH_API = join(ROOT, "apps/auth-api");
const WORK = join(ROOT, ".openbot-build", "robots-account-sign-in-e2e");
const REPORT = join(ROOT, ".openbot-build", "robots-account-sign-in-e2e.json");
const RUN = randomBytes(4).toString("hex");
const EMAIL_PREFIX = "robots-e2e-";
const PASSWORD = `pw-${randomBytes(12).toString("base64url")}`;
const WRONG_PASSWORD = `pw-${randomBytes(12).toString("base64url")}`;
const verified = { email: `${EMAIL_PREFIX}${RUN}-verified@example.com`, name: "Verified", emailVerified: true };
const unverified = { email: `${EMAIL_PREFIX}${RUN}-unverified@example.com`, name: "Unverified", emailVerified: false };
const emailOnly = `${EMAIL_PREFIX}${RUN}-code@example.com`;
const device = { deviceId: crypto.randomUUID(), deviceName: "RoBots e2e phone", platform: "ios" };

const sessionSchema = z.object({ sessionToken: z.string(), user: z.object({ id: z.string(), email: z.string() }) });
const userSchema = z.object({ id: z.string(), email: z.string() });
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
const methodsSchema = z.object({ robotsAccount: z.boolean() });
const countSchema = z.object({ count: z.number() });
const challengeSchema = z.object({ challengeId: z.string(), developmentCode: z.string() });

interface Step {
  step: string;
  result: "pass" | "fail";
  detail: string;
}
const steps: Step[] = [];
const children: ChildProcess[] = [];
const workerOutput: string[] = [];

function record(step: string, passed: boolean, detail: string) {
  steps.push({ step, result: passed ? "pass" : "fail", detail });
  process.stdout.write(`${passed ? "PASS" : "FAIL"} ${step} (${detail})\n`);
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return fail(new Error("No port."));
      server.close(() => done(address.port));
    });
  });
}

function start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, ready: string): Promise<void> {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  children.push(child);
  let output = "";
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`Timed out waiting for ${ready}.\n${output.slice(-2000)}`)), 180_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      workerOutput.push(chunk.toString());
      if (output.includes(ready)) {
        clearTimeout(timer);
        done();
      }
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(new Error(`${args.join(" ")} stopped with ${String(code)} before ready.\n${output.slice(-2000)}`));
    });
  });
}

function stop(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.pid === undefined) return Promise.resolve();
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  process.kill(-child.pid, "SIGTERM");
  return exited;
}

function wrangler(args: string[]) {
  const result = spawnSync(join(ROOT, "node_modules/.bin/wrangler"), args, {
    cwd: AUTH_API,
    encoding: "utf8",
    env: developmentChildEnvironment({ ...process.env, CI: "1" }, "app"),
  });
  if (result.status !== 0)
    throw new Error(`wrangler ${args[0]} failed: ${(result.stderr || result.stdout).slice(-800)}`);
  return result.stdout;
}

function clearAccounts() {
  const users = `(SELECT id FROM users WHERE email LIKE '${EMAIL_PREFIX}%@example.com')`;
  wrangler([
    "d1",
    "execute",
    "openbot-auth",
    "--local",
    "--command",
    [
      `DELETE FROM mobile_auth_sessions WHERE user_id IN ${users}`,
      `DELETE FROM auth_sessions WHERE user_id IN ${users}`,
      `DELETE FROM users WHERE email LIKE '${EMAIL_PREFIX}%@example.com'`,
    ].join("; "),
  ]);
}

async function startWorker(robotsAccountUrl: string | null): Promise<{ api: string; child: ChildProcess }> {
  const port = await freePort();
  const api = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, AUTH_EXPOSE_DEVELOPMENT_CODE: "true" };
  delete env.ROBOTS_ACCOUNT_URL;
  if (robotsAccountUrl) env.ROBOTS_ACCOUNT_URL = robotsAccountUrl;
  const ready = start(
    process.execPath,
    [join(ROOT, "scripts/run-development.ts"), "api", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    ROOT,
    env,
    api,
  );
  const child = children.at(-1);
  if (!child) throw new Error("The Worker did not start.");
  await ready;
  return { api, child };
}

async function call(api: string, path: string, init: RequestInit = {}) {
  const response = await fetch(new URL(path, api), {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const text = await response.text();
  return { status: response.status, body: text ? z.unknown().parse(JSON.parse(text)) : null };
}

const post = (api: string, path: string, body: unknown) =>
  call(api, path, { method: "POST", body: JSON.stringify(body) });
const errorCode = (body: unknown) => errorSchema.safeParse(body).data?.error.code ?? "none";

async function me(api: string, token: string) {
  const answer = await call(api, "/v1/me", { headers: { Authorization: `Bearer ${token}` } });
  return answer.status === 200 ? userSchema.parse(answer.body) : null;
}

async function emailCodeSignIn(api: string, email: string) {
  const started = await call(api, "/v1/auth/email/start", {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ email }),
  });
  const challenge = challengeSchema.parse(started.body);
  const verifiedCode = await post(api, "/v1/auth/email/verify", {
    challengeId: challenge.challengeId,
    code: challenge.developmentCode,
  });
  return { status: verifiedCode.status, session: sessionSchema.safeParse(verifiedCode.body).data ?? null };
}

function fixtureSessionCount(databasePath: string): number {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    return countSchema.parse(database.prepare('SELECT COUNT(*) AS count FROM "session"').get()).count;
  } finally {
    database.close();
  }
}

async function withRobotsAccount(robotsAccountUrl: string, fixtureDatabase: string, fixture: ChildProcess) {
  const { api, child } = await startWorker(robotsAccountUrl);
  try {
    const methods = methodsSchema.parse((await call(api, "/v1/auth/methods")).body);
    record("the account service advertises RoBots sign-in", methods.robotsAccount, JSON.stringify(methods));

    const desktop = await post(api, "/v1/auth/robots/sign-in", { email: verified.email, password: PASSWORD });
    const desktopSession = sessionSchema.safeParse(desktop.body).data;
    record(
      "the right password signs in on desktop",
      desktop.status === 200 && desktopSession?.user.email === verified.email,
      `${desktop.status} ${desktopSession?.user.email ?? errorCode(desktop.body)}`,
    );
    const desktopUser = desktopSession ? await me(api, desktopSession.sessionToken) : null;
    record(
      "the returned OpenBot session works on /v1/me",
      desktopUser?.id === desktopSession?.user.id && desktopUser?.email === verified.email,
      desktopUser?.email ?? "no user",
    );

    const sameEmail = await emailCodeSignIn(api, verified.email);
    record(
      "the email-code path signs in to the same OpenBot account",
      sameEmail.status === 200 && sameEmail.session?.user.id === desktopSession?.user.id,
      `${sameEmail.status} ${sameEmail.session?.user.id ?? "none"}`,
    );

    const mobile = await post(api, "/v1/mobile-auth/robots/sign-in", {
      email: verified.email.toUpperCase(),
      password: PASSWORD,
      ...device,
    });
    const mobileSession = sessionSchema.safeParse(mobile.body).data;
    const mobileState = mobileSession
      ? await call(api, "/v1/mobile-auth/session", {
          headers: { Authorization: `Bearer ${mobileSession.sessionToken}` },
        })
      : null;
    record(
      "the right password signs in on mobile and the mobile session works",
      mobile.status === 200 && mobileSession?.user.id === desktopSession?.user.id && mobileState?.status === 200,
      `${mobile.status} session ${String(mobileState?.status)}`,
    );

    const wrong = await post(api, "/v1/auth/robots/sign-in", { email: verified.email, password: WRONG_PASSWORD });
    record(
      "a wrong password is rejected",
      wrong.status === 401 && errorCode(wrong.body) === "robots_account_invalid_credentials",
      `${wrong.status} ${errorCode(wrong.body)}`,
    );

    const unknown = await post(api, "/v1/auth/robots/sign-in", {
      email: `${EMAIL_PREFIX}${RUN}-missing@example.com`,
      password: PASSWORD,
    });
    record(
      "an unknown account is rejected",
      unknown.status === 401 && errorCode(unknown.body) === "robots_account_invalid_credentials",
      `${unknown.status} ${errorCode(unknown.body)}`,
    );

    const notVerified = await post(api, "/v1/auth/robots/sign-in", { email: unverified.email, password: PASSWORD });
    record(
      "an unverified email is rejected",
      notVerified.status === 403 && errorCode(notVerified.body) === "robots_account_email_unverified",
      `${notVerified.status} ${errorCode(notVerified.body)}`,
    );
    const mobileUnverified = await post(api, "/v1/mobile-auth/robots/sign-in", {
      email: unverified.email,
      password: PASSWORD,
      ...device,
    });
    record(
      "an unverified email is rejected on mobile",
      mobileUnverified.status === 403 && errorCode(mobileUnverified.body) === "robots_account_email_unverified",
      `${mobileUnverified.status} ${errorCode(mobileUnverified.body)}`,
    );

    const leftover = fixtureSessionCount(fixtureDatabase);
    record("no RoBots session is left behind after the check", leftover === 0, `${leftover} sessions`);

    await stop(fixture);
    const unreachable = await post(api, "/v1/auth/robots/sign-in", { email: verified.email, password: PASSWORD });
    record(
      "an unreachable account service gives a clear error",
      unreachable.status === 503 && errorCode(unreachable.body) === "robots_account_unavailable",
      `${unreachable.status} ${errorCode(unreachable.body)}`,
    );
  } finally {
    await stop(child);
  }
}

async function withoutRobotsAccount() {
  const { api, child } = await startWorker(null);
  try {
    const methods = methodsSchema.parse((await call(api, "/v1/auth/methods")).body);
    record(
      "without ROBOTS_ACCOUNT_URL RoBots sign-in is not advertised",
      !methods.robotsAccount,
      JSON.stringify(methods),
    );
    const refused = await post(api, "/v1/auth/robots/sign-in", { email: verified.email, password: PASSWORD });
    record(
      "without ROBOTS_ACCOUNT_URL the password route is refused",
      refused.status === 404 && errorCode(refused.body) === "robots_account_sign_in_unavailable",
      `${refused.status} ${errorCode(refused.body)}`,
    );
    const code = await emailCodeSignIn(api, emailOnly);
    const user = code.session ? await me(api, code.session.sessionToken) : null;
    record(
      "without ROBOTS_ACCOUNT_URL the email-code path still signs in",
      code.status === 200 && user?.email === emailOnly,
      `${code.status} ${user?.email ?? "none"}`,
    );
  } finally {
    await stop(child);
  }
}

async function main() {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  wrangler(["d1", "migrations", "apply", "openbot-auth", "--local"]);
  clearAccounts();
  const fixtureDatabase = join(WORK, "robots-account.sqlite");
  const fixturePort = await freePort();
  const robotsAccountUrl = `http://127.0.0.1:${fixturePort}`;
  try {
    const fixtureReady = start(
      process.execPath,
      [
        join(AUTH_API, "scripts/robots-account-server.ts"),
        fixtureDatabase,
        String(fixturePort),
        JSON.stringify([
          { ...verified, password: PASSWORD },
          { ...unverified, password: PASSWORD },
        ]),
      ],
      AUTH_API,
      process.env,
      "robots-account ready",
    );
    const fixture = children.at(-1);
    await fixtureReady;
    if (!fixture) throw new Error("The RoBots account service did not start.");
    await withRobotsAccount(robotsAccountUrl, fixtureDatabase, fixture);
    await withoutRobotsAccount();
    const logs = workerOutput.join("");
    record(
      "no password appears in any service output",
      !logs.includes(PASSWORD) && !logs.includes(WRONG_PASSWORD),
      `${logs.length} bytes checked`,
    );
  } catch (error) {
    record("scenario finished", false, error instanceof Error ? error.message : String(error));
  } finally {
    await Promise.all(children.map(stop));
    clearAccounts();
  }
  writeFileSync(REPORT, `${JSON.stringify({ run: new Date().toISOString(), robotsAccountUrl, steps }, null, 2)}\n`);
  process.stdout.write(`Report: ${REPORT}\n`);
  if (steps.some((step) => step.result === "fail")) process.exitCode = 1;
}

await main();
