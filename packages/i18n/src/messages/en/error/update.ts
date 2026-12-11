import { defineMessages } from "../../../message";

export const messages = defineMessages("error.update", {
  "error.update.unsupported": "Updates are available in installed desktop builds.",
  "error.update.notReady": "An update is not ready to install.",
  "error.update.restartFailed": "RoBots could not restart to install the update.",
  "error.update.downloadStalled": "The update download stopped responding. Try again.",
  "error.update.downloadStopped": "The update download stopped. Check the internet connection, then try again.",
  "error.update.installFailed": "Could not install the update. Quit and reopen RoBots, then try again.",
  "error.update.notInstalled": "The last restart did not install the update. Restart to try again.",
  "error.update.notInstalledAgain":
    "The update did not install again. Restart to open the download page, and install RoBots from there.",
  "error.update.needsAdministrator":
    "RoBots could not install the update by itself, because macOS asks for an administrator password to replace RoBots. Click Restart on this computer, then enter the password.",
  "error.update.downloadFailed": "Could not download the update. Try again.",
  "error.update.signatureNotConfirmed":
    "RoBots could not verify the update. Try again. If this error continues, download RoBots from github.com/AnalystTom/RoBots/releases.",
  "error.update.checkFailed": "Could not check for updates. Try again.",
  "error.update.checkStalled": "The update check stopped responding. Try again.",
  "error.update.checkOffline": "Could not reach the update service. Check your internet connection, then try again.",
  "error.update.checkUnavailable": "The update service did not answer. RoBots tries again on its own in a few minutes.",
  "error.update.checkNoRelease":
    "No published update was found for this platform. RoBots tries again on its own in a few minutes.",
  "error.update.managedByNix": "Nix installs updates for this copy of RoBots. Update it with Nix.",
  "error.update.managedByHost":
    "Updates on this Mac are installed by the host. The update stays ready until the host's maintenance runs.",
  "error.update.siblingSession":
    "Another RoBots session is still running from this application. Stop RoBots in every other macOS user account first, then install the update again.",
  "error.update.siblingSessionSameAccount":
    "Another RoBots process is still running in this user account. Quit it, then install the update again.",
  "error.update.siblingCheckFailed": "Could not verify other RoBots sessions. Try again before installing.",
  "error.update.readOnlyLocation":
    "RoBots cannot install updates from this location. Quit RoBots. In Finder, drag RoBots into the Applications folder (if it is already there, drag it out and back in). Then open RoBots and install the update again.",
  "error.update.appImageMissing":
    "RoBots cannot install the update because its AppImage file was moved, renamed or replaced. Quit RoBots, then open the AppImage file again.",
  "error.update.appImageReadOnly":
    "RoBots cannot install updates in the folder of its AppImage file. Quit RoBots, move the AppImage file to a folder in your home folder, then open it and install the update again.",
  "error.update.remoteDisabled": "Updates from server admins are turned off on this computer.",
  "error.update.restartStarted": "RoBots is already restarting to install the update.",
  "error.update.alreadyRestarting": "RoBots is already restarting.",
});
