import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/window";

export const messages = {
  "window.localHostTitle": "Локальный хост RoBots",
  "window.localClientTitle": "Локальный клиент RoBots",
  "window.computerUsePermissionTitle": "Включение управления компьютером",
  "window.rendererStoppedTitle": "RoBots перестал работать",
  "window.rendererStoppedBody":
    "Окно несколько раз останавливалось. Ваши чаты сохранены, а агенты продолжают работать.",
  "window.rendererStoppedReload": "Перезагрузить",
} as const satisfies PartialTranslation<typeof source>;
