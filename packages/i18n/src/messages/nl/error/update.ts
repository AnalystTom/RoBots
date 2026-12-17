import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Updates zijn beschikbaar in geïnstalleerde desktopbuilds.",
  "error.update.notReady": "Er is geen update klaar om te installeren.",
  "error.update.restartFailed": "RoBots kon niet herstarten om de update te installeren.",
  "error.update.downloadStalled": "De download van de update reageert niet meer. Probeer het opnieuw.",
  "error.update.downloadStopped":
    "De download van de update is gestopt. Controleer de internetverbinding en probeer het opnieuw.",
  "error.update.installFailed":
    "Kan de update niet installeren. Stop RoBots, open het opnieuw en probeer het nog eens.",
  "error.update.notInstalled":
    "Bij de laatste herstart is de update niet geïnstalleerd. Start opnieuw om het nog eens te proberen.",
  "error.update.notInstalledAgain":
    "De update is opnieuw niet geïnstalleerd. Start opnieuw om de downloadpagina te openen en installeer RoBots vanaf daar.",
  "error.update.needsAdministrator":
    "RoBots kon de update niet zelf installeren, omdat macOS om een beheerderswachtwoord vraagt om RoBots te vervangen. Klik op deze computer op Herstarten en voer dan het wachtwoord in.",
  "error.update.downloadFailed": "Kan de update niet downloaden. Probeer het opnieuw.",
  "error.update.signatureNotConfirmed":
    "RoBots kan de update niet verifiëren. Probeer het opnieuw. Blijft deze fout terugkomen, download RoBots dan via github.com/AnalystTom/RoBots/releases.",
  "error.update.checkFailed": "Kan niet controleren op updates. Probeer het opnieuw.",
  "error.update.checkStalled": "De controle op updates reageert niet meer. Probeer het opnieuw.",
  "error.update.checkOffline":
    "Kan de updateservice niet bereiken. Controleer je internetverbinding en probeer het opnieuw.",
  "error.update.checkUnavailable":
    "De updateservice reageerde niet. RoBots probeert het over een paar minuten zelf opnieuw.",
  "error.update.checkNoRelease":
    "Er is geen gepubliceerde update gevonden voor dit platform. RoBots probeert het over een paar minuten zelf opnieuw.",
  "error.update.managedByNix": "Nix installeert updates voor deze kopie van RoBots. Werk hem bij met Nix.",
  "error.update.managedByHost":
    "Updates op deze Mac worden door de host geïnstalleerd. De update blijft klaarstaan tot het onderhoud van de host draait.",
  "error.update.siblingSession":
    "Er draait nog een andere RoBots-sessie vanuit deze app. Stop RoBots eerst in alle andere macOS-gebruikersaccounts en installeer de update dan opnieuw.",
  "error.update.siblingSessionSameAccount":
    "Er draait nog een ander RoBots-proces in dit gebruikersaccount. Stop het en installeer de update dan opnieuw.",
  "error.update.siblingCheckFailed":
    "Kan andere RoBots-sessies niet controleren. Probeer het opnieuw voordat je installeert.",
  "error.update.readOnlyLocation":
    "RoBots kan vanaf deze locatie geen updates installeren. Sluit RoBots af. Sleep RoBots in de Finder naar de map Apps (staat het er al, sleep het er dan uit en weer in). Open RoBots daarna en installeer de update opnieuw.",
  "error.update.appImageMissing":
    "RoBots kan de update niet installeren, omdat het AppImage-bestand is verplaatst, hernoemd of vervangen. Sluit RoBots af en open het AppImage-bestand opnieuw.",
  "error.update.appImageReadOnly":
    "RoBots kan geen updates installeren in de map van het AppImage-bestand. Sluit RoBots af, verplaats het AppImage-bestand naar een map in je thuismap, open het en installeer de update opnieuw.",
  "error.update.remoteDisabled": "Updates door serverbeheerders staan uit op deze computer.",
  "error.update.restartStarted": "RoBots herstart al om de update te installeren.",
  "error.update.alreadyRestarting": "RoBots herstart al.",
} as const satisfies PartialTranslation<typeof source>;
