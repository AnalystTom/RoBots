import type { ChiefOfStaffItem, ChiefOfStaffItemKind } from "@openbot/contracts/ipc";
import { useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import Crown from "lucide-react-native/icons/crown";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { type ReactNode, useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useChiefOfStaff } from "@/features/chief-of-staff/model/use-chief-of-staff";
import { ServerLoadFailedView } from "@/features/servers/components/server-load-failed-view";
import { ServerUnavailableView } from "@/features/servers/components/server-unavailable-view";
import { useServerUnavailableCause } from "@/features/servers/model/server-unavailable-cause";
import { LargeTitleScrollView } from "@/shared/components/large-title";
import { useText } from "@/shared/lib/text";

const EMPTY_ICON_SIZE = 32;

function ChiefOfStaffNote({ children }: { children: string }) {
  return (
    <View className="px-4 pt-2">
      <Typography.Paragraph className="text-text-secondary">{children}</Typography.Paragraph>
    </View>
  );
}

function kindText(kind: ChiefOfStaffItemKind, t: ReturnType<typeof useText>["t"]): string {
  switch (kind) {
    case "opportunity":
      return t("mobile.server.chiefOfStaff.kind.opportunity");
    case "decision":
      return t("mobile.server.chiefOfStaff.kind.decision");
    case "risk":
      return t("mobile.server.chiefOfStaff.kind.risk");
    case "needs_input":
      return t("mobile.server.chiefOfStaff.kind.needs_input");
  }
}

export function ServerChiefOfStaffScreen() {
  const { t } = useText();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const {
    server,
    online,
    supported,
    busy,
    query,
    lookNow,
    toggleReportingAgent,
    workOnItem,
    setStatus,
    setFeedback,
    openAgent,
  } = useChiefOfStaff(serverId);
  const unavailable = useServerUnavailableCause(serverId, (checks) => checks.canUseChiefOfStaff(serverId), "member");
  const [refreshing, setRefreshing] = useState(false);
  const [muted] = useThemeColor(["muted"]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void query.refetch().finally(() => setRefreshing(false));
  }, [query]);

  const title = t("mobile.app.route.chiefOfStaff");
  const snapshot = query.data;
  const showsContent = snapshot !== undefined && (unavailable === null || unavailable === "offline");
  const needsYou = snapshot?.items.filter((item) => item.status === "needs_you") ?? [];
  const working = snapshot?.items.filter((item) => item.status === "working") ?? [];
  const done = snapshot?.items.filter((item) => item.status === "done") ?? [];

  const renderItem = (item: ChiefOfStaffItem) => {
    const primarySource = item.sourceAgents[0];
    return (
      <View key={item.id} className="rounded-2xl border border-border bg-surface p-4 gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <Typography className="text-xs font-semibold uppercase text-text-secondary">
            {kindText(item.kind, t)}
          </Typography>
          {item.sourceAgents.length > 0 ? (
            <Typography className="text-xs text-text-secondary">
              {t("mobile.server.chiefOfStaff.from", {
                agents: item.sourceAgents.map((source) => source.agentName).join(", "),
              })}
            </Typography>
          ) : null}
        </View>
        <Typography.Heading className="text-base font-semibold text-text-primary">{item.title}</Typography.Heading>
        {item.summary ? (
          <Typography.Paragraph className="text-text-secondary">{item.summary}</Typography.Paragraph>
        ) : null}
        {item.recommendation ? (
          <Typography className="text-xs text-text-secondary">
            {t("mobile.server.chiefOfStaff.recommendation", { text: item.recommendation })}
          </Typography>
        ) : null}
        <View className="flex-row flex-wrap gap-2 pt-1">
          {item.status !== "done" ? (
            <Pressable
              disabled={!online || busy}
              onPress={() => void workOnItem(item)}
              className="rounded-full bg-accent px-3.5 py-2"
            >
              <Typography className="text-xs font-semibold text-accent-foreground">
                {item.status === "working"
                  ? t("mobile.server.chiefOfStaff.working")
                  : item.actionLabel || t("mobile.server.chiefOfStaff.workOnIt")}
              </Typography>
            </Pressable>
          ) : null}
          {primarySource ? (
            <Pressable
              onPress={() => openAgent(primarySource.agentId)}
              className="rounded-full border border-border px-3 py-2"
            >
              <Typography className="text-xs text-text-primary">{t("mobile.server.chiefOfStaff.openAgent")}</Typography>
            </Pressable>
          ) : null}
          <Pressable
            disabled={!online || busy}
            onPress={() => void setStatus(item.id, item.status === "done" ? "needs_you" : "done")}
            className="rounded-full border border-border px-3 py-2"
          >
            <Typography className="text-xs text-text-primary">
              {item.status === "done"
                ? t("mobile.server.chiefOfStaff.reopen")
                : t("mobile.server.chiefOfStaff.markDone")}
            </Typography>
          </Pressable>
          <Pressable
            disabled={!online || busy}
            onPress={() => void setFeedback(item, "useful")}
            className="rounded-full border border-border px-3 py-2"
          >
            <Typography className="text-xs text-text-secondary">{t("mobile.server.chiefOfStaff.useful")}</Typography>
          </Pressable>
          <Pressable
            disabled={!online || busy}
            onPress={() => void setFeedback(item, "not_useful")}
            className="rounded-full border border-border px-3 py-2"
          >
            <Typography className="text-xs text-text-secondary">{t("mobile.server.chiefOfStaff.notUseful")}</Typography>
          </Pressable>
        </View>
      </View>
    );
  };

  const note: ReactNode = !server ? (
    <ChiefOfStaffNote>{t("mobile.server.unavailable")}</ChiefOfStaffNote>
  ) : showsContent ? null : unavailable ? (
    <ServerUnavailableView
      serverId={serverId}
      cause={unavailable}
      message={
        unavailable === "update"
          ? t("mobile.server.chiefOfStaff.unsupported")
          : unavailable === "offline"
            ? t("mobile.server.chiefOfStaff.reconnect")
            : undefined
      }
    />
  ) : query.isError ? (
    <ServerLoadFailedView
      title={t("mobile.server.chiefOfStaff.loadFailed")}
      error={query.error}
      retrying={query.isFetching}
      onRetry={refresh}
    />
  ) : (
    <ChiefOfStaffNote>{t("mobile.server.chiefOfStaff.loading")}</ChiefOfStaffNote>
  );

  return (
    <LargeTitleScrollView
      title={title}
      caption={server?.name}
      renderScroll={(scrollProps, largeTitle) => (
        <ScrollView
          {...scrollProps}
          refreshControl={
            supported && online && snapshot ? <RefreshControl refreshing={refreshing} onRefresh={refresh} /> : undefined
          }
          contentContainerClassName="pb-12"
        >
          {largeTitle}
          {note}
          {showsContent && snapshot ? (
            <View className="gap-5 px-4 pt-2">
              <View className="flex-row items-center justify-between gap-3">
                <Typography className="text-xs flex-1 text-text-secondary">
                  {t("mobile.server.chiefOfStaff.subtitle")}
                </Typography>
                <Pressable
                  disabled={!online || busy}
                  onPress={() => void lookNow()}
                  className="flex-row items-center gap-1.5 rounded-full bg-accent px-4 py-2"
                >
                  <RefreshCw size={14} color="#ffffff" />
                  <Typography className="text-xs font-semibold text-accent-foreground">
                    {busy ? t("mobile.server.chiefOfStaff.looking") : t("mobile.server.chiefOfStaff.lookNow")}
                  </Typography>
                </Pressable>
              </View>

              <View className="gap-2">
                <Typography className="text-xs font-semibold uppercase text-text-secondary">
                  {t("mobile.server.chiefOfStaff.checkingIn")}
                </Typography>
                <View className="gap-2">
                  {snapshot.reports.map((report) => (
                    <View
                      key={report.agentId}
                      className="flex-row items-center justify-between rounded-xl border border-border bg-surface px-3.5 py-2.5 gap-3"
                    >
                      <Pressable onPress={() => openAgent(report.agentId)} className="flex-1">
                        <Typography.Paragraph className="font-medium text-text-primary">
                          {report.agentName}
                        </Typography.Paragraph>
                        <Typography className="text-xs text-text-secondary">
                          {report.reporting
                            ? report.summary || t("mobile.server.chiefOfStaff.noSignals")
                            : t("mobile.server.chiefOfStaff.reachesDirectly")}
                        </Typography>
                      </Pressable>
                      <Pressable
                        disabled={!online || busy || snapshot.config.chiefAgentId === report.agentId}
                        onPress={() => toggleReportingAgent(report.agentId)}
                        className="rounded-full border border-border px-3 py-1.5"
                      >
                        <Typography className="text-xs text-text-primary">
                          {report.reporting
                            ? t("mobile.server.chiefOfStaff.reporting")
                            : t("mobile.server.chiefOfStaff.direct")}
                        </Typography>
                      </Pressable>
                    </View>
                  ))}
                </View>
              </View>

              <View className="gap-3">
                <Typography className="text-xs font-semibold uppercase text-text-secondary">
                  {t("mobile.server.chiefOfStaff.needsYou")}
                </Typography>
                {needsYou.length === 0 ? (
                  <View className="items-center gap-2 rounded-2xl border border-border bg-surface px-6 py-8">
                    <Crown color={String(muted)} size={EMPTY_ICON_SIZE} />
                    <Typography.Paragraph className="text-center text-text-secondary">
                      {t("mobile.server.chiefOfStaff.empty")}
                    </Typography.Paragraph>
                  </View>
                ) : (
                  needsYou.map(renderItem)
                )}
              </View>

              {working.length > 0 ? (
                <View className="gap-3">
                  <Typography className="text-xs font-semibold uppercase text-text-secondary">
                    {t("mobile.server.chiefOfStaff.workingOn")}
                  </Typography>
                  {working.map(renderItem)}
                </View>
              ) : null}

              {done.length > 0 ? (
                <View className="gap-3">
                  <Typography className="text-xs font-semibold uppercase text-text-secondary">
                    {t("mobile.server.chiefOfStaff.done")}
                  </Typography>
                  {done.map(renderItem)}
                </View>
              ) : null}

              {snapshot.heldBackCount > 0 && snapshot.heldBackSummary ? (
                <Typography className="text-xs text-text-secondary">
                  {t("mobile.server.chiefOfStaff.heldBack", {
                    count: snapshot.heldBackCount,
                    summary: snapshot.heldBackSummary,
                  })}
                </Typography>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      )}
    />
  );
}
