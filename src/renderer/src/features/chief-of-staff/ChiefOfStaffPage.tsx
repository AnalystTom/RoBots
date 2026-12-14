import {
  CHIEF_OF_STAFF_INTERVAL_MINUTES,
  type ChiefOfStaffAction,
  type ChiefOfStaffIntervalMinutes,
  type ChiefOfStaffItem,
  type ChiefOfStaffItemFeedback,
  type ChiefOfStaffItemKind,
  type ChiefOfStaffReportingMode,
  type ChiefOfStaffSnapshot,
} from "@openbot/contracts/ipc";
import { classifyFailure } from "@openbot/telemetry";
import {
  Button,
  Check,
  CircleAlert,
  CircleCheck,
  CircleQuestionMark,
  Crown,
  ExternalLink,
  Input,
  RefreshCw,
  Send,
  SlidersHorizontal,
  SlidingTabs,
  Sparkles,
  TriangleAlert,
  X,
} from "@openbot/ui";
import type { AgentProfile } from "@openbot/ui/data";
import { AgentAvatar } from "@openbot/ui/features/agents/AgentAvatar";
import { currentText, useText } from "@openbot/ui/text";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { actionToast } from "../../action-toast";
import { useNavigation } from "../../navigation";
import { useAgents } from "../agents/agents-context";
import { useServers } from "../servers/servers-context";
import { serverHasChiefOfStaff } from "./chief-of-staff-access";
import { type ChiefOfStaffPort, chiefOfStaffPort } from "./chief-of-staff-port";
import "./chief-of-staff.css";

type ChiefOfStaffAgent = Pick<
  AgentProfile,
  "id" | "name" | "title" | "avatarSeed" | "avatarColor" | "avatarHue" | "avatarUrl"
>;

type ChiefOfStaffTab = "briefing" | "tasks";

function kindIcon(kind: ChiefOfStaffItemKind) {
  switch (kind) {
    case "opportunity":
      return <Sparkles class="size-3.5" aria-hidden="true" />;
    case "decision":
      return <CircleAlert class="size-3.5" aria-hidden="true" />;
    case "risk":
      return <TriangleAlert class="size-3.5" aria-hidden="true" />;
    case "needs_input":
      return <CircleQuestionMark class="size-3.5" aria-hidden="true" />;
  }
}

function kindLabel(kind: ChiefOfStaffItemKind, t: ReturnType<typeof useText>["t"]): string {
  switch (kind) {
    case "opportunity":
      return t("chiefOfStaff.kind.opportunity");
    case "decision":
      return t("chiefOfStaff.kind.decision");
    case "risk":
      return t("chiefOfStaff.kind.risk");
    case "needs_input":
      return t("chiefOfStaff.kind.needs_input");
  }
}

function intervalLabel(minutes: ChiefOfStaffIntervalMinutes, t: ReturnType<typeof useText>["t"]): string {
  switch (minutes) {
    case 0:
      return t("chiefOfStaff.settings.interval.0");
    case 60:
      return t("chiefOfStaff.settings.interval.60");
    case 240:
      return t("chiefOfStaff.settings.interval.240");
    case 1440:
      return t("chiefOfStaff.settings.interval.1440");
  }
}

function formatLookedTime(iso: string | null): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  return new Date(parsed).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function ChiefOfStaffScreen(props: {
  serverId: string;
  port?: (() => ChiefOfStaffPort) | undefined;
  agents: () => readonly ChiefOfStaffAgent[];
  onOpenAgentChat?: ((agentId: string) => void) | undefined;
}) {
  const { t } = useText();
  const [snapshot, setSnapshot] = createSignal<ChiefOfStaffSnapshot | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [looking, setLooking] = createSignal(false);
  const [busyItemId, setBusyItemId] = createSignal<string | null>(null);
  const [tab, setTab] = createSignal<ChiefOfStaffTab>("briefing");
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [savingSettings, setSavingSettings] = createSignal(false);
  const [draftMode, setDraftMode] = createSignal<ChiefOfStaffReportingMode>("all");
  const [draftReportingIds, setDraftReportingIds] = createSignal<string[]>([]);
  const [draftChiefAgentId, setDraftChiefAgentId] = createSignal<string | null>(null);
  const [draftInterval, setDraftInterval] = createSignal<ChiefOfStaffIntervalMinutes>(240);
  const [promptText, setPromptText] = createSignal("");
  const [sendingPrompt, setSendingPrompt] = createSignal(false);

  const resolvePort = () => (props.port ?? chiefOfStaffPort)();

  const loadSnapshot = async (serverId: string) => {
    try {
      const next = await resolvePort().storage.getChiefOfStaff(serverId);
      setSnapshot(next);
    } catch (error) {
      const text = currentText();
      actionToast.error(text.t("chiefOfStaff.error.load"), {
        description: text.errorMessage(error, text.t("chiefOfStaff.error.load")),
        report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
      });
    } finally {
      setLoading(false);
    }
  };

  createEffect(
    () => props.serverId,
    (serverId) => {
      setLoading(true);
      void loadSnapshot(serverId);
      const port = untrack(resolvePort);
      const stop = port.onChiefOfStaffChanged(serverId, () => {
        void loadSnapshot(serverId);
      });
      return stop;
    },
  );

  const agentsById = createMemo(() => {
    const map = new Map<string, ChiefOfStaffAgent>();
    for (const agent of props.agents()) map.set(agent.id, agent);
    return map;
  });

  const reportingCount = createMemo(() => snapshot()?.reports.filter((report) => report.reporting).length ?? 0);
  const needsYouItems = createMemo(() => snapshot()?.items.filter((item) => item.status === "needs_you") ?? []);
  const workingItems = createMemo(() => snapshot()?.items.filter((item) => item.status === "working") ?? []);
  const doneItems = createMemo(() => snapshot()?.items.filter((item) => item.status === "done") ?? []);

  const openSettings = () => {
    const current = snapshot();
    if (!current) return;
    setDraftMode(current.config.reportingMode);
    setDraftReportingIds(
      current.config.reportingMode === "all"
        ? props
            .agents()
            .filter((agent) => agent.id !== current.config.chiefAgentId)
            .map((agent) => agent.id)
        : [...current.config.reportingAgentIds],
    );
    setDraftChiefAgentId(current.config.chiefAgentId);
    setDraftInterval(current.config.intervalMinutes);
    setSettingsOpen(true);
  };

  const applyAction = async (action: ChiefOfStaffAction, itemId?: string) => {
    if (action.type === "look_now") setLooking(true);
    if (itemId) setBusyItemId(itemId);
    try {
      const next = await resolvePort().storage.changeChiefOfStaff(action, props.serverId);
      setSnapshot(next);
      return next;
    } catch (error) {
      const text = currentText();
      actionToast.error(text.t("chiefOfStaff.error.action"), {
        description: text.errorMessage(error, text.t("chiefOfStaff.error.action")),
        report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
      });
      return null;
    } finally {
      if (action.type === "look_now") setLooking(false);
      if (itemId) setBusyItemId(null);
    }
  };

  const toggleDraftAgent = (agentId: string) => {
    const currentIds = new Set(draftReportingIds());
    if (currentIds.has(agentId)) currentIds.delete(agentId);
    else currentIds.add(agentId);
    setDraftMode("selected");
    setDraftReportingIds([...currentIds]);
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const next = await applyAction({
        type: "configure",
        reportingMode: draftMode(),
        reportingAgentIds: draftMode() === "selected" ? draftReportingIds() : [],
        chiefAgentId: draftChiefAgentId(),
        intervalMinutes: draftInterval(),
      });
      if (next) setSettingsOpen(false);
    } finally {
      setSavingSettings(false);
    }
  };

  const workOnItem = async (item: ChiefOfStaffItem) => {
    const updated = await applyAction({ type: "work_on_item", itemId: item.id }, item.id);
    if (!updated) return;
    const targetId = updated.config.chiefAgentId ?? item.sourceAgents[0]?.agentId ?? null;
    if (targetId) props.onOpenAgentChat?.(targetId);
  };

  const toggleFeedback = (item: ChiefOfStaffItem, feedback: ChiefOfStaffItemFeedback) => {
    const nextFeedback = item.feedback === feedback ? null : feedback;
    void applyAction({ type: "set_feedback", itemId: item.id, feedback: nextFeedback }, item.id);
  };

  const submitPrompt = async (event: SubmitEvent) => {
    event.preventDefault();
    const text = promptText().trim();
    if (!text || sendingPrompt()) return;
    const current = snapshot();
    const targetId =
      current?.config.chiefAgentId ??
      current?.reports.find((report) => report.reporting)?.agentId ??
      props.agents()[0]?.id ??
      null;
    if (!targetId) return;
    setSendingPrompt(true);
    try {
      await resolvePort().sendMessage(props.serverId, targetId, text);
      setPromptText("");
      props.onOpenAgentChat?.(targetId);
    } catch (error) {
      const i18n = currentText();
      actionToast.error(i18n.t("chiefOfStaff.error.action"), {
        description: i18n.errorMessage(error, i18n.t("chiefOfStaff.error.action")),
        report: { operation: "other", source: "action", cause_code: classifyFailure(error) },
      });
    } finally {
      setSendingPrompt(false);
    }
  };

  const renderItemCard = (item: ChiefOfStaffItem) => {
    const isBusy = () => busyItemId() === item.id;
    const primaryAgentId = () => item.sourceAgents[0]?.agentId ?? snapshot()?.config.chiefAgentId ?? null;
    return (
      <article class="cos-card" data-status={item.status} data-item-id={item.id}>
        <div class="cos-card-top">
          <div class="cos-card-badges">
            <span class="cos-kind-pill" data-kind={item.kind}>
              {kindIcon(item.kind)}
              <span>{kindLabel(item.kind, t)}</span>
            </span>
            <Show when={item.sourceAgents.length > 0}>
              <div class="cos-sources">
                <span>
                  {t("chiefOfStaff.fromAgents", {
                    agents: item.sourceAgents.map((source) => source.agentName).join(", "),
                  })}
                </span>
                <For each={item.sourceAgents}>
                  {(source) => {
                    const agent = () => agentsById().get(source.agentId);
                    return (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        class="cos-source-pill"
                        onClick={() => props.onOpenAgentChat?.(source.agentId)}
                      >
                        <Show when={agent()}>
                          {(resolved) => <AgentAvatar agent={resolved()} motion="idle" class="cos-source-avatar" />}
                        </Show>
                        <span>{source.agentName}</span>
                      </Button>
                    );
                  }}
                </For>
              </div>
            </Show>
          </div>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={isBusy()}
            onClick={() => void applyAction({ type: "remove_item", itemId: item.id }, item.id)}
            aria-label={t("chiefOfStaff.action.dismiss")}
          >
            <X class="size-3.5" aria-hidden="true" />
          </Button>
        </div>
        <h3 class="cos-card-title">{item.title}</h3>
        <Show when={item.summary}>
          <p class="cos-card-summary">{item.summary}</p>
        </Show>
        <Show when={item.recommendation}>
          <p class="cos-card-recommendation">{t("chiefOfStaff.recommendation", { text: item.recommendation })}</p>
        </Show>
        <div class="cos-card-actions">
          <div class="cos-card-actions-group">
            <Show when={item.status !== "done"}>
              <Button
                variant="default"
                size="sm"
                type="button"
                disabled={isBusy()}
                onClick={() => void workOnItem(item)}
              >
                {item.status === "working"
                  ? t("chiefOfStaff.action.working")
                  : item.actionLabel || t("chiefOfStaff.action.workOnIt")}
              </Button>
            </Show>
            <Show when={primaryAgentId()}>
              {(agentId) => (
                <Button variant="outline" size="sm" type="button" onClick={() => props.onOpenAgentChat?.(agentId())}>
                  <ExternalLink class="size-3.5" aria-hidden="true" />
                  <span>{t("chiefOfStaff.action.openAgent")}</span>
                </Button>
              )}
            </Show>
            <Show
              when={item.status !== "done"}
              fallback={
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={isBusy()}
                  onClick={() =>
                    void applyAction({ type: "set_status", itemId: item.id, status: "needs_you" }, item.id)
                  }
                >
                  {t("chiefOfStaff.action.reopen")}
                </Button>
              }
            >
              <Button
                variant="outline"
                size="sm"
                type="button"
                disabled={isBusy()}
                onClick={() => void applyAction({ type: "set_status", itemId: item.id, status: "done" }, item.id)}
              >
                <Check class="size-3.5" aria-hidden="true" />
                <span>{t("chiefOfStaff.action.markDone")}</span>
              </Button>
            </Show>
          </div>
          <div class="cos-card-actions-group">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={isBusy()}
              class={item.feedback === "useful" ? "cos-feedback-active" : undefined}
              onClick={() => toggleFeedback(item, "useful")}
            >
              <CircleCheck class="size-3.5" aria-hidden="true" />
              <span>{t("chiefOfStaff.action.useful")}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={isBusy()}
              class={item.feedback === "not_useful" ? "cos-feedback-active" : undefined}
              onClick={() => toggleFeedback(item, "not_useful")}
            >
              <span>{t("chiefOfStaff.action.notUseful")}</span>
            </Button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div class="cos-page">
      <div class="cos-scroll">
        <div class="cos-inner">
          <header class="cos-header">
            <div class="cos-title-block">
              <div class="cos-title-row">
                <Crown class="cos-title-icon" aria-hidden="true" />
                <h1 class="cos-title">{t("chiefOfStaff.title")}</h1>
              </div>
              <p class="cos-subtitle">{t("chiefOfStaff.subtitle")}</p>
              <p class="cos-meta">
                {looking()
                  ? t("chiefOfStaff.status.looking")
                  : snapshot()?.lastLookedAt
                    ? t("chiefOfStaff.status.lastLooked", {
                        time: formatLookedTime(snapshot()?.lastLookedAt ?? null),
                        count: reportingCount(),
                      })
                    : t("chiefOfStaff.status.neverLooked", { count: reportingCount() })}
              </p>
            </div>
            <div class="cos-header-actions">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => (settingsOpen() ? setSettingsOpen(false) : openSettings())}
              >
                <SlidersHorizontal class="size-3.5" aria-hidden="true" />
                <span>{t("chiefOfStaff.action.settings")}</span>
              </Button>
              <Button
                variant="default"
                size="sm"
                type="button"
                disabled={looking() || loading()}
                onClick={() => void applyAction({ type: "look_now" })}
              >
                <RefreshCw class={looking() ? "size-3.5 cos-spin" : "size-3.5"} aria-hidden="true" />
                <span>{looking() ? t("chiefOfStaff.action.looking") : t("chiefOfStaff.action.lookNow")}</span>
              </Button>
            </div>
          </header>

          <Show when={settingsOpen()}>
            <section class="cos-settings" aria-label={t("chiefOfStaff.settings.title")}>
              <h2 class="cos-settings-title">{t("chiefOfStaff.settings.title")}</h2>
              <div class="cos-settings-field">
                <span class="cos-settings-label">{t("chiefOfStaff.settings.reportingMode")}</span>
                <div class="cos-mode-row">
                  <Button
                    type="button"
                    size="sm"
                    variant={draftMode() === "all" ? "default" : "outline"}
                    onClick={() => setDraftMode("all")}
                  >
                    {t("chiefOfStaff.settings.modeAll")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={draftMode() === "selected" ? "default" : "outline"}
                    onClick={() => setDraftMode("selected")}
                  >
                    {t("chiefOfStaff.settings.modeSelected")}
                  </Button>
                </div>
              </div>

              <div class="cos-settings-field">
                <span class="cos-settings-label">{t("chiefOfStaff.settings.reportingList")}</span>
                <div class="cos-agent-toggle-list">
                  <For each={props.agents()}>
                    {(agent) => {
                      const isReporting = () =>
                        draftChiefAgentId() !== agent.id &&
                        (draftMode() === "all" || draftReportingIds().includes(agent.id));
                      return (
                        <div class="cos-agent-toggle-row">
                          <div class="cos-agent-toggle-info">
                            <AgentAvatar agent={agent} motion="idle" class="cos-source-avatar" />
                            <span class="cos-agent-toggle-name">{agent.name}</span>
                          </div>
                          <Button
                            variant={isReporting() ? "default" : "outline"}
                            size="sm"
                            type="button"
                            disabled={draftChiefAgentId() === agent.id}
                            onClick={() => toggleDraftAgent(agent.id)}
                          >
                            {isReporting()
                              ? t("chiefOfStaff.settings.reportingToggle")
                              : t("chiefOfStaff.settings.directToggle")}
                          </Button>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </div>

              <div class="cos-settings-field">
                <span class="cos-settings-label">{t("chiefOfStaff.settings.chiefAgent")}</span>
                <div class="cos-mode-row">
                  <Button
                    type="button"
                    size="sm"
                    variant={draftChiefAgentId() === null ? "default" : "outline"}
                    onClick={() => setDraftChiefAgentId(null)}
                  >
                    {t("chiefOfStaff.settings.chiefAgentAuto")}
                  </Button>
                  <For each={props.agents()}>
                    {(agent) => (
                      <Button
                        type="button"
                        size="sm"
                        variant={draftChiefAgentId() === agent.id ? "default" : "outline"}
                        onClick={() => setDraftChiefAgentId(agent.id)}
                      >
                        {agent.name}
                      </Button>
                    )}
                  </For>
                </div>
              </div>

              <div class="cos-settings-field">
                <span class="cos-settings-label">{t("chiefOfStaff.settings.schedule")}</span>
                <div class="cos-mode-row">
                  <For each={CHIEF_OF_STAFF_INTERVAL_MINUTES}>
                    {(minutes) => (
                      <Button
                        type="button"
                        size="sm"
                        variant={draftInterval() === minutes ? "default" : "outline"}
                        onClick={() => setDraftInterval(minutes)}
                      >
                        {intervalLabel(minutes, t)}
                      </Button>
                    )}
                  </For>
                </div>
              </div>

              <div class="cos-settings-footer">
                <Button variant="ghost" size="sm" type="button" onClick={() => setSettingsOpen(false)}>
                  {t("chiefOfStaff.action.cancel")}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  type="button"
                  disabled={savingSettings()}
                  onClick={() => void saveSettings()}
                >
                  {t("chiefOfStaff.action.saveSettings")}
                </Button>
              </div>
            </section>
          </Show>

          <SlidingTabs.Root
            class="cos-tabs-root"
            value={tab()}
            onChange={(value: string) => setTab(value === "tasks" ? "tasks" : "briefing")}
          >
            <SlidingTabs.List>
              <SlidingTabs.Trigger value="briefing">
                <span>{t("chiefOfStaff.tab.briefing")}</span>
                <Show when={needsYouItems().length > 0}>
                  <span class="cos-tab-badge">{needsYouItems().length}</span>
                </Show>
              </SlidingTabs.Trigger>
              <SlidingTabs.Trigger value="tasks">
                <span>{t("chiefOfStaff.tab.tasks")}</span>
                <Show when={workingItems().length + doneItems().length > 0}>
                  <span class="cos-tab-badge">{needsYouItems().length + workingItems().length}</span>
                </Show>
              </SlidingTabs.Trigger>
            </SlidingTabs.List>
          </SlidingTabs.Root>

          <section class="cos-section">
            <div class="cos-section-header">
              <h2 class="cos-section-title">{t("chiefOfStaff.section.checkingIn")}</h2>
            </div>
            <Show
              when={(snapshot()?.reports.length ?? 0) > 0}
              fallback={
                <div class="cos-empty">
                  <p class="cos-empty-body">{t("chiefOfStaff.section.noAgents")}</p>
                </div>
              }
            >
              <div class="cos-roster">
                <For each={snapshot()?.reports ?? []}>
                  {(report) => {
                    const agent = () => agentsById().get(report.agentId);
                    return (
                      <Button
                        type="button"
                        variant="ghost"
                        class="cos-agent-chip"
                        onClick={() => props.onOpenAgentChat?.(report.agentId)}
                      >
                        <Show when={agent()}>
                          {(resolved) => <AgentAvatar agent={resolved()} motion="idle" class="cos-agent-chip-avatar" />}
                        </Show>
                        <div class="cos-agent-chip-body">
                          <span class="cos-agent-chip-name">{report.agentName}</span>
                          <span class="cos-agent-chip-status">
                            {report.reporting
                              ? report.summary || t("chiefOfStaff.report.noSignals")
                              : t("chiefOfStaff.report.reachesDirectly")}
                          </span>
                        </div>
                        <Show
                          when={report.reporting}
                          fallback={<span class="cos-agent-chip-direct">{t("chiefOfStaff.report.direct")}</span>}
                        >
                          <Show when={report.signalCount > 0}>
                            <span class="cos-agent-chip-signal">
                              {t("chiefOfStaff.report.signals", { count: report.signalCount })}
                            </span>
                          </Show>
                        </Show>
                      </Button>
                    );
                  }}
                </For>
              </div>
            </Show>
          </section>

          <Show when={tab() === "briefing"}>
            <section class="cos-section">
              <div class="cos-section-header">
                <h2 class="cos-section-title">
                  {needsYouItems().length === 1
                    ? t("chiefOfStaff.section.needsYouOne")
                    : needsYouItems().length > 1
                      ? t("chiefOfStaff.section.needsYouHeading", { count: needsYouItems().length })
                      : t("chiefOfStaff.section.needsYou")}
                </h2>
              </div>
              <Show
                when={needsYouItems().length > 0}
                fallback={
                  <div class="cos-empty">
                    <h3 class="cos-empty-title">{t("chiefOfStaff.section.allClear")}</h3>
                    <p class="cos-empty-body">{t("chiefOfStaff.section.allClearBody")}</p>
                  </div>
                }
              >
                <div class="cos-items">
                  <For each={needsYouItems()}>{renderItemCard}</For>
                </div>
              </Show>
            </section>

            <Show when={workingItems().length > 0}>
              <section class="cos-section">
                <div class="cos-section-header">
                  <h2 class="cos-section-title">{t("chiefOfStaff.section.workingOn")}</h2>
                </div>
                <div class="cos-items">
                  <For each={workingItems()}>{renderItemCard}</For>
                </div>
              </section>
            </Show>

            <Show when={(snapshot()?.heldBackCount ?? 0) > 0 && snapshot()?.heldBackSummary}>
              <p class="cos-held-back">
                {t("chiefOfStaff.section.heldBack", {
                  count: snapshot()?.heldBackCount ?? 0,
                  summary: snapshot()?.heldBackSummary ?? "",
                })}
              </p>
            </Show>
          </Show>

          <Show when={tab() === "tasks"}>
            <section class="cos-section">
              <div class="cos-section-header">
                <h2 class="cos-section-title">{t("chiefOfStaff.section.needsYou")}</h2>
              </div>
              <Show
                when={needsYouItems().length > 0}
                fallback={
                  <div class="cos-empty">
                    <p class="cos-empty-body">{t("chiefOfStaff.section.allClearBody")}</p>
                  </div>
                }
              >
                <div class="cos-items">
                  <For each={needsYouItems()}>{renderItemCard}</For>
                </div>
              </Show>
            </section>

            <Show when={workingItems().length > 0}>
              <section class="cos-section">
                <div class="cos-section-header">
                  <h2 class="cos-section-title">{t("chiefOfStaff.section.workingOn")}</h2>
                </div>
                <div class="cos-items">
                  <For each={workingItems()}>{renderItemCard}</For>
                </div>
              </section>
            </Show>

            <Show when={doneItems().length > 0}>
              <section class="cos-section">
                <div class="cos-section-header">
                  <h2 class="cos-section-title">{t("chiefOfStaff.section.done")}</h2>
                </div>
                <div class="cos-items">
                  <For each={doneItems()}>{renderItemCard}</For>
                </div>
              </section>
            </Show>
          </Show>
        </div>
      </div>

      <div class="cos-composer">
        <form class="cos-composer-form" onSubmit={(event) => void submitPrompt(event)}>
          <Input
            type="text"
            class="cos-composer-input"
            value={promptText()}
            placeholder={t("chiefOfStaff.composer.placeholder")}
            disabled={sendingPrompt() || props.agents().length === 0}
            onValueChange={setPromptText}
          />
          <Button
            variant="default"
            size="sm"
            type="submit"
            disabled={sendingPrompt() || !promptText().trim() || props.agents().length === 0}
          >
            <Send class="size-3.5" aria-hidden="true" />
            <span>{t("chiefOfStaff.composer.send")}</span>
          </Button>
        </form>
      </div>
    </div>
  );
}

function DesktopChiefOfStaff(props: { serverId: string }) {
  const { agentList } = useAgents();
  const { activeServerId } = useServers();
  const { selectAgent } = useNavigation();
  const visibleAgents = () => (activeServerId() === props.serverId ? agentList() : []);
  return (
    <ChiefOfStaffScreen
      serverId={props.serverId}
      agents={visibleAgents}
      onOpenAgentChat={(agentId) => selectAgent(agentId)}
    />
  );
}

export function ChiefOfStaffPage(props: { serverId: string }) {
  const { servers } = useServers();
  const shownServerId = () => {
    const server = servers().find((entry) => entry.id === props.serverId);
    return serverHasChiefOfStaff(server) ? server.id : null;
  };
  return (
    <Show when={shownServerId()} keyed>
      {(serverId) => <DesktopChiefOfStaff serverId={serverId} />}
    </Show>
  );
}
