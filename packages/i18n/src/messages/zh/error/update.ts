import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "已安装的桌面版本才提供更新。",
  "error.update.notReady": "没有可安装的更新。",
  "error.update.restartFailed": "RoBots 重启失败，更新没有安装。",
  "error.update.downloadStalled": "更新下载没有响应。请重试。",
  "error.update.downloadStopped": "更新下载已停止。请检查网络连接，然后重试。",
  "error.update.installFailed": "无法安装更新。请退出并重新打开 RoBots，然后重试。",
  "error.update.notInstalled": "上次重启未能安装更新。请重启以重试。",
  "error.update.notInstalledAgain": "更新再次未能安装。请重启以打开下载页面，并从那里安装 RoBots。",
  "error.update.needsAdministrator":
    "RoBots 无法自行安装更新，因为 macOS 需要管理员密码才能替换 RoBots。请在这台电脑上点击“重启”，然后输入密码。",
  "error.update.downloadFailed": "无法下载更新。请重试。",
  "error.update.signatureNotConfirmed":
    "RoBots 无法验证此更新，请重试。如果仍然出错，请从 github.com/AnalystTom/RoBots/releases 下载 RoBots。",
  "error.update.checkFailed": "无法检查更新。请重试。",
  "error.update.checkStalled": "更新检查没有响应。请重试。",
  "error.update.checkOffline": "无法连接更新服务。请检查你的网络连接，然后重试。",
  "error.update.checkUnavailable": "更新服务没有响应。RoBots 会在几分钟后自动重试。",
  "error.update.checkNoRelease": "没有找到适用于此平台的已发布更新。RoBots 会在几分钟后自动重试。",
  "error.update.managedByNix": "此 RoBots 副本的更新由 Nix 安装。请使用 Nix 更新它。",
  "error.update.managedByHost": "这台 Mac 上的更新由主机安装。更新会保持就绪，直到主机进行维护。",
  "error.update.siblingSession":
    "此应用的另一个 RoBots 会话仍在运行。请先在其他每个 macOS 用户账户中停止 RoBots，然后重新安装更新。",
  "error.update.siblingSessionSameAccount": "此用户账户中仍有另一个 RoBots 进程在运行。请退出它，然后重新安装更新。",
  "error.update.siblingCheckFailed": "无法验证其他 RoBots 会话。请在安装之前重试。",
  "error.update.readOnlyLocation":
    "RoBots 无法从此位置安装更新。请退出 RoBots。在“访达”中，将 RoBots 拖到“应用程序”文件夹（如果它已经在那里，请先拖出来再拖回去）。然后打开 RoBots，再次安装更新。",
  "error.update.appImageMissing":
    "RoBots 无法安装更新，因为它的 AppImage 文件已被移动、重命名或替换。请退出 RoBots，然后重新打开该 AppImage 文件。",
  "error.update.appImageReadOnly":
    "RoBots 无法在其 AppImage 文件所在的文件夹中安装更新。请退出 RoBots，将 AppImage 文件移到主文件夹中的某个文件夹，然后打开它并重新安装更新。",
  "error.update.remoteDisabled": "这台电脑已关闭来自服务器管理员的更新。",
  "error.update.restartStarted": "RoBots 正在重启，以便安装更新。",
  "error.update.alreadyRestarting": "RoBots 正在重启中。",
} as const satisfies PartialTranslation<typeof source>;
