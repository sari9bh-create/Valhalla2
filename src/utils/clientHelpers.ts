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
  "#3498DB",
  "#F1C40F",
  "#E67E22",
  "#2ECC71",
  "#9B59B6",
  "#FF4D6D",
  "#1ABC9C",
  "#5865F2"
];

export function colorNumberToHex(num?: number): string {
  if (typeof num !== "number" || Number.isNaN(num)) return "#5865F2";
  return "#" + Math.max(0, Math.min(0xffffff, num)).toString(16).padStart(6, "0").toUpperCase();
}

export function hexToColorNumber(hex: string): number {
  const clean = String(hex || "").replace(/^#/, "");
  const parsed = parseInt(clean, 16);
  return Number.isNaN(parsed) ? 0x5865f2 : parsed;
}

export function getRiyadhNowParts(date = new Date()) {
  const riyadhMs = date.getTime() + 3 * 60 * 60 * 1000;
  const d = new Date(riyadhMs);
  const dayOfWeek = d.getUTCDay();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return {
    dayOfWeek,
    dayName: DAY_NAMES_AR[dayOfWeek],
    hhmm: `${hh}:${mm}`,
    hhmmss: `${hh}:${mm}:${ss}`,
    dateStr: `${year}-${month}-${day}`
  };
}

export function formatOffsetToRiyadh(gollionStartIso: string, offsetMinutes: number) {
  const startDate = new Date(gollionStartIso);
  if (Number.isNaN(startDate.getTime())) {
    return { hhmm: "--:--", cycleDay: 1, label: "غير محدد" };
  }
  const riyadhOffset = 3 * 60 * 60 * 1000;
  const targetMs = startDate.getTime() + (Number(offsetMinutes) || 0) * 60000 + riyadhOffset;
  const targetDate = new Date(targetMs);
  const hh = String(targetDate.getUTCHours()).padStart(2, "0");
  const mm = String(targetDate.getUTCMinutes()).padStart(2, "0");
  const startDay = Math.floor((startDate.getTime() + riyadhOffset) / 86400000);
  const targetDay = Math.floor(targetMs / 86400000);
  const cycleDay = Math.max(1, targetDay - startDay + 1);
  return {
    hhmm: `${hh}:${mm}`,
    cycleDay,
    label: `اليوم ${cycleDay} · ${hh}:${mm}`
  };
}

export function getClientGollionCycle(gollionStartIso: string, now = new Date()) {
  const start = new Date(gollionStartIso);
  if (Number.isNaN(start.getTime())) return null;
  const diffMin = Math.floor((now.getTime() - start.getTime()) / 60000);
  if (diffMin < 0) {
    return { started: false, cycleIndex: -1, cycleMinute: -1, nextCycleInMinutes: Math.abs(diffMin) };
  }
  return {
    started: true,
    cycleIndex: Math.floor(diffMin / 2880),
    cycleMinute: diffMin % 2880,
    nextCycleInMinutes: 2880 - (diffMin % 2880)
  };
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
      timeStyle: "short"
    }).format(d);
  } catch {
    return d.toISOString();
  }
}
