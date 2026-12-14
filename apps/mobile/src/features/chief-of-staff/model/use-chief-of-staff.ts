import type {
  ChiefOfStaffAction,
  ChiefOfStaffItem,
  ChiefOfStaffItemFeedback,
  ChiefOfStaffItemStatus,
  ChiefOfStaffSnapshot,
} from "@openbot/contracts/ipc";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useCallback, useState } from "react";
import { showFailureAlert } from "@/features/analytics/failure-reports";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { showsOnline } from "@/features/workspace/model/server-status";
import { currentText } from "@/shared/lib/text";

export function useChiefOfStaff(serverId: string) {
  const queryScope = useQueryScope();
  const queryClient = useQueryClient();
  const { loadChiefOfStaff, changeChiefOfStaff } = useMobileWorkspaceActions();
  const server = useMobileWorkspaceSelector((workspace) => workspace.servers.find((item) => item.id === serverId));
  const supported = useMobileWorkspaceSelector((workspace) => workspace.canUseChiefOfStaff(serverId));
  const online = showsOnline(server);
  const [busy, setBusy] = useState(false);
  const queryKey = queryKeys.serverChiefOfStaff(queryScope, serverId);
  const query = useQuery({
    queryKey,
    queryFn: () => loadChiefOfStaff(serverId),
    enabled: online && supported,
    retry: false,
    staleTime: 0,
  });

  const change = useCallback(
    async (action: ChiefOfStaffAction): Promise<ChiefOfStaffSnapshot | null> => {
      const key = queryKeys.serverChiefOfStaff(queryScope, serverId);
      setBusy(true);
      try {
        const next = await changeChiefOfStaff(action, serverId);
        queryClient.setQueryData(key, next);
        return next;
      } catch (error) {
        void queryClient.invalidateQueries({ queryKey: key, exact: true });
        const { t, errorMessage } = currentText();
        showFailureAlert(
          error,
          "other",
          t("mobile.server.chiefOfStaff.changeFailed"),
          errorMessage(error, t("mobile.server.chiefOfStaff.changeFailed")),
        );
        return null;
      } finally {
        setBusy(false);
      }
    },
    [queryClient, queryScope, serverId, changeChiefOfStaff],
  );

  const lookNow = useCallback(() => change({ type: "look_now" }), [change]);

  const toggleReportingAgent = useCallback(
    (agentId: string) => {
      const current = query.data;
      if (!current) return;
      const reportingIds = new Set(
        current.config.reportingMode === "all"
          ? current.reports.filter((report) => report.reporting).map((report) => report.agentId)
          : current.config.reportingAgentIds,
      );
      if (reportingIds.has(agentId)) reportingIds.delete(agentId);
      else reportingIds.add(agentId);
      void change({
        type: "configure",
        reportingMode: "selected",
        reportingAgentIds: [...reportingIds],
        chiefAgentId: current.config.chiefAgentId,
        intervalMinutes: current.config.intervalMinutes,
      });
    },
    [query.data, change],
  );

  const openAgent = useCallback(
    (agentId: string) => {
      router.push({ pathname: "/chat/[agentId]", params: { agentId, serverId } });
    },
    [serverId],
  );

  const workOnItem = useCallback(
    async (item: ChiefOfStaffItem) => {
      const next = await change({ type: "work_on_item", itemId: item.id });
      if (!next) return;
      const targetId = next.config.chiefAgentId ?? item.sourceAgents[0]?.agentId ?? null;
      if (targetId) openAgent(targetId);
    },
    [change, openAgent],
  );

  const setStatus = useCallback(
    (itemId: string, status: ChiefOfStaffItemStatus) => change({ type: "set_status", itemId, status }),
    [change],
  );

  const setFeedback = useCallback(
    (item: ChiefOfStaffItem, feedback: ChiefOfStaffItemFeedback) =>
      change({ type: "set_feedback", itemId: item.id, feedback: item.feedback === feedback ? null : feedback }),
    [change],
  );

  const removeItem = useCallback((itemId: string) => change({ type: "remove_item", itemId }), [change]);

  return {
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
    removeItem,
    openAgent,
  };
}
