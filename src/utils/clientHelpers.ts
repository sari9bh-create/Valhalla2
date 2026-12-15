import { DAY_NAMES_BY_LANG, DAY_SHORT_BY_LANG } from "../i18n";
import {
  AppConfig,
  BaseScheduledMessage,
  ChannelConfig,
  DashboardLang,
  SectionConfig,
  TrilingualTranslations
} from "../types";
import { normalizeAssignedSectionsClient } from "./permissions";

const DEFAULT_SECTION_NAMES_CLIENT: Record<string, { ar: string; en: string; ru: string }> = {
  arcadia: { ar: "الغزو الأركادي", en: "Arcadian Invasion", ru: "Аркадийское вторжение" },
  tank: { ar: "غارة الخزان", en: "Reservoir Raid", ru: "Рейд на хранилище" },
  siege: { ar: "حصار التحالف", en: "Alliance Siege", ru: "Осада альянса" },
  gollion: { ar: "فخ الغوليون", en: "Gollion Trap", ru: "Ловушка Голлиона" },
  events: { ar: "قوة التحدي", en: "Power of Challenge", ru: "Сила испытания" },
  turbo: { ar: "سلحفاة تيربو", en: "Turbo Turtle", ru: "Турбо-черепаха" },
  vs: { ar: "تحدي vs", en: "VS Duel", ru: "Дуэль VS" },
  heart: { ar: "قلب التحالف", en: "Alliance Heart", ru: "Сердце альянса" }
};

const DEFAULT_CHANNEL_NAMES_CLIENT: Record<string, { ar: string; en: string; ru: string }> = {
  ch_arcadia: { ar: "قناة الغزو الأركادي", en: "Arcadian Invasion Channel", ru: "Канал Аркадийского вторжения" },
  ch_tank: { ar: "قناة غارة الخزان", en: "Reservoir Raid Channel", ru: "Канал рейда на хранилище" },
  ch_siege: { ar: "قناة حصار التحالف", en: "Alliance Siege Channel", ru: "Канал осады альянса" },
  ch_gollion: { ar: "قناة فخ الغوليون", en: "Gollion Trap Channel", ru: "Канал ловушки Голлиона" },
  ch_events: { ar: "قناة قوة التحدي", en: "Power of Challenge Channel", ru: "Канал силы испытания" },
  ch_turbo: { ar: "قناة سلحفاة تيربو", en: "Turbo Turtle Channel", ru: "Канал турбо-черепахи" },
  ch_vs: { ar: "قناة تحدي vs", en: "VS Duel Channel", ru: "Канал дуэли VS" },
  ch_heart: { ar: "قلب التحالف", en: "Alliance Heart Channel", ru: "Канал Сердце альянса" }
};

export function getLocalizedSectionNameClient(
  section?: Partial<SectionConfig> | null,
  lang: DashboardLang = "ar",
  fallbackId = ""
): string {
  const sid = section?.id || fallbackId;
  const tr = section?.translations?.[lang];
  const candidate = String(tr?.text || tr?.title || "").trim();
  if (lang === "ar") {
    return String(section?.name || candidate || DEFAULT_SECTION_NAMES_CLIENT[sid]?.ar || sid || "").trim();
  }
  if (candidate && candidate !== section?.name) return candidate;
  if (candidate && section?.sourceLang === lang) return candidate;
  return String(
    candidate || DEFAULT_SECTION_NAMES_CLIENT[sid]?.[lang] || section?.name || sid || ""
  ).trim();
}

export function getLocalizedSectionTitleClient(
  section?: Partial<SectionConfig> | null,
  lang: DashboardLang = "ar",
  fallback = ""
): string {
  const sid = section?.id || "";
  const tr = section?.translations?.[lang];
  const candidate = String(tr?.title || tr?.text || "").trim();
  if (lang === "ar") {
    return String(section?.title || section?.name || candidate || fallback || sid).trim();
  }
  if (candidate && candidate !== section?.title && candidate !== section?.name) return candidate;
  return String(
    candidate ||
      DEFAULT_SECTION_NAMES_CLIENT[sid]?.[lang] ||
      section?.title ||
      section?.name ||
      fallback ||
      sid
  ).trim();
}

export function getLocalizedChannelNameClient(
  channel?: Partial<ChannelConfig> | null,
  lang: DashboardLang = "ar"
): string {
  if (!channel) return "";
  const tr = channel.translations?.[lang];
  const candidate = String(tr?.text || tr?.title || "").trim();
  if (lang === "ar") {
    return String(channel.name || candidate || "").trim();
  }
  if (candidate && candidate !== channel.name) return candidate;
  const defName = channel.id ? DEFAULT_CHANNEL_NAMES_CLIENT[channel.id]?.[lang] : "";
  const matchesDefaultAr =
    channel.id && DEFAULT_CHANNEL_NAMES_CLIENT[channel.id]?.ar === String(channel.name || "").trim();
  if (defName && (!channel.translations?.[lang]?.text || matchesDefaultAr)) {
    return defName;
  }
  return String(candidate || channel.name || "").trim();
}

export function getLocalizedMessageTitleClient(
  msg?: Partial<BaseScheduledMessage> | null,
  lang: DashboardLang = "ar"
): string {
  if (!msg) return "";
  if (lang === "ar") {
    return String(msg.taskName || msg.translations?.ar?.title || "").trim();
  }
  return String(msg.translations?.[lang]?.title || msg.taskName || "").trim();
}

export function getSectionSupervisorNamesClient(
  config?: AppConfig | null,
  sectionId?: string
): string[] {
  const sid = String(sectionId || "").trim();
  if (!config || !sid) return [];
  const sec = config.sections?.[sid];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const u of config.users || []) {
    if (!u || u.enabled === false || u.role === "admin") continue;
    const assigned = normalizeAssignedSectionsClient(u.assignedSections);
    const isCreator = Boolean(sec?.createdBy && sec.createdBy !== "admin" && sec.createdBy === u.id);
    if (!assigned.includes(sid) && !isCreator) continue;
    const display = String(u.name || u.username || "").trim();
    if (!display || seen.has(display)) continue;
    seen.add(display);
    names.push(display);
  }
  return names;
}

export function buildSectionDiscordFooterClient(
  config?: AppConfig | null,
  sectionId?: string,
  suffix = ""
): string {
  const supervisors = getSectionSupervisorNamesClient(config, sectionId);
  const parts = ["valhalla", ...supervisors];
  if (suffix && String(suffix).trim()) {
    parts.push(String(suffix).trim());
  }
  return parts.join(" • ");
}

export const DAY_NAMES_AR: Record<number, string> = DAY_NAMES_BY_LANG.ar;
export const DAY_SHORT_AR: Record<number, string> = DAY_SHORT_BY_LANG.ar;

export const COLOR_PRESETS = [
  "#E74C3C",
  "#EF4444",
  "#F97316",
  "#E67E22",
  "#F59E0B",
  "#F1C40F",
  "#84CC16",
  "#2ECC71",
  "#10B981",
  "#1ABC9C",
  "#14B8A6",
  "#06B6D4",
  "#0EA5E9",
  "#3498DB",
  "#3B82F6",
  "#5865F2",
  "#6366F1",
  "#8B5CF6",
  "#A855F7",
  "#D946EF",
  "#EC4899",
  "#FF4D6D",
  "#F43F5E",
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
  return formatTime12HourLoc(hhmm, "ar");
}

export function formatTime12HourLoc(hhmm: string, lang: DashboardLang = "ar"): string {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (lang === "en") return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "PM" : "AM"}`;
  if (lang === "ru") return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "PM" : "AM"}`;
  return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "مساءً (PM)" : "صباحاً (AM)"}`;
}

export function formatTime12HourCompact(hhmm: string, lang: DashboardLang = "ar"): string {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm || "--:--";
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const mm = mStr.padStart(2, "0");
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (lang === "ar") return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "م" : "ص"}`;
  return `${String(h12).padStart(2, "0")}:${mm} ${isPm ? "PM" : "AM"}`;
}

export function getRiyadhNowParts(date = new Date(), lang: DashboardLang = "ar") {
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
  const periodLabel = lang === "ar" ? (isPm ? "مساءً" : "صباحاً") : isPm ? "PM" : "AM";
  const periodShort = isPm ? "PM" : "AM";

  return {
    dayOfWeek,
    dayName: DAY_NAMES_BY_LANG[lang][dayOfWeek],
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

export function formatCountdownAr(
  targetDate: Date | string | null,
  now = new Date(),
  lang: DashboardLang = "ar"
): string {
  const noneLabel = lang === "en" ? "Unscheduled" : lang === "ru" ? "Нет графика" : "غير مجدول";
  if (!targetDate) return noneLabel;
  const targetMs = typeof targetDate === "string" ? new Date(targetDate).getTime() : targetDate.getTime();
  if (Number.isNaN(targetMs)) return noneLabel;
  const diffSec = Math.max(0, Math.floor((targetMs - now.getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  const hPad = String(hours).padStart(2, "0");
  const mPad = String(mins).padStart(2, "0");
  const sPad = String(secs).padStart(2, "0");

  if (days > 0) {
    const dayUnit = lang === "en" ? "d" : lang === "ru" ? "д" : "ي";
    return `${days}${dayUnit} ${hPad}:${mPad}:${sPad}`;
  }
  return `${hPad}:${mPad}:${sPad}`;
}

export function resolveSectionTranslationsClient(
  section?: SectionConfig | null
): TrilingualTranslations | null {
  if (!section) return null;
  const fallbackTitle = String(section.title || section.name || "").trim();
  const fallbackName = String(section.name || section.title || "").trim();
  const tr = section.translations;
  return {
    ar: {
      title: String(tr?.ar?.title || tr?.ar?.text || fallbackTitle).trim(),
      text: String(tr?.ar?.text || tr?.ar?.title || fallbackName).trim()
    },
    en: {
      title: String(tr?.en?.title || tr?.en?.text || fallbackTitle).trim(),
      text: String(tr?.en?.text || tr?.en?.title || fallbackName).trim()
    },
    ru: {
      title: String(tr?.ru?.title || tr?.ru?.text || fallbackTitle).trim(),
      text: String(tr?.ru?.text || tr?.ru?.title || fallbackName).trim()
    }
  };
}

function formatSingleLangDiscordBlockClient(langTitle: string, langText: string, secTitle = ""): string {
  const cleanSec = String(secTitle || "").trim();
  const cleanTitle = String(langTitle || "").trim();
  const cleanText = String(langText || "").trim();
  const includeSec = Boolean(cleanSec) && cleanSec.toLowerCase() !== cleanTitle.toLowerCase();
  const header = includeSec && cleanTitle ? `${cleanSec}\n${cleanTitle}` : cleanTitle || cleanSec;
  return header ? `${header}\n\n${cleanText}` : cleanText;
}

export function formatTrilingualDiscordBodyClient(
  title: string,
  text: string,
  translations?: TrilingualTranslations,
  sectionTranslations?: TrilingualTranslations | null
): string {
  const arTitle = String(translations?.ar?.title || title || "").trim();
  const arText = String(translations?.ar?.text || text || "").trim();
  const enTitle = String(translations?.en?.title || arTitle).trim();
  const enText = String(translations?.en?.text || arText).trim();
  const ruTitle = String(translations?.ru?.title || arTitle).trim();
  const ruText = String(translations?.ru?.text || arText).trim();

  const arSec = sectionTranslations
    ? String(sectionTranslations?.ar?.title || sectionTranslations?.ar?.text || "").trim()
    : "";
  const enSec = sectionTranslations
    ? String(sectionTranslations?.en?.title || sectionTranslations?.en?.text || "").trim()
    : "";
  const ruSec = sectionTranslations
    ? String(sectionTranslations?.ru?.title || sectionTranslations?.ru?.text || "").trim()
    : "";

  const arBlock = formatSingleLangDiscordBlockClient(arTitle, arText, arSec);
  const enBlock = formatSingleLangDiscordBlockClient(enTitle, enText, enSec);
  const ruBlock = formatSingleLangDiscordBlockClient(ruTitle, ruText, ruSec);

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

  const thumbnailIsDefault =
    !item?.thumbnail && Boolean(item?.defaultThumbnail || section?.defaultThumbnail) && !section?.thumbnail;
  const imageIsDefault =
    !item?.image && Boolean(item?.defaultImage || section?.defaultImage) && !section?.image;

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

export function detectTextLangClient(text: string): "ar" | "en" | "ru" {
  const s = String(text || "");
  if (/[\u0600-\u06FF]/.test(s)) return "ar";
  if (/[\u0400-\u04FF]/.test(s)) return "ru";
  return "en";
}

export function mergeHeartPoolWithWinnerLockClient({
  rawText,
  currentPool = [],
  cycleWinners = [],
  mode = "append",
  deduplicate = true
}: {
  rawText: string;
  currentPool: string[];
  cycleWinners?: string[];
  mode?: "append" | "replace";
  deduplicate?: boolean;
}): { nextPool: string[]; blockedNames: string[]; addedCount: number } {
  const poolArr = Array.isArray(currentPool) ? currentPool : [];
  const winnersArr = Array.isArray(cycleWinners) ? cycleWinners : [];
  const lockActive = poolArr.length > 0 && winnersArr.length > 0;
  const lockedSet = new Set(
    lockActive ? winnersArr.map((n) => String(n || "").trim().toLowerCase()).filter(Boolean) : []
  );

  const candidates = parseBulkNamesClient(rawText, [], deduplicate);
  const allowed: string[] = [];
  const blockedNames: string[] = [];
  const blockedSeen = new Set<string>();

  for (const name of candidates) {
    const key = String(name || "").trim().toLowerCase();
    if (lockActive && lockedSet.has(key)) {
      if (!blockedSeen.has(key)) {
        blockedSeen.add(key);
        blockedNames.push(name);
      }
      continue;
    }
    allowed.push(name);
  }

  if (mode === "replace") {
    if (lockActive && allowed.length === 0 && blockedNames.length > 0) {
      return { nextPool: [...poolArr], blockedNames, addedCount: 0 };
    }
    const nextPool = parseBulkNamesClient(allowed.join("\n"), [], deduplicate);
    return { nextPool, blockedNames, addedCount: nextPool.length };
  }

  const nextPool = parseBulkNamesClient(allowed.join("\n"), poolArr, deduplicate);
  return {
    nextPool,
    blockedNames,
    addedCount: Math.max(0, nextPool.length - poolArr.length)
  };
}

export function resolveHeartWinTranslationsClient(
  heart: {
    winTemplate?: string;
    sourceLang?: "ar" | "en" | "ru";
    needsTranslation?: boolean;
    translations?: TrilingualTranslations;
  },
  sectionTitle: string,
  sampleName = ""
): TrilingualTranslations {
  const rawTemplate = String(heart?.winTemplate || "").trim();
  const srcLang = heart?.sourceLang || detectTextLangClient(rawTemplate);
  const tr = heart?.translations;
  const isTranslationsSynced =
    !heart?.needsTranslation &&
    Boolean(tr?.[srcLang]?.text) &&
    String(tr?.[srcLang]?.text || "").trim() === rawTemplate;

  const replaceName = (str: string) =>
    sampleName ? String(str || "").replace(/\{name\}/g, sampleName) : String(str || "");

  const arTitle = String(tr?.ar?.title || sectionTitle || "❤️ قلب التحالف");
  const enTitle = String(tr?.en?.title || "❤️ Alliance Heart");
  const ruTitle = String(tr?.ru?.title || "❤️ Сердце альянса");

  const arRaw =
    srcLang === "ar"
      ? rawTemplate || String(tr?.ar?.text || "")
      : isTranslationsSynced && tr?.ar?.text
      ? String(tr.ar.text)
      : rawTemplate;
  const enRaw =
    srcLang === "en"
      ? rawTemplate || String(tr?.en?.text || "")
      : isTranslationsSynced && tr?.en?.text
      ? String(tr.en.text)
      : rawTemplate;
  const ruRaw =
    srcLang === "ru"
      ? rawTemplate || String(tr?.ru?.text || "")
      : isTranslationsSynced && tr?.ru?.text
      ? String(tr.ru.text)
      : rawTemplate;

  return {
    ar: { title: arTitle, text: replaceName(arRaw) },
    en: { title: enTitle, text: replaceName(enRaw) },
    ru: { title: ruTitle, text: replaceName(ruRaw) }
  };
}

export function resolveHeartEmptyAlertTranslationsClient(heart: {
  emptyAlertTitle?: string;
  emptyAlertTemplate?: string;
  emptyAlertSourceLang?: "ar" | "en" | "ru";
  emptyAlertNeedsTranslation?: boolean;
  emptyAlertTranslations?: TrilingualTranslations;
}): TrilingualTranslations {
  const defaultArTitle = "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»";
  const defaultArText =
    "انتهت جميع الأسماء من جدول قرعة «قلب التحالف» (0 أسماء متبقية).\nتم ترحيل جميع الفائزين إلى قائمة الفائزين.\nيرجى الدخول إلى لوحة التحكم وإضافة أسماء جديدة لبدء دورة قرعة جديدة.";
  const rawTitle = String(heart?.emptyAlertTitle || defaultArTitle).trim();
  const rawTemplate = String(heart?.emptyAlertTemplate || defaultArText).trim();
  const srcLang =
    heart?.emptyAlertSourceLang || detectTextLangClient(`${rawTitle}\n${rawTemplate}`);
  const tr = heart?.emptyAlertTranslations;
  const isSynced =
    !heart?.emptyAlertNeedsTranslation &&
    Boolean(tr?.[srcLang]?.text) &&
    String(tr?.[srcLang]?.text || "").trim() === rawTemplate &&
    String(tr?.[srcLang]?.title || "").trim() === rawTitle;

  return {
    ar: {
      title: srcLang === "ar" ? rawTitle : isSynced && tr?.ar?.title ? tr.ar.title : rawTitle,
      text: srcLang === "ar" ? rawTemplate : isSynced && tr?.ar?.text ? tr.ar.text : rawTemplate
    },
    en: {
      title: srcLang === "en" ? rawTitle : isSynced && tr?.en?.title ? tr.en.title : rawTitle,
      text: srcLang === "en" ? rawTemplate : isSynced && tr?.en?.text ? tr.en.text : rawTemplate
    },
    ru: {
      title: srcLang === "ru" ? rawTitle : isSynced && tr?.ru?.title ? tr.ru.title : rawTitle,
      text: srcLang === "ru" ? rawTemplate : isSynced && tr?.ru?.text ? tr.ru.text : rawTemplate
    }
  };
}

export function formatMinutesToDurationAr(totalMinutes: number, lang: DashboardLang = "ar"): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  if (lang === "en") {
    if (hours === 0) return `${mins} min`;
    if (mins === 0) return `${hours} hr`;
    return `${hours}h ${mins}m`;
  }
  if (lang === "ru") {
    if (hours === 0) return `${mins} мин`;
    if (mins === 0) return `${hours} ч`;
    return `${hours}ч ${mins}м`;
  }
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

export function formatIsoDateAr(iso: string, lang: DashboardLang = "ar"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const locale = lang === "en" ? "en-US" : lang === "ru" ? "ru-RU" : "ar-SA";
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: "Asia/Riyadh",
      dateStyle: "medium",
      timeStyle: "short",
      hour12: true
    }).format(d);
  } catch {
    return formatTime12HourLoc(getRiyadhNowParts(d, lang).hhmm, lang);
  }
}

export async function extractDominantHexFromImage(imageSrc: string): Promise<string | null> {
  const src = String(imageSrc || "").trim();
  if (!src) return null;

  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      try {
        const size = 28;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const buckets = new Map<string, { r: number; g: number; b: number; score: number; count: number }>();

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 100) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const delta = max - min;
          const sat = max === 0 ? 0 : delta / max;
          const lum = (max + min) / 510;

          const weight = lum < 0.08 || lum > 0.94 ? 0.08 : 0.25 + sat * 2.8;

          const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
          const prev = buckets.get(key) || { r: 0, g: 0, b: 0, score: 0, count: 0 };
          prev.r += r * weight;
          prev.g += g * weight;
          prev.b += b * weight;
          prev.score += weight;
          prev.count += 1;
          buckets.set(key, prev);
        }

        let best: { r: number; g: number; b: number; score: number } | null = null;
        for (const bucket of buckets.values()) {
          if (!best || bucket.score > best.score) {
            best = bucket;
          }
        }

        if (!best || best.score <= 0) {
          resolve(null);
          return;
        }

        const rOut = Math.max(0, Math.min(255, Math.round(best.r / best.score)));
        const gOut = Math.max(0, Math.min(255, Math.round(best.g / best.score)));
        const bOut = Math.max(0, Math.min(255, Math.round(best.b / best.score)));

        const toHex = (v: number) => v.toString(16).padStart(2, "0").toUpperCase();
        resolve(`#${toHex(rOut)}${toHex(gOut)}${toHex(bOut)}`);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
