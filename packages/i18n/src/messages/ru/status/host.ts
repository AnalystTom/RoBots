import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Этот RoBots зарегистрирован, теперь к нему есть доступ через WebRTC.",
  "status.host.keyRotated": "Ключ сервера изменён. Связанные устройства остаются связанными.",
  "status.host.identityUpdated": "Идентификатор сервера изменён.",
  "status.host.starting": "Хост WebRTC запускается…",
  "status.host.ready": "Этот RoBots готов к подключениям через WebRTC.",
  "status.host.signalLost": "Другие устройства сейчас не могут подключиться к этому RoBots. Он подключается снова.",
  "status.host.stopping": "Перевод этого RoBots в приватный режим…",
  "status.host.private": "Этот RoBots закрыт для подключений.",
  "status.host.removed": "Этот RoBots удалён из вашего аккаунта. Опубликуйте его снова, чтобы открыть доступ.",
} as const satisfies PartialTranslation<typeof source>;
