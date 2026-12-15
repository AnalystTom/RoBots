import { analyticsPage, type SitePostHog } from "./site-posthog";

const errorKinds = new Set([
  "Error",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
]);
const siteOrigin = "https://openbot.run";

type Vital = "FCP" | "LCP" | "TTFB";
let sampledSpeed: boolean | undefined;
const sentVitals = new Set<Vital>();

type VitalMeasures = Partial<Record<`$web_vitals_${Vital}_value`, number>>;
type ExceptionDetails = {
  $exception_list: {
    type: string;
    value: string;
    mechanism: { type: string; handled: boolean };
    stacktrace?: {
      type: string;
      frames: { filename: string; lineno?: number; colno?: number; platform: string; in_app: boolean }[];
    };
  }[];
  $exception_fingerprint: string;
};

export function captureSiteDiagnostics(config: SitePostHog, permitted: () => boolean) {
  const viewer = crypto.randomUUID();
  const cleanups = new AbortController();
  const { signal } = cleanups;
  const reportedErrors = new Set<string>();
  const options = { signal, capture: true };
  const send = (event: "$exception" | "$web_vitals", page: string, properties: VitalMeasures | ExceptionDetails) => {
    if (!permitted()) return;
    void fetch(config.captureUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: config.key,
        event,
        properties: {
          distinct_id: viewer,
          $process_person_profile: false,
          $geoip_disable: true,
          $current_url: `${siteOrigin}${page}`,
          ...properties,
        },
      }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      keepalive: true,
    }).catch(() => undefined);
  };
  const failure = (kind: string, page: string | undefined, filename?: string, lineno?: number, colno?: number) => {
    if (!page || reportedErrors.size >= 20) return;
    const source = filename && URL.parse(filename);
    const script =
      source && source.origin === location.origin && /^\/assets\/[\w.-]+\.m?js$/u.test(source.pathname)
        ? `${siteOrigin}${source.pathname}`
        : undefined;
    const fingerprint = [page, kind, script, lineno, colno].join(":");
    if (reportedErrors.has(fingerprint)) return;
    reportedErrors.add(fingerprint);
    const exception = {
      type: kind,
      value: "Public website script failed",
      mechanism: { type: "generic", handled: false },
      ...(script
        ? {
            stacktrace: {
              type: "raw",
              frames: [
                {
                  filename: script,
                  ...(lineno === undefined ? {} : { lineno }),
                  ...(colno === undefined ? {} : { colno }),
                  platform: "web",
                  in_app: true,
                },
              ],
            },
          }
        : {}),
    };
    send("$exception", page, { $exception_list: [exception], $exception_fingerprint: fingerprint });
  };
  window.addEventListener(
    "error",
    (event) => {
      if (!(event instanceof ErrorEvent)) return;
      const name = event.error instanceof Error ? event.error.name : "";
      failure(
        errorKinds.has(name) ? name : "Error",
        analyticsPage(location.pathname),
        event.filename,
        event.lineno,
        event.colno,
      );
    },
    options,
  );
  window.addEventListener(
    "unhandledrejection",
    () => failure("UnhandledRejection", analyticsPage(location.pathname)),
    options,
  );
  const capture = { stop: () => cleanups.abort(), routeError: (page: string) => failure("RouteError", page) };

  const navigation = performance
    .getEntriesByType("navigation")
    .find((entry) => entry instanceof PerformanceNavigationTiming);
  const initialUrl = navigation ? URL.parse(navigation.name) : null;
  const initialPage = initialUrl && analyticsPage(initialUrl.pathname);
  if (!initialPage || analyticsPage(location.pathname) !== initialPage) return capture;
  sampledSpeed ??= Math.random() < 0.3;
  if (!sampledSpeed) return capture;
  const vital = (name: Vital, value: number) => {
    if (
      !permitted() ||
      sentVitals.has(name) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      analyticsPage(location.pathname) !== initialPage
    )
      return;
    sentVitals.add(name);
    send("$web_vitals", initialPage, { [`$web_vitals_${name}_value`]: Math.round(value) });
  };
  if (navigation) vital("TTFB", navigation.responseStart);
  observePerformance("paint", signal, (entry) => {
    if (entry.name === "first-contentful-paint") vital("FCP", entry.startTime);
  });
  let lcp = 0;
  let lcpSent = false;
  const lcpObserver = observePerformance("largest-contentful-paint", signal, (entry) => {
    lcp = entry.startTime;
  });
  const finalizeLcp = () => {
    if (lcpSent || !lcpObserver) return;
    lcpSent = true;
    for (const entry of lcpObserver.takeRecords()) lcp = entry.startTime;
    lcpObserver.disconnect();
    vital("LCP", lcp);
  };
  window.addEventListener("pagehide", finalizeLcp, options);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "hidden") finalizeLcp();
    },
    options,
  );
  return capture;
}

function observePerformance(type: string, signal: AbortSignal, visit: (entry: PerformanceEntry) => void) {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes.includes(type)) return undefined;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) visit(entry);
  });
  observer.observe({ type, buffered: true });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  return observer;
}
