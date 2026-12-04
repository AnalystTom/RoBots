import "./site-diagnostics.css";
import type { JSX } from "@solidjs/web";
import { Link, useLocation } from "@tanstack/solid-router";
import { createContext, createSignal, createUniqueId, onSettled, Show, useContext } from "solid-js";
import { analyticsPage, type SitePostHog } from "../../lib/site-posthog";
import type { SiteDiagnosticsText } from "../transactional/page-text";

type Choice = "accepted" | "declined";

const choiceKey = "openbot-site-diagnostics-v1";
const DiagnosticsContext = createContext<{
  configured: () => boolean;
  choice: () => Choice | undefined;
  choose: (value: Choice) => void;
  routeError: () => void;
  text: () => SiteDiagnosticsText | undefined;
}>();

function readChoice(): Choice | undefined {
  try {
    const value = localStorage.getItem(choiceKey);
    return value === "accepted" || value === "declined" ? value : undefined;
  } catch {
    return undefined;
  }
}

export function SiteDiagnostics(props: {
  config?: SitePostHog | null | undefined;
  text?: SiteDiagnosticsText | undefined;
  children: JSX.Element;
}) {
  const location = useLocation();
  const title = createUniqueId();
  const [choice, setChoice] = createSignal<Choice>();
  const [ready, setReady] = createSignal(false);
  let capture: { stop: () => void; routeError: (page: string) => void } | undefined;
  let pendingError: string | undefined;
  let sequence = 0;
  const updateChoice = (value: Choice | undefined) => {
    setChoice(value);
    const turn = ++sequence;
    capture?.stop();
    capture = undefined;
    if (value !== "accepted") pendingError = undefined;
    const config = props.config;
    if (value !== "accepted" || !config) return;
    void import("../../lib/site-posthog-capture")
      .then(({ captureSiteDiagnostics }) => {
        if (turn !== sequence) return;
        capture = captureSiteDiagnostics(config, () => choice() === "accepted");
        if (pendingError) capture.routeError(pendingError);
        pendingError = undefined;
      })
      .catch(() => undefined);
  };
  const choose = (value: Choice) => {
    if (choice() === value) return;
    try {
      localStorage.setItem(choiceKey, value);
    } catch {
      updateChoice("declined");
      return;
    }
    updateChoice(value);
  };
  onSettled(() => {
    if (!props.config) return;
    updateChoice(readChoice());
    setReady(true);
    const changed = (event: StorageEvent) => {
      if (event.key === choiceKey || event.key === null) updateChoice(readChoice());
    };
    window.addEventListener("storage", changed);
    return () => {
      sequence += 1;
      capture?.stop();
      window.removeEventListener("storage", changed);
    };
  });
  const routeError = () => {
    if (!props.config || (choice() ?? readChoice()) !== "accepted") return;
    const page = analyticsPage(location().pathname);
    if (!page) return;
    if (capture) capture.routeError(page);
    else pendingError = page;
  };
  const showBanner = () => ready() && props.config && !choice() && Boolean(analyticsPage(location().pathname));
  return (
    <DiagnosticsContext
      value={{ configured: () => Boolean(props.config), choice, choose, routeError, text: () => props.text }}
    >
      <Show when={showBanner() && props.text}>
        {(text) => (
          <section class="site-diagnostics-banner" aria-labelledby={title}>
            <div class="site-diagnostics-copy">
              <h2 id={title}>{text().title}</h2>
              <p>
                {text().description} <Link to="/privacy-policy">{text().privacy}</Link>
              </p>
            </div>
            <ChoiceButtons text={text()} choose={choose} />
          </section>
        )}
      </Show>
      {props.children}
    </DiagnosticsContext>
  );
}

export function useReportSiteRouteError() {
  return useContext(DiagnosticsContext)?.routeError;
}

export function SiteDiagnosticsPrivacy() {
  const context = useContext(DiagnosticsContext);
  return (
    <Show when={context?.text()}>
      {(text) => (
        <>
          <p>{text().privacyBrowser}</p>
          <SiteDiagnosticsSettings />
          <p>{text().privacyServer}</p>
        </>
      )}
    </Show>
  );
}

function SiteDiagnosticsSettings() {
  const context = useContext(DiagnosticsContext);
  const title = createUniqueId();
  if (!context) return null;
  return (
    <Show when={context.configured() && context.text()}>
      {(text) => (
        <section class="site-diagnostics-settings" aria-labelledby={title}>
          <h4 id={title}>{text().title}</h4>
          <p role="status">{context.choice() === "accepted" ? text().enabled : text().disabled}</p>
          <ChoiceButtons text={text()} choose={context.choose} />
        </section>
      )}
    </Show>
  );
}

function ChoiceButtons(props: { text: SiteDiagnosticsText; choose: (value: Choice) => void }) {
  return (
    <div class="site-diagnostics-choices">
      <button type="button" onClick={() => props.choose("declined")}>
        {props.text.decline}
      </button>
      <button type="button" onClick={() => props.choose("accepted")}>
        {props.text.accept}
      </button>
    </div>
  );
}
