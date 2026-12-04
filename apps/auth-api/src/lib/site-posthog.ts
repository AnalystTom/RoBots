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
  const { requireWorkerBindings } = await import("../server/types");
  const { SITE_POSTHOG_KEY, SITE_POSTHOG_REGION } = requireWorkerBindings(env);
  const key = SITE_POSTHOG_KEY?.trim();
  if (!key || !/^phc_[a-z0-9]+$/iu.test(key)) return null;
  if (SITE_POSTHOG_REGION !== "eu" && SITE_POSTHOG_REGION !== "us") return null;
  return { key, captureUrl: captureUrls[SITE_POSTHOG_REGION] };
});

const publicPages = new Set([
  "agents",
  "changelog",
  "cla",
  "commercial-license",
  "compare",
  "credits",
  "download",
  "dpa",
  "guides",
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
  const family = pathname.split("/")[1];
  return family && publicPages.has(family) ? `/${family}` : undefined;
}
