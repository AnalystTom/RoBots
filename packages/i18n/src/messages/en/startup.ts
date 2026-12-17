import { defineMessages } from "../../message";

export const messages = defineMessages("startup", {
  "startup.failedTitle": "RoBots couldn’t start",
  "startup.failedBody":
    "{message}\n\nYour local data was not reset or overwritten. See the troubleshooting guide for recovery steps.",
  "startup.damagedDataBody":
    "The RoBots data on this computer is damaged, and RoBots cannot open it. Your local data was not reset or overwritten.\n\nDo not delete the RoBots data folder. Make a copy of it before you try again. If RoBots does not open after several tries, it shows a recovery window. There you can export the diagnostics and send the file with your report.",
  "startup.archiveChangedTitle": "RoBots files were changed",
  "startup.archiveChangedBody":
    "Another program changed the RoBots file app.asar. RoBots runs now, but it will not open after you quit it.\n\nTo repair RoBots, install it again. Your local data stays.",
  "startup.archiveChangedDownload": "Download RoBots",
  "startup.filesDamagedBody":
    "Some RoBots files are damaged or missing.\n\nTo repair RoBots, install it again. Your local data stays.",
  "startup.newerDataUpdatingTitle": "Updating RoBots",
  "startup.newerDataUpdatingBody":
    "A newer version of RoBots saved your data. RoBots installs the latest version and then opens again.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataTitle": "Install the latest RoBots",
  "startup.newerDataBody":
    "A newer version of RoBots saved your data, and this version ({version}) cannot open it. Install the latest version to open your data.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataDownload": "Download RoBots",
  "startup.newerDataGuide": "Open guide",
  "startup.newerDataQuit": "Quit",
  "startup.newerDataLoopTitle": "The latest RoBots did not open",
  "startup.newerDataLoopBody":
    "A newer version of RoBots saved your data, and this version ({version}) cannot open it. RoBots {loopVersion} stopped before it opened several times in a row, so it is not installed again.\n\nInstall a version newer than {loopVersion} when one is available. To get help, open the guide.\n\nYour local data was not reset or overwritten.",
  "startup.newerDataReleases": "Show releases",
  "startup.recoveryWindowTitle": "RoBots recovery",
  "startup.recoveryTitle": "RoBots did not open",
  "startup.recoveryBody": {
    one: "RoBots {version} stopped before it opened, {count} time in a row. Your local data was not reset or overwritten.",
    other:
      "RoBots {version} stopped before it opened, {count} times in a row. Your local data was not reset or overwritten.",
  },
  "startup.recoveryHint":
    "Try again, or install the last version that opened. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintLatest":
    "RoBots found no earlier version that can open your data. Try again, or install the latest version. To get help, export the diagnostics and send the file with your report.",
  "startup.recoveryHintDamagedData":
    "The RoBots data on this computer is damaged. Another version of RoBots cannot open it. Do not delete the data folder: open it and make a copy. Then export the diagnostics and send the file with your report.",
  "startup.recoveryRetry": "Try again",
  "startup.recoveryPreviousVersion": "Download previous version",
  "startup.recoveryLatestVersion": "Download latest version",
  "startup.recoveryExportDiagnostics": "Export diagnostics",
  "startup.recoveryOpenDataFolder": "Open data folder",
  "startup.recoveryQuit": "Quit",
  "startup.recoveryDiagnosticsSaved": "The diagnostics file is saved.",
  "startup.recoveryActionFailed": "RoBots could not do this action.",
  "startup.databaseCheckTitle": "Checking the database",
  "startup.databaseCheckBody":
    "RoBots checks your data before it opens. With a large database, this can take a few minutes.",
});
