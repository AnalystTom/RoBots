import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "RoBots n’a pas pu démarrer",
  "startup.failedBody":
    "{message}\n\nVos données locales n’ont pas été réinitialisées ni écrasées. Consultez le guide de dépannage pour savoir comment récupérer la situation.",
  "startup.damagedDataBody":
    "Les données d’RoBots sur cet ordinateur sont endommagées, et RoBots ne peut pas les ouvrir. Vos données locales n’ont pas été réinitialisées ni écrasées.\n\nNe supprimez pas le dossier des données d’RoBots. Faites-en une copie avant de réessayer. Si RoBots ne s’ouvre pas après plusieurs essais, il affiche une fenêtre de récupération. Vous pourrez y exporter le diagnostic et envoyer le fichier avec votre rapport.",
  "startup.archiveChangedTitle": "Des fichiers d’RoBots ont été modifiés",
  "startup.archiveChangedBody":
    "Un autre programme a modifié le fichier app.asar d’RoBots. RoBots fonctionne maintenant, mais il ne s’ouvrira plus après sa fermeture.\n\nPour le réparer, réinstallez RoBots. Vos données locales sont conservées.",
  "startup.archiveChangedDownload": "Télécharger RoBots",
  "startup.filesDamagedBody":
    "Certains fichiers d’RoBots sont endommagés ou manquants.\n\nPour le réparer, réinstallez RoBots. Vos données locales sont conservées.",
  "startup.newerDataUpdatingTitle": "Mise à jour d’RoBots",
  "startup.newerDataUpdatingBody":
    "Une version plus récente d’RoBots a enregistré vos données. RoBots installe la dernière version, puis se rouvre.\n\nVos données locales n’ont pas été réinitialisées ni écrasées.",
  "startup.newerDataTitle": "Installez la dernière version d’RoBots",
  "startup.newerDataBody":
    "Une version plus récente d’RoBots a enregistré vos données, et cette version ({version}) ne peut pas les ouvrir. Installez la dernière version pour ouvrir vos données.\n\nVos données locales n’ont pas été réinitialisées ni écrasées.",
  "startup.newerDataDownload": "Télécharger RoBots",
  "startup.newerDataGuide": "Ouvrir le guide",
  "startup.newerDataQuit": "Quitter",
  "startup.newerDataLoopTitle": "La dernière version d’RoBots ne s’est pas ouverte",
  "startup.newerDataLoopBody":
    "Une version plus récente d’RoBots a enregistré vos données, et cette version ({version}) ne peut pas les ouvrir. RoBots {loopVersion} s’est arrêté avant de s’ouvrir plusieurs fois de suite : il n’est donc pas réinstallé.\n\nInstallez une version plus récente que {loopVersion} dès qu’elle est disponible. Pour obtenir de l’aide, ouvrez le guide.\n\nVos données locales n’ont pas été réinitialisées ni écrasées.",
  "startup.newerDataReleases": "Voir les versions",
  "startup.recoveryWindowTitle": "Récupération d’RoBots",
  "startup.recoveryTitle": "RoBots ne s’est pas ouvert",
  "startup.recoveryBody": {
    one: "RoBots {version} s’est arrêté avant de s’ouvrir, {count} fois de suite. Vos données locales n’ont pas été réinitialisées ni écrasées.",
    other:
      "RoBots {version} s’est arrêté avant de s’ouvrir, {count} fois de suite. Vos données locales n’ont pas été réinitialisées ni écrasées.",
  },
  "startup.recoveryHint":
    "Réessayez, ou installez la dernière version qui s’est ouverte. Pour obtenir de l’aide, exportez le diagnostic et envoyez le fichier avec votre rapport.",
  "startup.recoveryHintLatest":
    "RoBots n’a trouvé aucune version antérieure capable d’ouvrir vos données. Réessayez, ou installez la dernière version. Pour obtenir de l’aide, exportez le diagnostic et envoyez le fichier avec votre rapport.",
  "startup.recoveryHintDamagedData":
    "Les données d’RoBots sur cet ordinateur sont endommagées. Une autre version d’RoBots ne peut pas non plus les ouvrir. Ne supprimez pas le dossier des données : ouvrez-le et faites-en une copie. Exportez ensuite le diagnostic et envoyez le fichier avec votre rapport.",
  "startup.recoveryRetry": "Réessayer",
  "startup.recoveryPreviousVersion": "Télécharger la version précédente",
  "startup.recoveryLatestVersion": "Télécharger la dernière version",
  "startup.recoveryExportDiagnostics": "Exporter le diagnostic",
  "startup.recoveryOpenDataFolder": "Ouvrir le dossier des données",
  "startup.recoveryQuit": "Quitter",
  "startup.recoveryDiagnosticsSaved": "Le fichier de diagnostic est enregistré.",
  "startup.recoveryActionFailed": "RoBots n’a pas pu effectuer cette action.",
  "startup.databaseCheckTitle": "Vérification de la base de données",
  "startup.databaseCheckBody":
    "RoBots vérifie vos données avant de s’ouvrir. Avec une base de données volumineuse, cela peut prendre quelques minutes.",
} as const satisfies PartialTranslation<typeof source>;
