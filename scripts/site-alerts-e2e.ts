import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { type Browser, chromium, type Page } from "playwright-core";
import { startLocalAuthApi } from "./e2e-local-auth-api";

const ROOT = join(import.meta.dirname, "..");
const POSTHOG = "https://eu.i.posthog.com/capture/";
const POSTHOG_KEY = "phc_DisposableReadOnlyCaptureTest";
const PRIVATE_MARKER = "diagnostics-private@example.test";
const profile = await mkdtemp(join(process.env.SITE_ALERTS_TEMP ?? tmpdir(), "openbot-alerts-"));
const output = process.env.SITE_ALERTS_ARTIFACTS ?? join(ROOT, ".openbot-build/site-alerts-e2e");
const siteKey = randomBytes(32).toString("hex");
const stripeKey = randomBytes(32).toString("hex");
const claimAdmin = randomBytes(32).toString("hex");
const rounds = Number(process.env.SITE_ALERTS_ROUNDS ?? 1);
const events: { type: string; body: string }[] = [];
const postHogEvents: { event: string; page: string; measure?: string; milliseconds?: number }[] = [];
let receiverEnabled = true;
let eventListener: (() => void) | undefined;

const receiver = createServer((request, response) => {
  void receive(request)
    .then(() => {
      response.writeHead(receiverEnabled ? 202 : 503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ accepted: receiverEnabled ? 1 : 0 }));
    })
    .catch(() => {
      response.writeHead(400).end();
    });
});

try {
  await new Promise<void>((resolve, reject) => {
    receiver.once("error", reject);
    receiver.listen(0, "127.0.0.1", resolve);
  });
  const address = receiver.address();
  assert.ok(address && typeof address !== "string");
  const environment = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    XDG_CONFIG_HOME: join(profile, "config"),
    SITE_ALERT_HUB_URL: `http://127.0.0.1:${address.port}/in/event`,
    SITE_ALERT_HUB_SECRET: siteKey,
    SITE_POSTHOG_KEY: POSTHOG_KEY,
    SITE_POSTHOG_REGION: "eu",
    SERVER_CLAIMS_ADMIN_TOKEN: claimAdmin,
  };
  const bindingFailures = await bindingIsolationJourney(environment);
  const api = await startLocalAuthApi(ROOT, join(profile, "site"), environment);
  try {
    const browserPath = process.env.SITE_ALERTS_BROWSER;
    const browser = await chromium.launch(browserPath ? { executablePath: browserPath } : {});
    try {
      await mkdir(output, { recursive: true });
      for (let round = 1; round <= rounds; round++) {
        await serverJourney(api.origin, round);
        await browserJourney(browser, api.origin, round === 1 && process.env.SITE_ALERTS_PICTURES === "1");
        process.stdout.write(`LAS-11 piece 6, round ${round}: page, account and consent journeys passed.\n`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    api.stop();
    await api.exit;
  }
  const payments = await startLocalAuthApi(ROOT, join(profile, "payments"), {
    ...environment,
    STRIPE_SECRET_KEY: "sk_test_openbot_disposable_webhook",
    STRIPE_WEBHOOK_SECRET: stripeKey,
    HOSTED_SERVERS_ENABLED: "true",
    HOSTED_SERVERS_ALLOWED_USER_IDS: "*",
    HOSTED_SERVER_TEMPLATE: "disposable-template",
    BOAT_API_KEY: "disposable-not-used",
  });
  try {
    for (let round = 1; round <= rounds; round++) {
      await stripeJourney(payments.origin, round);
      await hostedCheckoutJourney(payments.origin, round);
      process.stdout.write(`LAS-11 piece 6, round ${round}: signed payment journey passed.\n`);
    }
  } finally {
    payments.stop();
    await payments.exit;
  }
  await writeFile(
    join(output, "report.json"),
    `${JSON.stringify({ rounds, bindingFailures, siteEvents: events.map(summarize), browserEvents: postHogEvents }, null, 2)}\n`,
  );
} finally {
  receiver.closeAllConnections();
  await new Promise<void>((resolve) => receiver.close(() => resolve()));
  await rm(profile, { recursive: true, force: true });
}

async function receive(request: IncomingMessage) {
  assert.equal(request.url, "/in/event");
  const chunks: Uint8Array[] = [];
  for await (const chunk of request) {
    if (chunk instanceof Uint8Array) chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  const timestamp = request.headers["x-alert-timestamp"];
  const signature = request.headers["x-alert-signature"];
  assert.ok(typeof timestamp === "string");
  assert.match(timestamp, /^\d{10}$/u);
  assert.ok(Math.abs(Date.now() / 1_000 - Number(timestamp)) < 300);
  assert.equal(signature, `v1=${sign(siteKey, `${timestamp}.${body}`)}`);
  const event = JSON.parse(body);
  assert.ok(isDynamicRecord(event) && isString(event.type));
  events.push({ type: event.type, body });
  eventListener?.();
}

function sign(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function summarize(event: { type: string; body: string }) {
  const fields = JSON.parse(event.body);
  assert.ok(isDynamicRecord(fields));
  const { id: _id, ...safe } = fields;
  return safe;
}

function waitForDeliveries(count: number): Promise<void> {
  if (events.length >= count) return Promise.resolve();
  const pair = Promise.withResolvers<void>();
  const timeout = AbortSignal.timeout(10_000);
  const changed = () => {
    if (events.length >= count) pair.resolve();
  };
  eventListener = changed;
  timeout.addEventListener(
    "abort",
    () => pair.reject(new Error(`Expected ${count} deliveries, received ${events.length}`)),
    { once: true },
  );
  return pair.promise.finally(() => {
    eventListener = undefined;
  });
}

async function bindingIsolationJourney(environment: NodeJS.ProcessEnv) {
  const apiDirectory = join(ROOT, "apps", "auth-api");
  const config = Bun.JSONC.parse(await Bun.file(join(apiDirectory, "wrangler.jsonc")).text());
  assert.ok(isDynamicRecord(config) && isString(config.main) && Array.isArray(config.ratelimits));
  const ratelimits = config.ratelimits.filter(
    (entry: unknown) => !isDynamicRecord(entry) || entry.name !== "GITHUB_TOKEN_RATE_LIMITER",
  );
  assert.equal(ratelimits.length, config.ratelimits.length - 1);
  const configPath = join(profile, "missing-limiter.json");
  await writeFile(configPath, JSON.stringify({ ...config, main: join(apiDirectory, config.main), ratelimits }));
  const api = await startLocalAuthApi(ROOT, join(profile, "missing-limiter"), {
    ...environment,
    CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH: configPath,
  });
  const observations = [];
  try {
    const checkoutPath = "/v1/me/credits/checkout";
    const stripePath = "/v1/stripe/webhook";
    for (let round = 1; round <= rounds; round++) {
      const start = events.length;
      const responses = await Promise.all([
        checkoutPost(api.origin, checkoutPath, { credits: 20, currency: "usd" }, randomUUID(), false),
        fetch(`${api.origin}${stripePath}`, { method: "POST" }),
      ]);
      const mapped = await Promise.all(
        responses.map(async (response) => {
          const body = await response.json().catch(() => null);
          const code = isDynamicRecord(body) && isDynamicRecord(body.error) ? body.error.code : null;
          return { status: response.status, code };
        }),
      );
      assert.deepEqual(
        mapped,
        [
          { status: 500, code: "internal_error" },
          { status: 500, code: "internal_error" },
        ],
        "alert reporting must preserve both error responses when an unrelated Worker binding is missing",
      );
      await waitForDeliveries(start + 3);
      const reports = events.slice(start).map(summarize);
      const reasons = reports.filter(({ type }) => type === "payment_system_error").map(({ reason }) => reason);
      assert.deepEqual(reasons.sort(), ["checkout_start", "webhook_handler"]);
      observations.push({ round, checkout: mapped[0], stripeWebhook: mapped[1], reasons });
    }
  } finally {
    api.stop();
    await api.exit;
  }
  return observations;
}

async function serverJourney(origin: string, round: number) {
  const start = events.length;
  const response = await fetch(`${origin}/health/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { service: "openbot-auth-api", status: "ready" });
  for (const path of ["/", "/pricing"]) {
    const page = await fetch(`${origin}${path}`);
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/u);
    await page.body?.cancel();
  }
  const apiPost = (path: string, body: Record<string, string>, headers?: Record<string, string>) =>
    fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": `192.0.2.${round}`, ...headers },
      body: JSON.stringify(body),
    });
  const domain = `round-${round}.example.test`;
  const email = `diagnostics@${domain}`;
  const begin = await apiPost("/v1/auth/email/start", { email }, { "Idempotency-Key": randomUUID() });
  assert.equal(begin.status, 200);
  const challenge = await begin.json();
  assert.ok(isDynamicRecord(challenge) && isString(challenge.challengeId) && isString(challenge.developmentCode));
  const { challengeId, developmentCode } = challenge;
  const verify = (code: string) => apiPost("/v1/auth/email/verify", { challengeId, code });
  const wrong = await verify(developmentCode === "000000" ? "000001" : "000000");
  assert.equal(wrong.status, 401);
  await wrong.body?.cancel();
  const created = await verify(developmentCode);
  assert.equal(created.status, 200);
  const sessionToken = await readSessionToken(created);
  await waitForDeliveries(start + 1);
  const first = events[start];
  assert.ok(first);
  assert.deepEqual(summarize(first), { site: "openbot.run", type: "signup" });
  const replay = await verify(developmentCode);
  assert.ok(replay.status < 500);
  await replay.body?.cancel();

  const database = await openLocalDatabase("site", "users");
  try {
    database.exec("PRAGMA busy_timeout = 2000");
    await expireChallenges("site", email);
    const returning = await apiPost("/v1/auth/email/start", { email }, { "Idempotency-Key": randomUUID() });
    assert.equal(returning.status, 200);
    const second = await returning.json();
    assert.ok(isDynamicRecord(second) && isString(second.challengeId) && isString(second.developmentCode));
    const secondSignIn = await apiPost("/v1/auth/email/verify", {
      challengeId: second.challengeId,
      code: second.developmentCode,
    });
    assert.equal(secondSignIn.status, 200);
    await secondSignIn.body?.cancel();

    const failed = await apiPost("/v1/auth/email/start", { email: `failed@${domain}` });
    assert.equal(failed.status, 200);
    const failedChallenge = await failed.json();
    assert.ok(
      isDynamicRecord(failedChallenge) &&
        isString(failedChallenge.challengeId) &&
        isString(failedChallenge.developmentCode),
    );
    database.exec(
      "CREATE TRIGGER fail_signup BEFORE INSERT ON users BEGIN SELECT RAISE(FAIL, 'disposable fixture'); END",
    );
    try {
      const failedWrite = await apiPost("/v1/auth/email/verify", {
        challengeId: failedChallenge.challengeId,
        code: failedChallenge.developmentCode,
      });
      assert.equal(failedWrite.status, 500);
      await failedWrite.body?.cancel();
      await waitForDeliveries(start + 3);
    } finally {
      database.exec("DROP TRIGGER fail_signup");
    }
    assert.deepEqual(
      events
        .slice(start + 1, start + 3)
        .map(summarize)
        .sort((a, b) => String(a.type).localeCompare(String(b.type))),
      [
        { site: "openbot.run", type: "server_error", fingerprint: "request:POST:/v1/auth/email/verify" },
        { site: "openbot.run", type: "signup_failed", reason: "signup_write" },
      ],
    );
    const claim = (address: string) =>
      apiPost("/v2/admin/server-claims", { email: address }, { Authorization: `Bearer ${claimAdmin}` });
    const claimEmail = `claimed@${domain}`;
    for (const address of [claimEmail, email]) {
      const response = await claim(address);
      assert.equal(response.status, 200);
      await response.body?.cancel();
    }
    await waitForDeliveries(start + 4);
    assert.deepEqual(events.slice(start + 3).map(summarize), [{ site: "openbot.run", type: "signup" }]);

    const token = `obscim_${randomBytes(32).toString("base64url")}`;
    const host = randomUUID();
    const owner = database.prepare("SELECT id FROM users WHERE email = ?").get(email)?.id;
    assert.ok(isString(owner));
    database
      .prepare("INSERT INTO remote_hosts(host_id, owner_user_id, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .run(host, owner, "Provisioning workspace");
    database
      .prepare(`INSERT INTO company_sign_in_connections(
      host_id, issuer, client_id, client_secret_ciphertext, enabled, updated_by_user_id,
      tested_at, scim_token_hash, created_at, updated_at
    ) VALUES (?, 'https://identity.example.test', 'workplace', 'unused', 1, ?, 1, ?, 1, 1)`)
      .run(host, owner, createHash("sha256").update(token).digest("base64url"));
    database.prepare("INSERT INTO company_sign_in_domains(domain, host_id) VALUES (?, ?)").run(domain, host);
    const provisioned = `provisioned@${domain}`;
    const provision = (userName: string) =>
      apiPost("/scim/v2/Users", { userName, externalId: userName }, { Authorization: `Bearer ${token}` });
    for (const [address, status] of [
      [provisioned, 201],
      [email, 201],
      [provisioned, 409],
    ] as const) {
      const response = await provision(address);
      assert.equal(response.status, status);
      await response.body?.cancel();
    }
    await waitForDeliveries(start + 5);
    assert.deepEqual(events.slice(start + 4).map(summarize), [{ site: "openbot.run", type: "signup" }]);

    database.exec(
      "CREATE TRIGGER fail_claim BEFORE INSERT ON server_claims BEGIN SELECT RAISE(FAIL, 'disposable fixture'); END",
    );
    try {
      const failedClaim = await claim(claimEmail);
      assert.equal(failedClaim.status, 500);
      await failedClaim.body?.cancel();
      await waitForDeliveries(start + 6);
      assert.deepEqual(events.slice(start + 5).map(summarize), [
        { site: "openbot.run", type: "server_error", fingerprint: "request:POST:/v2/admin/server-claims" },
      ]);
    } finally {
      database.exec("DROP TRIGGER fail_claim");
    }
  } finally {
    database.close();
  }
  await unavailableBillingJourney(origin, sessionToken);
}

async function localDatabaseFiles(instance: string): Promise<string[]> {
  const directory = join(profile, instance, "api", "v3", "d1");
  const files = await readdir(directory, { recursive: true, withFileTypes: true });
  return files
    .filter((file) => file.isFile() && file.name.endsWith(".sqlite") && file.name !== "metadata.sqlite")
    .map((file) => join(file.parentPath, file.name));
}

function hasTable(database: DatabaseSync, table: string): boolean {
  return database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;
}

async function openLocalDatabase(instance: string, table: string): Promise<DatabaseSync> {
  for (const path of await localDatabaseFiles(instance)) {
    const database = new DatabaseSync(path);
    if (hasTable(database, table)) return database;
    database.close();
  }
  assert.fail(`no isolated D1 database has the ${table} table`);
}

async function expireChallenges(instance: string, email: string): Promise<void> {
  for (const path of await localDatabaseFiles(instance)) {
    const database = new DatabaseSync(path);
    try {
      database.exec("PRAGMA busy_timeout = 2000");
      if (hasTable(database, "email_login_challenges"))
        database.prepare("UPDATE email_login_challenges SET created_at = 0 WHERE email = ?").run(email);
    } finally {
      database.close();
    }
  }
}

async function readSessionToken(response: Response): Promise<string> {
  const data = await response.json();
  assert.ok(isDynamicRecord(data) && isString(data.sessionToken));
  return data.sessionToken;
}

async function checkoutPost(
  origin: string,
  path: string,
  body: Readonly<Record<string, string | number>>,
  token: string,
  browser: boolean,
) {
  return fetch(`${origin}${browser ? "/api/browser" : ""}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
      ...(browser
        ? { Origin: origin, "X-OpenBot-Browser": "1", Cookie: `__Host-openbot-web=${token}` }
        : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
}

async function expectCheckoutFailure(response: Response, start: number, status: number) {
  assert.equal(response.status, status);
  await response.body?.cancel();
  await waitForDeliveries(start + 2);
  const reported = events.slice(start).filter(({ type }) => type === "payment_system_error");
  assert.deepEqual(reported.map(summarize), [
    { site: "openbot.run", type: "payment_system_error", reason: "checkout_start" },
  ]);
}

async function unavailableBillingJourney(origin: string, token: string) {
  for (const browser of [false, true]) {
    for (const [path, body] of [
      ["/v1/me/credits/checkout", { credits: 20, currency: "usd" }],
      ["/v1/me/license/checkout", { tier: "starter", interval: "month", users: 1, currency: "usd" }],
      [`/v2/remote/hosts/${randomUUID()}/checkout`, {}],
    ] as const) {
      const start = events.length;
      await expectCheckoutFailure(await checkoutPost(origin, path, body, token, browser), start, 503);
    }
    const start = events.length;
    const update = await checkoutPost(origin, "/v1/me/license/users", { users: 2 }, token, browser);
    assert.equal(update.status, 503);
    await update.body?.cancel();
    await waitForDeliveries(start + 1);
    assert.deepEqual(events.slice(start).map(summarize), [
      { site: "openbot.run", type: "server_error", fingerprint: "request:POST:/v1/me/license/users" },
    ]);
  }
}

async function hostedCheckoutJourney(origin: string, round: number) {
  const post = (path: string, body: Readonly<Record<string, string>>) =>
    fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": `192.0.2.${round}` },
      body: JSON.stringify(body),
    });
  const start = events.length;
  const begin = await post("/v1/auth/email/start", { email: `hosting-${round}@example.test` });
  assert.equal(begin.status, 200);
  const challenge = await begin.json();
  assert.ok(isDynamicRecord(challenge) && isString(challenge.challengeId) && isString(challenge.developmentCode));
  const signIn = await post("/v1/auth/email/verify", {
    challengeId: challenge.challengeId,
    code: challenge.developmentCode,
  });
  assert.equal(signIn.status, 200);
  const token = await readSessionToken(signIn);
  await waitForDeliveries(start + 1);
  const database = await openLocalDatabase("payments", "hosted_servers");
  database.exec("PRAGMA busy_timeout = 2000");
  try {
    database.exec("ALTER TABLE hosted_servers RENAME TO fixture_hosted_servers");
    for (const browser of [false, true]) {
      for (const [path, body] of [
        ["/v2/hosting/servers", { name: "Disposable server", plan: "standard", interval: "month", currency: "eur" }],
        [`/v2/hosting/servers/${randomUUID()}/checkout`, {}],
      ] as const) {
        const before = events.length;
        await expectCheckoutFailure(await checkoutPost(origin, path, body, token, browser), before, 500);
      }
    }
  } finally {
    database.exec("ALTER TABLE fixture_hosted_servers RENAME TO hosted_servers");
    database.close();
  }
}

async function stripeJourney(origin: string, round: number) {
  const start = events.length;
  const email = `billing-${round}@example.test`;
  const timestamp = Math.floor(Date.now() / 1_000);
  const invoice = (type: string, event: string, amount: number) => ({
    id: `evt_${round}_${event}`,
    type,
    created: timestamp,
    data: {
      object: {
        id: `in_${round}_${event}`,
        amount_paid: amount,
        amount_due: 2900,
        attempt_count: 1,
        currency: "usd",
        customer_email: email,
      },
    },
  });
  const stripe = (event: ReturnType<typeof invoice>, secret = stripeKey) => {
    const body = JSON.stringify(event);
    return fetch(`${origin}/v1/stripe/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": `t=${timestamp},v1=${sign(secret, `${timestamp}.${body}`)}`,
      },
      body,
    });
  };
  const paid = invoice("invoice.paid", "renewal", 2900);
  for (const event of [
    paid,
    paid,
    invoice("invoice.paid", "trial", 0),
    invoice("invoice.payment_failed", "decline", 0),
  ]) {
    const result = await stripe(event);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { received: true });
  }
  const invalid = await stripe(paid, siteKey);
  assert.equal(invalid.status, 400);
  await invalid.body?.cancel();
  await waitForDeliveries(start + 3);
  assert.deepEqual(
    events
      .slice(start, start + 3)
      .map(summarize)
      .sort((a, b) => String(a.type).localeCompare(String(b.type))),
    [
      { site: "openbot.run", type: "payment_declined" },
      { site: "openbot.run", type: "payment_succeeded", amountMinor: 2900, currency: "USD" },
      { site: "openbot.run", type: "payment_system_error", reason: "stripe_signature" },
    ],
  );
  receiverEnabled = false;
  try {
    const unavailable = await stripe(invoice("invoice.paid", "receiver-unavailable", 2900));
    assert.equal(unavailable.status, 200);
    await unavailable.body?.cancel();
    await waitForDeliveries(start + 4);
    for (const { body } of events.slice(start)) assert.doesNotMatch(body, /@example\.test|in_\d|evt_\d/u);
  } finally {
    receiverEnabled = true;
  }
}

async function browserJourney(browser: Browser, origin: string, pictures: boolean) {
  for (const [name, viewport, random] of [
    ["desktop", { width: 1366, height: 900 }, 0.29],
    ["phone", { width: 390, height: 844 }, 0.3],
  ] as const) {
    const context = await browser.newContext({ viewport, locale: "en-GB", colorScheme: "dark" });
    try {
      await context.addInitScript((sample) => {
        Math.random = () => sample;
        const listeningForErrors = new WeakSet<AbortSignal>();
        const addListener = window.addEventListener.bind(window);
        window.addEventListener = (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          addListener(type, listener, options);
          if (typeof options !== "object" || !options.capture || !options.signal) return;
          if (type === "error") listeningForErrors.add(options.signal);
          if (type === "unhandledrejection" && listeningForErrors.has(options.signal)) {
            document.documentElement.dataset.diagnosticListenersInstalled = "true";
          }
        };
      }, random);
      await context.route("**/*", async (route) => {
        const request = route.request();
        if (request.url() === POSTHOG && request.method() === "OPTIONS") {
          return route.fulfill({
            status: 204,
            headers: {
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Allow-Methods": "POST",
              "Access-Control-Allow-Headers": "Content-Type",
            },
          });
        }
        if (request.url() === POSTHOG) {
          assert.equal(request.method(), "POST");
          const raw = request.postData() ?? "";
          assert.doesNotMatch(raw, /diagnostics-private|query-private|referrer/u);
          const captured = JSON.parse(raw);
          assert.ok(isDynamicRecord(captured) && isString(captured.event));
          assert.equal(captured.api_key, POSTHOG_KEY);
          const properties = captured.properties;
          assert.ok(isDynamicRecord(properties) && isString(properties.$current_url));
          assert.equal(properties.$process_person_profile, false);
          assert.equal(properties.$geoip_disable, true);
          assert.equal(request.headers().cookie, undefined);
          assert.equal(request.headers().referer, undefined);
          const group = properties.$current_url;
          assert.ok(group === "https://openbot.run/privacy-policy" || group === "https://openbot.run/marketplace");
          if (captured.event === "$web_vitals") {
            const measures = Object.entries(properties).filter(([key]) =>
              /^\$web_vitals_(?:TTFB|FCP|LCP)_value$/u.test(key),
            );
            assert.equal(measures.length, 1);
            const measure = measures[0];
            assert.ok(measure && typeof measure[1] === "number" && measure[1] > 0);
            postHogEvents.push({ event: captured.event, page: group, measure: measure[0], milliseconds: measure[1] });
          } else {
            assert.equal(captured.event, "$exception");
            postHogEvents.push({ event: captured.event, page: group });
          }
          return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" });
        }
        return new URL(request.url()).origin === origin ? route.continue() : route.abort();
      });
      const page = await context.newPage();
      const start = postHogEvents.length;
      const banner = page.getByRole("region", { name: "Optional website diagnostics" });
      await page.goto(`${origin}/?query-private=example`, { waitUntil: "load", timeout: 90_000 });
      await banner.waitFor({ state: "visible" });
      if (pictures) await picture(page, `after-home-${name}.png`);
      await browserError(page);
      assert.equal(postHogEvents.length, start, "nothing is sent before consent");
      for (const path of ["/brand", "/marketplace"]) {
        const response = await page.goto(`${origin}${path}`);
        assert.equal(response?.status(), 200, path);
        await banner.waitFor({ state: "visible" });
      }
      await page.goto(`${origin}/`);
      await banner.getByRole("button", { name: "Decline diagnostics" }).click();
      await page.reload();
      await banner.waitFor({ state: "hidden" });
      await browserError(page);
      assert.equal(postHogEvents.length, start, "decline persists after reload");
      await page.goto(`${origin}/privacy-policy`);
      await page.getByRole("status").filter({ hasText: "Website diagnostics are off in this browser." }).waitFor();
      const sampled = name === "desktop";
      const allowed = sampled ? postHogReceipt(page, "$web_vitals") : undefined;
      await page.getByRole("button", { name: "Accept diagnostics" }).click();
      await page.waitForFunction(() => document.documentElement.dataset.diagnosticListenersInstalled === "true");
      if (allowed) await allowed;
      const allowedError = postHogReceipt(page, "$exception");
      await browserError(page);
      await allowedError;
      assert.equal(
        postHogEvents.slice(start).some(({ event }) => event === "$web_vitals"),
        sampled,
      );
      const settings = page.getByRole("region", { name: "Optional website diagnostics" });
      await settings.getByRole("status").filter({ hasText: "Website diagnostics are on in this browser." }).waitFor();
      if (pictures) {
        await page
          .getByRole("heading", { name: "Information we collect automatically", exact: true })
          .evaluate((element) => element.scrollIntoView());
        await picture(page, `after-privacy-${name}.png`);
      }
      await settings.getByRole("button", { name: "Decline diagnostics" }).click();
      await page.reload();
      await settings.getByRole("status").filter({ hasText: "Website diagnostics are off in this browser." }).waitFor();
      const beforeError = postHogEvents.length;
      await browserError(page);
      assert.equal(postHogEvents.length, beforeError, "withdrawal stops reporting after reload");
    } finally {
      await context.close();
    }
  }
}

function postHogReceipt(page: Page, event: "$exception" | "$web_vitals") {
  return page.waitForResponse(
    (response) =>
      response.url() === POSTHOG && response.ok() && (response.request().postData()?.includes(event) ?? false),
  );
}

async function browserError(page: Page) {
  const caught = page.waitForEvent("pageerror", { predicate: (error) => error.message.includes(PRIVATE_MARKER) });
  await page.evaluate(
    (message) =>
      queueMicrotask(() => {
        throw new TypeError(message);
      }),
    PRIVATE_MARKER,
  );
  await caught;
}

async function picture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(output, name), animations: "disabled" });
}
