import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "RoBots açılamadı",
  "startup.failedBody":
    "{message}\n\nYerel verilerinize dokunulmadı, silinmedi ya da üzerine yazılmadı. Kurtarma adımları için sorun giderme rehberine göz atın.",
  "startup.damagedDataBody":
    "Bu bilgisayardaki RoBots verileri hasarlı ve RoBots bu verileri açamıyor. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.\n\nRoBots veri klasörünü silmeyin. Yeniden denemeden önce klasörün bir kopyasını alın. RoBots birkaç denemeden sonra da açılmazsa bir kurtarma penceresi gösterir. Orada tanılamayı dışa aktarabilir ve dosyayı raporunuzla gönderebilirsiniz.",
  "startup.archiveChangedTitle": "RoBots dosyaları değiştirildi",
  "startup.archiveChangedBody":
    "Başka bir program RoBots’un app.asar dosyasını değiştirdi. RoBots şu an çalışıyor, ancak kapattıktan sonra açılmayacak.\n\nOnarmak için RoBots’u yeniden yükleyin. Yerel verileriniz korunur.",
  "startup.archiveChangedDownload": "RoBots’u indir",
  "startup.filesDamagedBody":
    "Bazı RoBots dosyaları hasarlı veya eksik.\n\nOnarmak için RoBots’u yeniden yükleyin. Yerel verileriniz korunur.",
  "startup.newerDataUpdatingTitle": "RoBots güncelleniyor",
  "startup.newerDataUpdatingBody":
    "RoBots’un daha yeni bir sürümü verilerinizi kaydetti. RoBots en son sürümü yüklüyor ve ardından yeniden açılacak.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataTitle": "En son RoBots’u yükleyin",
  "startup.newerDataBody":
    "RoBots’un daha yeni bir sürümü verilerinizi kaydetti ve bu sürüm ({version}) onları açamıyor. Verilerinizi açmak için en son sürümü yükleyin.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataDownload": "RoBots’u indir",
  "startup.newerDataGuide": "Kılavuzu aç",
  "startup.newerDataQuit": "Çık",
  "startup.newerDataLoopTitle": "En son RoBots açılmadı",
  "startup.newerDataLoopBody":
    "RoBots’un daha yeni bir sürümü verilerinizi kaydetti ve bu sürüm ({version}) onları açamıyor. RoBots {loopVersion} art arda birkaç kez açılmadan durdu, bu yüzden yeniden yüklenmiyor.\n\n{loopVersion} sürümünden daha yeni bir sürüm çıktığında onu yükleyin. Yardım almak için kılavuzu açın.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataReleases": "Sürümleri göster",
  "startup.recoveryWindowTitle": "RoBots kurtarma",
  "startup.recoveryTitle": "RoBots açılmadı",
  "startup.recoveryBody": {
    one: "RoBots {version}, açılmadan önce art arda {count} kez durdu. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
    other:
      "RoBots {version}, açılmadan önce art arda {count} kez durdu. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  },
  "startup.recoveryHint":
    "Yeniden deneyin veya açılan son sürümü yükleyin. Yardım almak için tanılamayı dışa aktarın ve dosyayı raporunuzla gönderin.",
  "startup.recoveryHintLatest":
    "RoBots verilerinizi açabilen daha eski bir sürüm bulamadı. Yeniden deneyin veya en son sürümü yükleyin. Yardım almak için tanılamayı dışa aktarın ve dosyayı raporunuzla gönderin.",
  "startup.recoveryHintDamagedData":
    "Bu bilgisayardaki RoBots verileri hasarlı. RoBots'un başka bir sürümü de bu verileri açamaz. Veri klasörünü silmeyin: açın ve bir kopyasını alın. Ardından tanılamayı dışa aktarın ve dosyayı raporunuzla gönderin.",
  "startup.recoveryRetry": "Yeniden dene",
  "startup.recoveryPreviousVersion": "Önceki sürümü indir",
  "startup.recoveryLatestVersion": "En son sürümü indir",
  "startup.recoveryExportDiagnostics": "Tanılamayı dışa aktar",
  "startup.recoveryOpenDataFolder": "Veri klasörünü aç",
  "startup.recoveryQuit": "Çık",
  "startup.recoveryDiagnosticsSaved": "Tanılama dosyası kaydedildi.",
  "startup.recoveryActionFailed": "RoBots bu işlemi yapamadı.",
  "startup.databaseCheckTitle": "Veritabanı denetleniyor",
  "startup.databaseCheckBody":
    "RoBots açılmadan önce verilerinizi denetliyor. Büyük bir veritabanında bu birkaç dakika sürebilir.",
} as const satisfies PartialTranslation<typeof source>;
