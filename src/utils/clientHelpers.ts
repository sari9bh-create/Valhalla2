import { TrilingualTranslations } from "../types";

export const DAY_NAMES_AR: Record<number, string> = {
  0: "الأحد",
  1: "الإثنين",
  2: "الثلاثاء",
  3: "الأربعاء",
  4: "الخميس",
  5: "الجمعة",
  6: "السبت"
};

export const DAY_SHORT_AR: Record<number, string> = {
  0: "أحد",
  1: "إثن",
  2: "ثلا",
  3: "أرب",
  4: "خمي",
  5: "جمع",
  6: "سبت"
};

export const COLOR_PRESETS = [
  "#E74C3C",
  "#E67E22",
  "#F1C40F",
  "#2ECC71",
  "#1ABC9C",
  "#06B6D4",
  "#3498DB",
  "#5865F2",
  "#6366F1",
  "#8B5CF6",
  "#9B59B6",
  "#D946EF",
  "#FF4D6D",
  "#F43F5E",
  "#FB7185",
  "#94A3B8"
];

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function colorNumberToHex(num?: number): string {
  if (typeof num !== "number" || Number.isNaN(num)) return "#5865F2";
  return "#" + Math.max(0, Math.min(0xffffff, num)).toString(16).padStart(6, "0").toUpperCase();
}

export function hexToColorNumber(hex: string): number {
  const clean = String(hex || "").replace(/^#/, "");
  const parsed = parseInt(clean, 16);
  return Number.isNaN(parsed) ? 0x5865f2 : parsed;
}

export function formatTime12HourAr(hhmm: string): string {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "مساءً (PM)" : "صباحاً (AM)"}`;
}

export function formatTime12HourCompact(hhmm: string): string {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "م" : "ص"}`;
}

export function getRiyadhNowParts(date = new Date()) {
  const riyadhMs = date.getTime() + RIYADH_OFFSET_MS;
  const d = new Date(riyadhMs);
  const dayOfWeek = d.getUTCDay();
  const h24 = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");

  const isPm = h24 >= 12;
  const h12 = String(h24 % 12 === 0 ? 12 : h24 % 12).padStart(2, "0");
  const periodLabel = isPm ? "مساءً" : "صباحاً";
  const periodShort = isPm ? "PM" : "AM";

  return {
    dayOfWeek,
    dayName: DAY_NAMES_AR[dayOfWeek],
    hhmm: `${String(h24).padStart(2, "0")}:${mm}`,
    time12: `${h12}:${mm}:${ss} ${periodLabel}`,
    time12Short: `${h12}:${mm} ${periodShort}`,
    dateStr: `${year}-${month}-${day}`
  };
}

function parseDayNumber(dateStr: string): number {
  const m = String(dateStr || "2026-12-09").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return Math.floor(Date.UTC(2026, 11, 9) / DAY_MS);
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

export function getClientGollionCycleDay(anchorDateStr: string, now = new Date()) {
  const riyadh = getRiyadhNowParts(now);
  const anchorDayNum = parseDayNumber(anchorDateStr || "2026-12-09");
  const currentDayNum = parseDayNumber(riyadh.dateStr);
  const diffDays = currentDayNum - anchorDayNum;

  if (diffDays < 0) {
    return { started: false, cycleIndex: -1, cycleDay: 1 as 1 | 2, daysUntilStart: Math.abs(diffDays) };
  }
  return {
    started: true,
    cycleIndex: Math.floor(diffDays / 2),
    cycleDay: ((diffDays % 2) + 1) as 1 | 2,
    daysUntilStart: 0
  };
}

function makeRiyadhTimestampMs(dayNum: number, hhmm: string): number {
  const [hStr, mStr] = String(hhmm || "00:00").split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return dayNum * DAY_MS + h * 3600000 + m * 60000 - RIYADH_OFFSET_MS;
}

export function computeNextSendAtClient(
  msg: { days?: number[]; times?: string[]; cycleDay?: 1 | 2 },
  anchorDateStr: string,
  now = new Date(),
  isGollion = false
): Date | null {
  const fromMs = now.getTime();
  const riyadh = getRiyadhNowParts(now);
  const todayDayNum = parseDayNumber(riyadh.dateStr);
  const times = Array.isArray(msg.times) && msg.times.length > 0 ? msg.times : ["09:00"];

  if (isGollion) {
    const anchorDayNum = parseDayNumber(anchorDateStr || "2026-12-09");
    const targetCycleDay = msg.cycleDay === 2 ? 2 : 1;
    let bestMs: number | null = null;
    for (let offsetDay = 0; offsetDay <= 6; offsetDay += 1) {
      const candidateDayNum = Math.max(anchorDayNum, todayDayNum + offsetDay);
      const candidateCycleDay = ((candidateDayNum - anchorDayNum) % 2) + 1;
      if (candidateCycleDay !== targetCycleDay) continue;
      for (const t of times) {
        const ts = makeRiyadhTimestampMs(candidateDayNum, t);
        if (ts >= fromMs && (bestMs === null || ts < bestMs)) {
          bestMs = ts;
        }
      }
    }
    return bestMs ? new Date(bestMs) : null;
  }

  const days = Array.isArray(msg.days) ? msg.days : [];
  if (days.length === 0) return null;
  let bestMs: number | null = null;
  for (let offsetDay = 0; offsetDay <= 8; offsetDay += 1) {
    const candidateDayNum = todayDayNum + offsetDay;
    const candidateDow = (riyadh.dayOfWeek + offsetDay) % 7;
    if (!days.includes(candidateDow)) continue;
    for (const t of times) {
      const ts = makeRiyadhTimestampMs(candidateDayNum, t);
      if (ts >= fromMs && (bestMs === null || ts < bestMs)) {
        bestMs = ts;
      }
    }
  }
  return bestMs ? new Date(bestMs) : null;
}

export function formatCountdownAr(targetDate: Date | string | null, now = new Date()): string {
  if (!targetDate) return "غير مجدول";
  const targetMs = typeof targetDate === "string" ? new Date(targetDate).getTime() : targetDate.getTime();
  if (Number.isNaN(targetMs)) return "غير مجدول";
  const diffSec = Math.max(0, Math.floor((targetMs - now.getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  const hPad = String(hours).padStart(2, "0");
  const mPad = String(mins).padStart(2, "0");
  const sPad = String(secs).padStart(2, "0");

  if (days > 0) {
    return `${days}ي ${hPad}:${mPad}:${sPad}`;
  }
  return `${hPad}:${mPad}:${sPad}`;
}

export function formatTrilingualDiscordBodyClient(
  title: string,
  text: string,
  translations?: TrilingualTranslations
): string {
  const arTitle = String(translations?.ar?.title || title || "").trim();
  const arText = String(translations?.ar?.text || text || "").trim();
  const enTitle = String(translations?.en?.title || arTitle).trim();
  const enText = String(translations?.en?.text || arText).trim();
  const ruTitle = String(translations?.ru?.title || arTitle).trim();
  const ruText = String(translations?.ru?.text || arText).trim();

  const arBlock = arTitle ? `${arTitle}\n\n${arText}` : arText;
  const enBlock = enTitle ? `${enTitle}\n\n${enText}` : enText;
  const ruBlock = ruTitle ? `${ruTitle}\n\n${ruText}` : ruText;

  return `${arBlock}\n\n\n------\n\n${enBlock}\n\n------\n\n${ruBlock}`;
}

export function resolveEffectiveCardImagesClient(
  item?: { thumbnail?: string; image?: string; defaultThumbnail?: string; defaultImage?: string } | null,
  section?: { thumbnail?: string; image?: string; defaultThumbnail?: string; defaultImage?: string } | null
) {
  const thumbnail =
    item?.thumbnail ||
    item?.defaultThumbnail ||
    section?.thumbnail ||
    section?.defaultThumbnail ||
    "";
  const image =
    item?.image ||
    item?.defaultImage ||
    section?.image ||
    section?.defaultImage ||
    "";

  const thumbnailIsDefault = !item?.thumbnail && Boolean(item?.defaultThumbnail || section?.defaultThumbnail) && !section?.thumbnail;
  const imageIsDefault = !item?.image && Boolean(item?.defaultImage || section?.defaultImage) && !section?.image;

  return { thumbnail, image, thumbnailIsDefault, imageIsDefault };
}

export function parseBulkNamesClient(rawText: string, existingPool: string[], deduplicate = true): string[] {
  const incoming = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!deduplicate) return [...existingPool, ...incoming];
  const seen = new Set(existingPool.map((n) => n.trim().toLowerCase()));
  const result = [...existingPool];
  for (const name of incoming) {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  return result;
}

export function formatMinutesToDurationAr(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  if (hours === 0) return `${mins} دقيقة`;
  if (mins === 0) return `${hours} ساعة`;
  return `${hours} س و ${mins} د`;
}

export async function readAndCompressImageFile(file: File, maxDimension = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح."));
      img.onload = () => {
        const ratio = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * ratio));
        const height = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function formatIsoDateAr(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("ar-SA", {
      timeZone: "Asia/Riyadh",
      dateStyle: "medium",
      timeStyle: "short",
      hour12: true
    }).format(d);
  } catch {
    return formatTime12HourAr(getRiyadhNowParts(d).hhmm);
  }
}
