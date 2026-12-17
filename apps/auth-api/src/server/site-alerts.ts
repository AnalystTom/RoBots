import { Effect } from "effect";
import { importHmacSha256Key } from "./crypto";

export interface SiteAlertBindings {
  SITE_ALERT_HUB_URL?: string;
  SITE_ALERT_HUB_SECRET?: string;
}

export type SiteAlert =
  | { type: "signup"; key: string }
  | { type: "signup_failed"; reason: "signup_write" | "code_exchange" }
  | { type: "payment_succeeded"; key: string; amountMinor: number; currency: string }
  | { type: "payment_declined"; key: string }
  | { type: "payment_system_error"; reason: "stripe_signature" | "webhook_handler" | "checkout_start" }
  | { type: "server_error"; fingerprint: `request:${string}` | `schedule:${string}` };

type AlertSchedule = (work: Effect.Effect<void>) => void;

export function siteAlertReporter(bindings: SiteAlertBindings, schedule: AlertSchedule) {
  const url = URL.parse(bindings.SITE_ALERT_HUB_URL?.trim() ?? "");
  const secret = bindings.SITE_ALERT_HUB_SECRET?.trim();
  if (!url || !secret || secret.length < 32 || url.username || url.password || url.search || url.hash) return undefined;
  if (url.pathname !== "/in/event") return undefined;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) return undefined;
  const destination = url.href;
  return (alert: SiteAlert): void => {
    try {
      schedule(deliverSiteAlert(destination, secret, alert));
    } catch {
      console.warn("Site alert delivery did not complete.");
    }
  };
}

const deliverSiteAlert = Effect.fn("SiteAlerts.deliver")(function* (url: string, secret: string, alert: SiteAlert) {
  const delivered = yield* Effect.tryPromise(async (signal) => {
    const key = await importHmacSha256Key(secret, "sign");
    const timestamp = String(Math.floor(Date.now() / 1_000));
    const id = "key" in alert ? await sign(key, `event-id:${alert.type}:${alert.key}`) : crypto.randomUUID();
    const body = JSON.stringify({ site: "openbot.run", id, ...eventFields(alert) });
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-alert-timestamp": timestamp,
        "x-alert-signature": `v1=${await sign(key, `${timestamp}.${body}`)}`,
      },
      body,
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(3_000)]),
    });
    await response.body?.cancel();
    return response.ok;
  }).pipe(Effect.orElseSucceed(() => false));
  if (!delivered) console.warn("Site alert delivery did not complete.");
});

async function sign(key: CryptoKey, value: string): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function eventFields(alert: SiteAlert) {
  switch (alert.type) {
    case "signup":
    case "payment_declined":
      return { type: alert.type };
    case "payment_succeeded":
      return { type: alert.type, amountMinor: alert.amountMinor, currency: alert.currency };
    case "signup_failed":
    case "payment_system_error":
      return { type: alert.type, reason: alert.reason };
    case "server_error":
      return { type: alert.type, fingerprint: alert.fingerprint };
  }
}
