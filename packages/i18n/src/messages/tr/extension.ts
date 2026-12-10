import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/extension";

export const messages = {
  "extension.signIn.unreachable":
    "RoBots bu tarayıcıdan {host} adresine bağlanamıyor. Uzantının Site erişimi ayarlarında {host} adresine erişebildiğinden ve hiçbir güvenlik duvarı, VPN veya şirket politikasının bunu engellemediğinden emin olun. Sonra tekrar deneyin.",
  "extension.signIn.accessOff": "Chrome RoBots'u engelliyor",
  "extension.signIn.accessOffDetail": "{host} erişimi kapalı.",
  "extension.signIn.allow": "İzin ver",
  "extension.signIn.cannotReach": "RoBots'a ulaşılamıyor",
  "extension.signIn.tipVpn": "VPN'inizi veya proxy'nizi kapatın.",
  "extension.signIn.tipIt": "BT ekibinden {host} için izin isteyin.",
  "extension.signIn.tipFirewall": "Güvenlik duvarınızda Chrome'a izin verin.",
  "extension.signIn.connected": "RoBots'a bağlanıldı",
  "extension.home.settings": "Ayarlar",
  "extension.browser.shareTabs": "Tarayıcı sekmelerini paylaş",
  "extension.browser.shareTabsDescription":
    "Ajanların açık sekme başlıklarını ve sorgu parametreleri olmadan sayfa adreslerini görmesine ve sekme kullanmadan önce sormasına izin verir.",
  "extension.signIn.withApp": "RoBots uygulamalarıma gönder",
  "extension.signIn.appDescription":
    "Bilgisayarınızdaki ve telefonunuzdaki RoBots'a bir oturum açma isteği göndeririz.",
  "extension.signIn.email": "E-posta",
  "extension.signIn.approveTitle": "Cihazınızda onaylayın",
  "extension.signIn.approveBody": "Cihazlarınızdan birinde RoBots'u açın ve bu sayıyı seçin.",
  "extension.signIn.number": "Sayı {value}",
  "extension.signIn.deniedTitle": "İstek reddedildi",
  "extension.signIn.deniedBody": "Biri RoBots uygulamasında reddetti. Kimse oturum açmadı.",
  "extension.signIn.blockedTitle": "Yanlış sayı",
  "extension.signIn.blockedBody": "Biri RoBots uygulamasında başka bir sayı seçti. Kimse oturum açmadı.",
  "extension.signIn.expiredTitle": "İsteğin süresi doldu",
  "extension.signIn.expiredBody": "5 dakika içinde kimse yanıt vermedi. Kimse oturum açmadı.",
  "extension.signIn.rateLimited": "Çok fazla oturum açma isteği. {minutes} dk sonra tekrar deneyin.",
} as const satisfies PartialTranslation<typeof source>;
