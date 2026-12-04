import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { createServerFn } from "@tanstack/solid-start";
import { pageWithLocalizedCopy } from "./site-paths";

const captureUrls = {
  eu: "https://eu.i.posthog.com/capture/",
  us: "https://us.i.posthog.com/capture/",
} as const;

export interface SitePostHog {
  key: string;
  captureUrl: (typeof captureUrls)[keyof typeof captureUrls];
}

export const readSitePostHog = createServerFn({ method: "GET" }).handler(async (): Promise<SitePostHog | null> => {
  const { env } = await import("cloudflare:workers");
  if (!isDynamicRecord(env)) return null;
  const { SITE_POSTHOG_KEY, SITE_POSTHOG_REGION } = env;
  const key = isString(SITE_POSTHOG_KEY) ? SITE_POSTHOG_KEY.trim() : "";
  if (!key || !/^phc_[a-z0-9]+$/iu.test(key)) return null;
  if (SITE_POSTHOG_REGION !== "eu" && SITE_POSTHOG_REGION !== "us") return null;
  return { key, captureUrl: captureUrls[SITE_POSTHOG_REGION] };
});

const publicPages = new Set([
  "agents",
  "brand",
  "branding",
  "changelog",
  "cla",
  "commercial-license",
  "compare",
  "credits",
  "download",
  "dpa",
  "guides",
  "marketplace",
  "news",
  "plugins",
  "privacy",
  "privacy-policy",
  "providers",
  "terms",
]);

export function analyticsPage(pathname: string): string | undefined {
  const translated = pageWithLocalizedCopy(pathname);
  if (translated) return translated;
  const family = /^\/([^/]+)/u.exec(pathname)?.[1];
  return family && publicPages.has(family) ? `/${family}` : undefined;
}
