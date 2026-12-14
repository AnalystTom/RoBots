import { chiefOfStaffNeedsYouCount } from "@openbot/contracts/ipc";
import { createEffect, createSignal, untrack } from "solid-js";
import type { ChiefOfStaffPort } from "./chief-of-staff-port";

export function createChiefOfStaffNeedsYouCount(
  serverId: () => string | null,
  calls: () => ChiefOfStaffPort,
): () => number {
  const [count, setCount] = createSignal(0);
  createEffect(serverId, (server) => {
    setCount(0);
    if (server === null) return;
    let live = true;
    let request = 0;
    const port = untrack(calls);
    const refresh = (needsYou: number | null) => {
      const current = ++request;
      if (needsYou !== null) {
        setCount(needsYou);
        return;
      }
      void port.storage.getChiefOfStaff(server).then(
        (snapshot) => {
          if (live && request === current) setCount(snapshot ? chiefOfStaffNeedsYouCount(snapshot) : 0);
        },
        () => undefined,
      );
    };
    refresh(null);
    const stop = port.onChiefOfStaffChanged(server, refresh);
    return () => {
      live = false;
      stop();
    };
  });
  return count;
}
