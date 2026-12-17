import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Non è stato possibile avviare RoBots",
  "startup.failedBody":
    "{message}\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti. Per i passaggi di ripristino, consulta la guida alla risoluzione dei problemi.",
  "startup.damagedDataBody":
    "I dati di RoBots su questo computer sono danneggiati e RoBots non riesce ad aprirli. I tuoi dati locali non sono stati reimpostati né sovrascritti.\n\nNon eliminare la cartella dati di RoBots. Fanne una copia prima di riprovare. Se RoBots non si apre dopo alcuni tentativi, mostra una finestra di ripristino. Lì puoi esportare la diagnostica e inviare il file con la tua segnalazione.",
  "startup.archiveChangedTitle": "I file di RoBots sono stati modificati",
  "startup.archiveChangedBody":
    "Un altro programma ha modificato il file app.asar di RoBots. RoBots ora funziona, ma non si aprirà più dopo la chiusura.\n\nPer ripararlo, installa di nuovo RoBots. I tuoi dati locali restano.",
  "startup.archiveChangedDownload": "Scarica RoBots",
  "startup.filesDamagedBody":
    "Alcuni file di RoBots sono danneggiati o mancanti.\n\nPer ripararlo, installa di nuovo RoBots. I tuoi dati locali restano.",
  "startup.newerDataUpdatingTitle": "Aggiornamento di RoBots",
  "startup.newerDataUpdatingBody":
    "Una versione più recente di RoBots ha salvato i tuoi dati. RoBots installa l’ultima versione e poi si riapre.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataTitle": "Installa l’ultima versione di RoBots",
  "startup.newerDataBody":
    "Una versione più recente di RoBots ha salvato i tuoi dati e questa versione ({version}) non può aprirli. Installa l’ultima versione per aprire i tuoi dati.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataDownload": "Scarica RoBots",
  "startup.newerDataGuide": "Apri guida",
  "startup.newerDataQuit": "Esci",
  "startup.newerDataLoopTitle": "L’ultima versione di RoBots non si è aperta",
  "startup.newerDataLoopBody":
    "Una versione più recente di RoBots ha salvato i tuoi dati e questa versione ({version}) non può aprirli. RoBots {loopVersion} si è fermato prima di aprirsi più volte di seguito, quindi non viene installato di nuovo.\n\nInstalla una versione più recente di {loopVersion} quando sarà disponibile. Per ricevere aiuto, apri la guida.\n\nI tuoi dati locali non sono stati reimpostati né sovrascritti.",
  "startup.newerDataReleases": "Mostra versioni",
  "startup.recoveryWindowTitle": "Ripristino di RoBots",
  "startup.recoveryTitle": "RoBots non si è aperto",
  "startup.recoveryBody": {
    one: "RoBots {version} si è chiuso prima di aprirsi, {count} volta di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
    other:
      "RoBots {version} si è chiuso prima di aprirsi, {count} volte di seguito. I tuoi dati locali non sono stati reimpostati né sovrascritti.",
  },
  "startup.recoveryHint":
    "Riprova, oppure installa l’ultima versione che si è aperta. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryHintLatest":
    "RoBots non ha trovato una versione precedente che possa aprire i tuoi dati. Riprova, oppure installa l’ultima versione. Per ricevere aiuto, esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryHintDamagedData":
    "I dati di RoBots su questo computer sono danneggiati. Anche un’altra versione di RoBots non riesce ad aprirli. Non eliminare la cartella dati: aprila e fanne una copia. Poi esporta la diagnostica e invia il file con la tua segnalazione.",
  "startup.recoveryRetry": "Riprova",
  "startup.recoveryPreviousVersion": "Scarica versione precedente",
  "startup.recoveryLatestVersion": "Scarica ultima versione",
  "startup.recoveryExportDiagnostics": "Esporta diagnostica",
  "startup.recoveryOpenDataFolder": "Apri cartella dati",
  "startup.recoveryQuit": "Esci",
  "startup.recoveryDiagnosticsSaved": "Il file di diagnostica è stato salvato.",
  "startup.recoveryActionFailed": "RoBots non è riuscito a eseguire questa azione.",
  "startup.databaseCheckTitle": "Controllo del database",
  "startup.databaseCheckBody":
    "RoBots controlla i tuoi dati prima di aprirsi. Con un database grande, può richiedere alcuni minuti.",
} as const satisfies PartialTranslation<typeof source>;
