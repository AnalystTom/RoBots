import { subscribe } from "node:diagnostics_channel";

export const HOST_HEARTBEAT_SILENCE_MS = 45_000;

const UNDICI_HEARTBEAT_CHANNELS = ["undici:websocket:ping", "undici:websocket:pong"] as const;
const heardFrom = new WeakMap<WebSocket, () => void>();
let undiciHeartbeatsObserved = false;

function heartbeatSocket(message: unknown): WebSocket | null {
  if (typeof message !== "object" || message === null || !("websocket" in message)) return null;
  return message.websocket instanceof WebSocket ? message.websocket : null;
}

function observeUndiciHeartbeats(): void {
  if (undiciHeartbeatsObserved) return;
  undiciHeartbeatsObserved = true;
  for (const channel of UNDICI_HEARTBEAT_CHANNELS) {
    subscribe(channel, (message) => {
      const socket = heartbeatSocket(message);
      if (socket) heardFrom.get(socket)?.();
    });
  }
}

export function onWebSocketSilence(
  socket: WebSocket,
  onSilent: () => void,
  silenceMs: number = HOST_HEARTBEAT_SILENCE_MS,
): () => void {
  observeUndiciHeartbeats();
  let lastHeardAt = Date.now();
  const heard = () => {
    lastHeardAt = Date.now();
  };
  heardFrom.set(socket, heard);
  socket.addEventListener("message", heard);
  socket.addEventListener("ping", heard);
  socket.addEventListener("pong", heard);
  const stop = () => {
    clearInterval(check);
    heardFrom.delete(socket);
    socket.removeEventListener("message", heard);
    socket.removeEventListener("ping", heard);
    socket.removeEventListener("pong", heard);
  };
  const check = setInterval(
    () => {
      if (Date.now() - lastHeardAt < silenceMs) return;
      stop();
      onSilent();
    },
    Math.max(1_000, Math.floor(silenceMs / 3)),
  );
  check.unref?.();
  return stop;
}
