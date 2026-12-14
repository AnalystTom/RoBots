import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "ไม่สามารถเริ่ม RoBots ได้",
  "startup.failedBody": "{message}\n\nข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ ดูขั้นตอนการกู้คืนได้ในคู่มือแก้ไขปัญหา",
  "startup.damagedDataBody":
    "ข้อมูล RoBots ในคอมพิวเตอร์เครื่องนี้เสียหาย และ RoBots เปิดข้อมูลนี้ไม่ได้ ข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ\n\nอย่าลบโฟลเดอร์ข้อมูลของ RoBots ให้ทำสำเนาโฟลเดอร์ไว้ก่อนลองอีกครั้ง หาก RoBots ยังเปิดไม่ได้หลังจากลองหลายครั้ง จะมีหน้าต่างกู้คืนแสดงขึ้น คุณสามารถส่งออกข้อมูลวินิจฉัยจากหน้าต่างนั้นแล้วส่งไฟล์มาพร้อมรายงานของคุณ",
  "startup.archiveChangedTitle": "ไฟล์ของ RoBots ถูกเปลี่ยนแปลง",
  "startup.archiveChangedBody":
    "โปรแกรมอื่นได้เปลี่ยนไฟล์ app.asar ของ RoBots ตอนนี้ RoBots ยังทำงานอยู่ แต่จะเปิดไม่ได้หลังจากคุณออกจากแอป\n\nหากต้องการซ่อมแซม RoBots ให้ติดตั้งใหม่ ข้อมูลในเครื่องของคุณจะยังอยู่",
  "startup.archiveChangedDownload": "ดาวน์โหลด RoBots",
  "startup.filesDamagedBody":
    "ไฟล์บางไฟล์ของ RoBots เสียหายหรือหายไป\n\nหากต้องการซ่อมแซม RoBots ให้ติดตั้งใหม่ ข้อมูลในเครื่องของคุณจะยังอยู่",
  "startup.newerDataUpdatingTitle": "กำลังอัปเดต RoBots",
  "startup.newerDataUpdatingBody":
    "RoBots เวอร์ชันที่ใหม่กว่าได้บันทึกข้อมูลของคุณไว้ RoBots จะติดตั้งเวอร์ชันล่าสุดแล้วเปิดอีกครั้ง\n\nข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ",
  "startup.newerDataTitle": "ติดตั้ง RoBots เวอร์ชันล่าสุด",
  "startup.newerDataBody":
    "RoBots เวอร์ชันที่ใหม่กว่าได้บันทึกข้อมูลของคุณไว้ และเวอร์ชันนี้ ({version}) เปิดข้อมูลนั้นไม่ได้ ติดตั้งเวอร์ชันล่าสุดเพื่อเปิดข้อมูลของคุณ\n\nข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ",
  "startup.newerDataDownload": "ดาวน์โหลด RoBots",
  "startup.newerDataGuide": "เปิดคู่มือ",
  "startup.newerDataQuit": "ออก",
  "startup.newerDataLoopTitle": "RoBots เวอร์ชันล่าสุดเปิดไม่สำเร็จ",
  "startup.newerDataLoopBody":
    "RoBots เวอร์ชันที่ใหม่กว่าได้บันทึกข้อมูลของคุณไว้ และเวอร์ชันนี้ ({version}) เปิดข้อมูลนั้นไม่ได้ RoBots {loopVersion} หยุดทำงานก่อนเปิดเสร็จหลายครั้งติดต่อกัน จึงจะไม่ติดตั้งซ้ำอีก\n\nติดตั้งเวอร์ชันที่ใหม่กว่า {loopVersion} เมื่อมีให้ใช้ หากต้องการความช่วยเหลือ ให้เปิดคู่มือ\n\nข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ",
  "startup.newerDataReleases": "แสดงรุ่นที่เผยแพร่",
  "startup.recoveryWindowTitle": "การกู้คืน RoBots",
  "startup.recoveryTitle": "RoBots เปิดไม่สำเร็จ",
  "startup.recoveryBody": {
    other: "RoBots {version} หยุดทำงานก่อนเปิดเสร็จ {count} ครั้งติดต่อกัน ข้อมูลในเครื่องของคุณไม่ได้ถูกรีเซ็ตหรือเขียนทับ",
  },
  "startup.recoveryHint":
    "ลองอีกครั้ง หรือติดตั้งเวอร์ชันล่าสุดที่เคยเปิดได้ หากต้องการความช่วยเหลือ ให้ส่งออกข้อมูลวินิจฉัยแล้วส่งไฟล์มาพร้อมรายงานของคุณ",
  "startup.recoveryHintLatest":
    "RoBots ไม่พบเวอร์ชันก่อนหน้าที่เปิดข้อมูลของคุณได้ ลองอีกครั้ง หรือติดตั้งเวอร์ชันล่าสุด หากต้องการความช่วยเหลือ ให้ส่งออกข้อมูลวินิจฉัยแล้วส่งไฟล์มาพร้อมรายงานของคุณ",
  "startup.recoveryHintDamagedData":
    "ข้อมูล RoBots ในคอมพิวเตอร์เครื่องนี้เสียหาย RoBots เวอร์ชันอื่นก็เปิดข้อมูลนี้ไม่ได้ อย่าลบโฟลเดอร์ข้อมูล ให้เปิดโฟลเดอร์แล้วทำสำเนาไว้ จากนั้นส่งออกข้อมูลวินิจฉัยแล้วส่งไฟล์มาพร้อมรายงานของคุณ",
  "startup.recoveryRetry": "ลองอีกครั้ง",
  "startup.recoveryPreviousVersion": "ดาวน์โหลดเวอร์ชันก่อนหน้า",
  "startup.recoveryLatestVersion": "ดาวน์โหลดเวอร์ชันล่าสุด",
  "startup.recoveryExportDiagnostics": "ส่งออกข้อมูลวินิจฉัย",
  "startup.recoveryOpenDataFolder": "เปิดโฟลเดอร์ข้อมูล",
  "startup.recoveryQuit": "ออก",
  "startup.recoveryDiagnosticsSaved": "บันทึกไฟล์ข้อมูลวินิจฉัยแล้ว",
  "startup.recoveryActionFailed": "RoBots ไม่สามารถดำเนินการนี้ได้",
  "startup.databaseCheckTitle": "กำลังตรวจสอบฐานข้อมูล",
  "startup.databaseCheckBody": "RoBots ตรวจสอบข้อมูลของคุณก่อนเปิด หากฐานข้อมูลมีขนาดใหญ่ อาจใช้เวลาสองสามนาที",
} as const satisfies PartialTranslation<typeof source>;
