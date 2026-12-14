import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/window";

export const messages = {
  "window.localHostTitle": "Anfitrião local do RoBots",
  "window.localClientTitle": "RoBots · Cliente local",
  "window.computerUsePermissionTitle": "Ativar o Uso do computador",
  "window.rendererStoppedTitle": "O RoBots parou de funcionar",
  "window.rendererStoppedBody":
    "A janela parou várias vezes. Suas conversas estão salvas e seus agentes continuam trabalhando.",
  "window.rendererStoppedReload": "Recarregar",
} as const satisfies PartialTranslation<typeof source>;
