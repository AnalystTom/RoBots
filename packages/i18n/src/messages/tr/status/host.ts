import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Bu RoBots, WebRTC üzerinden erişim için kaydedildi.",
  "status.host.keyRotated": "Sunucu anahtarı değiştirildi. Eşlenmiş cihazlar eşli kalır.",
  "status.host.identityUpdated": "Sunucunun kimliği yenilendi.",
  "status.host.starting": "WebRTC ana makinesi açılıyor…",
  "status.host.ready": "Bu RoBots, WebRTC bağlantılarını kabul etmeye hazır.",
  "status.host.signalLost": "Diğer cihazlar şu anda bu RoBots'a ulaşamıyor. Yeniden bağlanıyor.",
  "status.host.stopping": "Bu RoBots özel yapılıyor…",
  "status.host.private": "Bu RoBots özel.",
  "status.host.removed": "Bu RoBots hesabınızdan kaldırıldı. Paylaşmak için yeniden yayımlayın.",
} as const satisfies PartialTranslation<typeof source>;
