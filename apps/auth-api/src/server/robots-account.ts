import { type DynamicRecord, isBoolean, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect, Schema } from "effect";

const ROBOTS_ACCOUNT_TIMEOUT_MS = 10_000;

export class RobotsAccountError extends Schema.TaggedError<RobotsAccountError>()("RobotsAccountError", {
  failure: Schema.Literals(["invalid_credentials", "email_unverified", "rate_limited", "unavailable"]),
}) {}

type RobotsAccountFailure = RobotsAccountError["failure"];

function failed(failure: RobotsAccountFailure): RobotsAccountError {
  return new RobotsAccountError({ failure });
}

export interface RobotsAccount {
  verifiedEmail(email: string, password: string): Effect.Effect<string, RobotsAccountError>;
}

type AccountFetch = (input: string, init: RequestInit) => Promise<Response>;

export function robotsAccountFromUrl(value: string | undefined, fetcher: AccountFetch): RobotsAccount | null {
  const origin = robotsAccountOrigin(value);
  return origin ? new RobotsAccountClient(origin, fetcher) : null;
}

export function robotsAccountAllowedEmails(value: string | undefined): ReadonlySet<string> | null {
  const emails = (value ?? "")
    .split(/[\s,]+/u)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0);
  return emails.length > 0 ? new Set(emails) : null;
}

export function robotsAccountConfigured(value: string | undefined): boolean {
  return robotsAccountOrigin(value) !== null;
}

function robotsAccountOrigin(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

class RobotsAccountClient implements RobotsAccount {
  readonly #origin: string;
  readonly #fetch: AccountFetch;

  constructor(origin: string, fetcher: AccountFetch) {
    this.#origin = origin;
    this.#fetch = fetcher;
  }

  verifiedEmail(email: string, password: string): Effect.Effect<string, RobotsAccountError> {
    return Effect.gen({ self: this }, function* () {
      const signIn = yield* this.#request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe: false }),
      });
      if (!signIn.ok) return yield* failed(yield* signInFailure(signIn));
      const cookie = sessionCookie(signIn.headers);
      if (!cookie) return yield* failed("unavailable");
      const user = yield* this.#sessionUser(cookie).pipe(
        Effect.ensuring(
          this.#request("/api/auth/sign-out", { method: "POST", headers: { Cookie: cookie } }).pipe(Effect.ignore),
        ),
      );
      if (!user.emailVerified) return yield* failed("email_unverified");
      return user.email;
    });
  }

  #sessionUser(cookie: string): Effect.Effect<{ email: string; emailVerified: boolean }, RobotsAccountError> {
    return Effect.gen({ self: this }, function* () {
      const response = yield* this.#request("/api/auth/get-session", { method: "GET", headers: { Cookie: cookie } });
      if (!response.ok) return yield* failed("unavailable");
      const body = yield* readJson(response);
      const user = isDynamicRecord(body) && isDynamicRecord(body.user) ? body.user : null;
      if (!user || !isString(user.email) || !isBoolean(user.emailVerified)) {
        return yield* failed("unavailable");
      }
      return { email: user.email, emailVerified: user.emailVerified };
    });
  }

  #request(path: string, init: RequestInit): Effect.Effect<Response, RobotsAccountError> {
    const headers = new Headers(init.headers);
    headers.set("Origin", this.#origin);
    return Effect.tryPromise({
      try: () =>
        this.#fetch(new URL(path, this.#origin).toString(), {
          ...init,
          headers,
          redirect: "manual",
          signal: AbortSignal.timeout(ROBOTS_ACCOUNT_TIMEOUT_MS),
        }),
      catch: () => failed("unavailable"),
    });
  }
}

const signInFailure = Effect.fn("RobotsAccount.signInFailure")(function* (
  response: Response,
): Effect.fn.Return<RobotsAccountFailure> {
  if (response.status === 401) return "invalid_credentials";
  if (response.status === 429) return "rate_limited";
  if (response.status !== 403) return "unavailable";
  const body = yield* readJson(response).pipe(Effect.orElseSucceed(() => null));
  return isDynamicRecord(body) && errorCode(body) === "EMAIL_NOT_VERIFIED" ? "email_unverified" : "unavailable";
});

function errorCode(body: DynamicRecord): string | null {
  return isString(body.code) ? body.code : null;
}

function readJson(response: Response): Effect.Effect<unknown, RobotsAccountError> {
  return Effect.tryPromise({
    try: () => response.json(),
    catch: () => failed("unavailable"),
  });
}

function sessionCookie(headers: Headers): string | null {
  const pairs = headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0]?.trim() ?? "")
    .filter((pair) => pair.includes("="));
  return pairs.some((pair) => pair.includes("session_token=")) ? pairs.join("; ") : null;
}
