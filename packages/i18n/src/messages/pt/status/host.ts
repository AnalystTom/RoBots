import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Este RoBots foi cadastrado para acesso via WebRTC.",
  "status.host.keyRotated": "Chave do servidor alterada. Os dispositivos pareados continuam pareados.",
  "status.host.identityUpdated": "A identidade do servidor foi atualizada.",
  "status.host.starting": "Iniciando o anfitrião WebRTC…",
  "status.host.ready": "Este RoBots está preparado para conexões WebRTC.",
  "status.host.signalLost":
    "Outros dispositivos não conseguem acessar este RoBots agora. Ele está se conectando novamente.",
  "status.host.stopping": "Deixando este RoBots privado…",
  "status.host.private": "Este RoBots está privado.",
  "status.host.removed": "Este RoBots foi removido da sua conta. Publique-o novamente para compartilhá-lo.",
} as const satisfies PartialTranslation<typeof source>;
