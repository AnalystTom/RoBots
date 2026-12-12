import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "RoBots kan niet starten",
  "startup.failedBody":
    "{message}\n\nJe lokale gegevens zijn niet gereset of overschreven. Bekijk de handleiding voor probleemoplossing voor herstelstappen.",
  "startup.archiveChangedTitle": "RoBots-bestanden zijn gewijzigd",
  "startup.archiveChangedBody":
    "Een ander programma heeft het RoBots-bestand app.asar gewijzigd. RoBots werkt nu, maar opent niet meer nadat je het afsluit.\n\nInstalleer RoBots opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.archiveChangedDownload": "RoBots downloaden",
  "startup.filesDamagedBody":
    "Sommige RoBots-bestanden zijn beschadigd of ontbreken.\n\nInstalleer RoBots opnieuw om het te herstellen. Je lokale gegevens blijven bewaard.",
  "startup.newerDataUpdatingTitle": "RoBots wordt bijgewerkt",
  "startup.newerDataUpdatingBody":
    "Een nieuwere versie van RoBots heeft je gegevens opgeslagen. RoBots installeert de nieuwste versie en opent daarna opnieuw.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataTitle": "Installeer de nieuwste RoBots",
  "startup.newerDataBody":
    "Een nieuwere versie van RoBots heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. Installeer de nieuwste versie om je gegevens te openen.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataDownload": "RoBots downloaden",
  "startup.newerDataGuide": "Gids openen",
  "startup.newerDataQuit": "Stoppen",
  "startup.newerDataLoopTitle": "De nieuwste RoBots opende niet",
  "startup.newerDataLoopBody":
    "Een nieuwere versie van RoBots heeft je gegevens opgeslagen, en deze versie ({version}) kan ze niet openen. RoBots {loopVersion} stopte meerdere keren achter elkaar voordat het opende, dus het wordt niet opnieuw geïnstalleerd.\n\nInstalleer een versie nieuwer dan {loopVersion} zodra er een beschikbaar is. Open de gids voor hulp.\n\nJe lokale gegevens zijn niet gereset of overschreven.",
  "startup.newerDataReleases": "Versies tonen",
  "startup.recoveryWindowTitle": "RoBots-herstel",
  "startup.recoveryTitle": "RoBots is niet geopend",
  "startup.recoveryBody": {
    one: "RoBots {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
    other:
      "RoBots {version} stopte voordat het openging, {count} keer achter elkaar. Je lokale gegevens zijn niet gewist of overschreven.",
  },
  "startup.recoveryHint":
    "Probeer het opnieuw, of installeer de laatste versie die wel opende. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryHintLatest":
    "RoBots vond geen eerdere versie die je gegevens kan openen. Probeer het opnieuw, of installeer de nieuwste versie. Exporteer voor hulp de diagnose en stuur het bestand mee met je melding.",
  "startup.recoveryRetry": "Opnieuw",
  "startup.recoveryPreviousVersion": "Vorige versie downloaden",
  "startup.recoveryLatestVersion": "Nieuwste versie downloaden",
  "startup.recoveryExportDiagnostics": "Diagnose exporteren",
  "startup.recoveryOpenDataFolder": "Gegevensmap openen",
  "startup.recoveryQuit": "Stoppen",
  "startup.recoveryDiagnosticsSaved": "Het diagnosebestand is opgeslagen.",
  "startup.recoveryActionFailed": "RoBots kon deze actie niet uitvoeren.",
  "startup.databaseCheckTitle": "Database controleren",
  "startup.databaseCheckBody":
    "RoBots controleert je gegevens voordat het opent. Bij een grote database kan dit een paar minuten duren.",
} as const satisfies PartialTranslation<typeof source>;
