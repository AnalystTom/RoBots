import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "RoBots konnte nicht starten",
  "startup.failedBody":
    "{message}\n\nDeine lokalen Daten wurden weder zurückgesetzt noch überschrieben. Schritte zur Wiederherstellung findest du in der Anleitung zur Fehlerbehebung.",
  "startup.damagedDataBody":
    "Die RoBots-Daten auf diesem Computer sind beschädigt, und RoBots kann sie nicht öffnen. Deine lokalen Daten wurden weder zurückgesetzt noch überschrieben.\n\nLösche den RoBots-Datenordner nicht. Erstelle eine Kopie davon, bevor du es erneut versuchst. Wenn RoBots nach mehreren Versuchen nicht öffnet, zeigt es ein Wiederherstellungsfenster. Dort kannst du die Diagnosedaten exportieren und die Datei mit deinem Bericht senden.",
  "startup.archiveChangedTitle": "RoBots-Dateien wurden geändert",
  "startup.archiveChangedBody":
    "Ein anderes Programm hat die RoBots-Datei app.asar geändert. RoBots läuft jetzt, startet aber nicht mehr, wenn du es beendest.\n\nInstalliere RoBots erneut, um es zu reparieren. Deine lokalen Daten bleiben erhalten.",
  "startup.archiveChangedDownload": "RoBots laden",
  "startup.filesDamagedBody":
    "Einige RoBots-Dateien sind beschädigt oder fehlen.\n\nInstalliere RoBots erneut, um es zu reparieren. Deine lokalen Daten bleiben erhalten.",
  "startup.newerDataUpdatingTitle": "RoBots wird aktualisiert",
  "startup.newerDataUpdatingBody":
    "Eine neuere Version von RoBots hat deine Daten gespeichert. RoBots installiert die neueste Version und startet dann neu.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataTitle": "Neueste RoBots-Version installieren",
  "startup.newerDataBody":
    "Eine neuere Version von RoBots hat deine Daten gespeichert, und diese Version ({version}) kann sie nicht öffnen. Installiere die neueste Version, um deine Daten zu öffnen.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataDownload": "RoBots laden",
  "startup.newerDataGuide": "Anleitung öffnen",
  "startup.newerDataQuit": "Beenden",
  "startup.newerDataLoopTitle": "Das neueste RoBots hat sich nicht geöffnet",
  "startup.newerDataLoopBody":
    "Eine neuere Version von RoBots hat deine Daten gespeichert, und diese Version ({version}) kann sie nicht öffnen. RoBots {loopVersion} wurde mehrmals hintereinander vor dem Öffnen beendet und wird daher nicht erneut installiert.\n\nInstalliere eine Version neuer als {loopVersion}, sobald eine verfügbar ist. Für Hilfe öffne die Anleitung.\n\nDeine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  "startup.newerDataReleases": "Versionen anzeigen",
  "startup.recoveryWindowTitle": "RoBots-Wiederherstellung",
  "startup.recoveryTitle": "RoBots wurde nicht geöffnet",
  "startup.recoveryBody": {
    one: "RoBots {version} wurde {count} Mal in Folge vor dem Öffnen beendet. Deine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
    other:
      "RoBots {version} wurde {count} Mal in Folge vor dem Öffnen beendet. Deine lokalen Daten wurden nicht zurückgesetzt oder überschrieben.",
  },
  "startup.recoveryHint":
    "Versuche es erneut oder installiere die letzte Version, die sich geöffnet hat. Für Hilfe exportiere die Diagnosedaten und sende die Datei mit deinem Bericht.",
  "startup.recoveryHintLatest":
    "RoBots hat keine frühere Version gefunden, die deine Daten öffnen kann. Versuche es erneut oder installiere die neueste Version. Für Hilfe exportiere die Diagnosedaten und sende die Datei mit deinem Bericht.",
  "startup.recoveryHintDamagedData":
    "Die RoBots-Daten auf diesem Computer sind beschädigt. Eine andere RoBots-Version kann sie auch nicht öffnen. Lösche den Datenordner nicht: Öffne ihn und erstelle eine Kopie. Exportiere dann die Diagnosedaten und sende die Datei mit deinem Bericht.",
  "startup.recoveryRetry": "Wiederholen",
  "startup.recoveryPreviousVersion": "Vorherige Version laden",
  "startup.recoveryLatestVersion": "Neueste Version laden",
  "startup.recoveryExportDiagnostics": "Diagnose exportieren",
  "startup.recoveryOpenDataFolder": "Datenordner öffnen",
  "startup.recoveryQuit": "Beenden",
  "startup.recoveryDiagnosticsSaved": "Die Diagnosedatei ist gespeichert.",
  "startup.recoveryActionFailed": "RoBots konnte diese Aktion nicht ausführen.",
  "startup.databaseCheckTitle": "Datenbank wird geprüft",
  "startup.databaseCheckBody":
    "RoBots prüft deine Daten, bevor es sich öffnet. Bei einer großen Datenbank kann das einige Minuten dauern.",
} as const satisfies PartialTranslation<typeof source>;
