import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "Bu adrese ada göre ulaşılamıyor.",
  "error.mcp.redirectNotSignIn": "Bu adres bir giriş işleminin parçası değil.",
  "error.mcp.redirectRefused": "Oturum açma reddedildi. RoBots'a dönüp tekrar deneyin.",
  "error.mcp.redirectNoSignIn":
    "Bu oturum açma işlemi artık etkin değil. RoBots'a dönün ve oturum açmayı yeniden başlatın.",
  "error.mcp.redirectNotWaiting":
    "Bu bilgisayardaki RoBots bu oturum açma işlemini beklemiyor. İşlemi RoBots web uygulamasında, telefon uygulamasında veya başka bir bilgisayarda başlattıysanız, bu sayfanın tam adresini adres çubuğundan kopyalayın ve oradaki oturum açma penceresine yapıştırın. İşlemi bu bilgisayarda başlattıysanız, RoBots'a dönün ve oturum açmayı yeniden başlatın.",
  "error.mcp.redirectSignedIn": "RoBots'ta oturum açıldı. Bu pencereyi kapatabilirsiniz.",
  "error.mcp.redirectNotSaved": "Oturum açma tamamlanmadı. Nedenini görmek için RoBots'a dönün.",
  "error.mcp.signInFileUnreadable": "MCP giriş dosyası okunamadı.",
  "error.mcp.signInFileTooLarge": "MCP giriş dosyası fazla büyük.",
  "error.mcp.unsupported": "Bu sunucu MCP sunucularını desteklemiyor.",
  "error.mcp.signInOnHost": "Bir MCP sunucusunda oturum açma yalnızca ana makinedeki RoBots'ta çalışır.",
  "error.mcp.signInPageOnServer":
    "Bu oturum açma sayfası yalnızca sunucuda açılır. Sunucunun sahibinden veya yöneticisinden oturum açmasını isteyin.",
  "error.mcp.signInPageOnServerSwitch":
    "Bu oturum açma sayfası yalnızca sunucuda açılır. Bu sunucuya geçin, ardından yeniden Oturum aç'ı seçin.",
  "error.mcp.signInAppUnsupported":
    "Bu sunucu oturum açma uygulamalarını desteklemiyor. Ana makinedeki RoBots'u güncelleyin.",
  "error.mcp.redirectRelayed": "RoBots oturum açmayı sunucuya gönderdi. Bu pencereyi kapatabilirsiniz.",
  "error.mcp.relayEnded": "Bu oturum açma sona erdi. Yeniden başlatın.",
  "error.mcp.signInLinkNotReady": "Giriş sayfası henüz açılmadı. Biraz sonra yeniden dene.",
  "error.mcp.relayNoState":
    "Sunucunun oturum açma sayfası dönüş adresini korumuyor, bu yüzden RoBots onu bu bilgisayarda açmaz.",
  "error.mcp.relayAddressInvalid": "Bu, bu oturum açmanın sonundaki adres değil. Tarayıcıdan tam adresi kopyalayın.",
} as const satisfies PartialTranslation<typeof source>;
