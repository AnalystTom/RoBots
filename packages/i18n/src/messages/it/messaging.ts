import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/messaging";

export const messages = {
  "messaging.help.invalid_token":
    "Slack non accetta più RoBots in questo workspace, forse perché è stato disinstallato. Riconnetti il workspace.",
  "messaging.help.secret_storage_unavailable":
    "RoBots non riesce a leggere i token salvati su questo computer. Disconnetti il workspace e poi riconnettilo.",
  "messaging.help.relay_unavailable":
    "RoBots non può ricevere eventi Slack su questo computer. Accedi, dai un nome a questo computer nelle impostazioni del server e tieni RoBots aperto.",
  "messaging.help.not_linked": "Questo workspace non è collegato a questo server. Seleziona Riconnetti per collegarlo.",
  "messaging.discordHelp.invalid_token":
    "Discord non accetta più RoBots in questo server Discord, forse perché è stato rimosso. Riconnetti il server Discord.",
  "messaging.discordHelp.secret_storage_unavailable":
    "RoBots non riesce a leggere i token salvati su questo computer. Disconnetti il server Discord e poi riconnettilo.",
  "messaging.discordHelp.relay_unavailable":
    "RoBots non può ricevere eventi Discord su questo computer. Accedi, dai un nome a questo computer nelle impostazioni del server e tieni RoBots aperto.",
  "messaging.discordHelp.not_linked":
    "Questo server Discord non è collegato a questo server RoBots. Seleziona Riconnetti per collegarlo.",
} as const satisfies PartialTranslation<typeof source>;
