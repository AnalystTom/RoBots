import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface ChiefOfStaffPort {
  storage: Pick<OpenBotDesktopApi["storage"], "getChiefOfStaff" | "changeChiefOfStaff">;
  onChiefOfStaffChanged: (serverId: string, listener: (needsYou: number | null) => void) => () => void;
  sendMessage: (serverId: string, agentId: string, text: string) => Promise<void>;
}

export function chiefOfStaffPort(): ChiefOfStaffPort {
  const api = window.openbot;
  return {
    storage: api.storage,
    onChiefOfStaffChanged: (serverId, listener) => {
      const stop = api.agent.onScopedEvent((scoped) => {
        if (scoped.serverId !== serverId) return;
        if (scoped.event.type === "chief-of-staff-changed") listener(scoped.event.needsYou);
        if (scoped.event.type === "agent-access-changed" || scoped.event.type === "agents-changed") listener(null);
      });
      let online = true;
      const stopServers = api.servers.onEvent((servers) => {
        const next = servers.some((server) => server.id === serverId && server.state === "online");
        if (next && !online) listener(null);
        online = next;
      });
      return () => {
        stop();
        stopServers();
      };
    },
    sendMessage: async (serverId, agentId, text) => {
      await api.agent.sendMessage({ agentId, text, clientMessageId: crypto.randomUUID() }, serverId);
    },
  };
}
