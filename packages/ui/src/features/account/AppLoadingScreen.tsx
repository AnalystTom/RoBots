import { AppLogo } from "@openbot/brand";
import type { AppTextKey } from "@openbot/i18n";
import { createEffect, createSignal, For, onSettled, untrack } from "solid-js";
import { useText } from "../../text";

const STATUS_EVERY_S = 2.4;
const EXIT_LIMIT_MS = 3000;
const MIN_SHOWN_S = 1.5;
const EXIT_ANIMATION = "app-loading-exit";
const ENTER_ANIMATION = "app-loading-enter";
const ENTER_DELAY_S = 0.25;

const STATUS_LINES = [
  "webClient.loadingLine.wake",
  "webClient.loadingLine.coffee",
  "webClient.loadingLine.tokens",
  "webClient.loadingLine.prompts",
  "webClient.loadingLine.sleepy",
  "webClient.loadingLine.almost",
] as const satisfies readonly AppTextKey[];

type Phase = "loading" | "fade";

export interface AppLoadingScreenProps {
  ready?: boolean | undefined;
  onExited?: (() => void) | undefined;
  onMountViews?: (() => void) | undefined;
  scene?: "thinking" | "quiet";
  label?: string;
  title?: string;
  exit?: "fade" | undefined;
  immediate?: boolean;
}

export function AppLoadingScreen(props: AppLoadingScreenProps) {
  const { t } = useText();
  const scene = untrack(() => props.scene ?? "quiet");
  const start = performance.now();
  const age = () => (performance.now() - start) / 1000;
  const enterAt = untrack(() => props.immediate) ? ENTER_DELAY_S : 0;
  const [clock, setClock] = createSignal(0);
  const [phase, setPhase] = createSignal<Phase>("loading");
  const status = () => STATUS_LINES[Math.floor(clock() / STATUS_EVERY_S) % STATUS_LINES.length] ?? STATUS_LINES[0];
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let exited = false;
  let viewsMounted = false;
  let exitWanted = false;
  let shownAt: number | undefined;
  const shownFor = () => (shownAt === undefined ? 0 : (performance.now() - shownAt) / 1000);
  let root: HTMLElement | undefined;

  function mountViews(): void {
    if (viewsMounted) return;
    viewsMounted = true;
    props.onMountViews?.();
  }

  function finishExit(): void {
    if (exited) return;
    exited = true;
    clearTimeout(exitTimer);
    mountViews();
    props.onExited?.();
  }

  createEffect(phase, (current) => {
    if (current !== "fade") return;
    if (root && !getComputedStyle(root).animationName.includes(EXIT_ANIMATION)) queueMicrotask(finishExit);
  });

  createEffect(
    () => [props.ready, untrack(() => props.exit)] as const,
    ([ready, exit]) => {
      if (!ready || untrack(phase) !== "loading" || exitWanted) return;
      clearTimeout(statusTimer);
      const holdLeft = exit === "fade" ? Math.max(0, MIN_SHOWN_S - shownFor()) * 1000 : 0;
      exitTimer ??= setTimeout(finishExit, holdLeft + EXIT_LIMIT_MS);
      if (holdLeft === 0) {
        setPhase("fade");
        return;
      }
      exitWanted = true;
      mountViews();
      holdTimer = setTimeout(() => setPhase("fade"), holdLeft);
    },
  );

  onSettled(() => {
    shownAt = performance.now();
    const next = () => {
      const now = age();
      setClock(now);
      statusTimer = setTimeout(next, (STATUS_EVERY_S - (now % STATUS_EVERY_S)) * 1000 + 16);
    };
    if (!props.ready) next();
    return () => {
      clearTimeout(statusTimer);
      clearTimeout(exitTimer);
      clearTimeout(holdTimer);
    };
  });

  function handleAnimationStart(event: AnimationEvent): void {
    if (event.animationName === ENTER_ANIMATION) shownAt = performance.now();
    if (event.animationName === EXIT_ANIMATION && event.target === event.currentTarget) mountViews();
  }

  function handleAnimationEnd(event: AnimationEvent): void {
    if (event.animationName === EXIT_ANIMATION && event.target === event.currentTarget) finishExit();
  }

  return (
    <main
      ref={(element) => {
        root = element;
      }}
      class="app-loading"
      style={{ "--app-loading-at": `${enterAt}s` }}
      data-scene={scene}
      data-phase={phase()}
      role="status"
      aria-live="polite"
      aria-busy={props.ready ? "false" : "true"}
      onAnimationStart={handleAnimationStart}
      onAnimationEnd={handleAnimationEnd}
    >
      <span class="sr-only">{props.label ?? t("webClient.loading")}</span>
      <div class="app-loading-stage">
        <AppLogo variant="production" animation="blink" class="app-loading-logo" />
        <p class="app-loading-status">
          {props.title ?? <For each={[status()]}>{(line) => <span class="app-loading-line">{t(line)}</span>}</For>}
        </p>
      </div>
    </main>
  );
}
