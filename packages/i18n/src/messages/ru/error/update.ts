import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/update";

export const messages = {
  "error.update.unsupported": "Обновления доступны в установленных сборках для компьютера.",
  "error.update.notReady": "Обновление не готово к установке.",
  "error.update.restartFailed": "RoBots не смог перезапуститься для установки обновления.",
  "error.update.downloadStalled": "Загрузка обновления перестала отвечать. Повторите попытку.",
  "error.update.downloadStopped":
    "Загрузка обновления остановилась. Проверьте подключение к интернету и повторите попытку.",
  "error.update.installFailed":
    "Не удалось установить обновление. Закройте и снова откройте RoBots, затем повторите попытку.",
  "error.update.notInstalled": "Последний перезапуск не установил обновление. Перезапустите, чтобы повторить попытку.",
  "error.update.notInstalledAgain":
    "Обновление снова не установилось. Перезапустите, чтобы открыть страницу загрузки, и установите RoBots оттуда.",
  "error.update.needsAdministrator":
    "RoBots не смог сам установить обновление, потому что macOS запрашивает пароль администратора для замены RoBots. Нажмите «Перезапустить» на этом компьютере, затем введите пароль.",
  "error.update.downloadFailed": "Не удалось загрузить обновление. Повторите попытку.",
  "error.update.signatureNotConfirmed":
    "RoBots не удалось проверить обновление. Повторите попытку. Если ошибка повторяется, скачайте RoBots на github.com/AnalystTom/RoBots/releases.",
  "error.update.checkFailed": "Не удалось проверить обновления. Повторите попытку.",
  "error.update.checkStalled": "Проверка обновлений перестала отвечать. Повторите попытку.",
  "error.update.checkOffline":
    "Не удалось связаться со службой обновлений. Проверьте подключение к интернету и повторите попытку.",
  "error.update.checkUnavailable": "Служба обновлений не ответила. RoBots сам повторит попытку через несколько минут.",
  "error.update.checkNoRelease":
    "Для этой платформы не найдено опубликованных обновлений. RoBots сам повторит попытку через несколько минут.",
  "error.update.managedByNix": "Обновления этой копии RoBots устанавливает Nix. Обновите её через Nix.",
  "error.update.managedByHost":
    "Обновления на этом Mac устанавливает хост. Обновление остаётся готовым до начала обслуживания хоста.",
  "error.update.siblingSession":
    "Из этого приложения всё ещё запущена другая сессия RoBots. Сначала закройте RoBots во всех других учётных записях macOS, затем установите обновление снова.",
  "error.update.siblingSessionSameAccount":
    "В этой учётной записи всё ещё работает другой процесс RoBots. Завершите его, затем установите обновление снова.",
  "error.update.siblingCheckFailed": "Не удалось проверить другие сессии RoBots. Повторите попытку перед установкой.",
  "error.update.readOnlyLocation":
    "RoBots не может устанавливать обновления из этого места. Закройте RoBots. В Finder перетащите RoBots в папку «Программы» (если он уже там, перетащите его наружу и обратно). Затем откройте RoBots и установите обновление снова.",
  "error.update.appImageMissing":
    "RoBots не может установить обновление, потому что его файл AppImage был перемещён, переименован или заменён. Закройте RoBots, затем снова откройте файл AppImage.",
  "error.update.appImageReadOnly":
    "RoBots не может устанавливать обновления в папку своего файла AppImage. Закройте RoBots, переместите файл AppImage в папку внутри домашней папки, затем откройте его и снова установите обновление.",
  "error.update.remoteDisabled": "Обновления от администраторов сервера отключены на этом компьютере.",
  "error.update.restartStarted": "RoBots уже перезапускается для установки обновления.",
  "error.update.alreadyRestarting": "RoBots уже перезапускается.",
} as const satisfies PartialTranslation<typeof source>;
