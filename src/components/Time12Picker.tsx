import React from "react";
import { DashboardLang } from "../types";

interface Time12PickerProps {
  value: string;
  onChange: (nextHhmm: string) => void;
  ariaLabel?: string;
  compact?: boolean;
  disabled?: boolean;
  lang?: DashboardLang;
}

export const Time12Picker: React.FC<Time12PickerProps> = ({
  value,
  onChange,
  ariaLabel = "12h Time Picker",
  compact = false,
  disabled = false,
  lang = "ar"
}) => {
  const [hStr, mStr] = (value || "09:00").split(":");
  const h24 = Math.max(0, Math.min(23, Number(hStr) || 0));
  const mm = Math.max(0, Math.min(59, Number(mStr) || 0));
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  const emit = (nextH12: number, nextMin: number, nextPm: boolean) => {
    if (disabled) return;
    let computed24 = nextH12 % 12;
    if (nextPm) computed24 += 12;
    onChange(`${String(computed24).padStart(2, "0")}:${String(nextMin).padStart(2, "0")}`);
  };

  const baseCls = compact
    ? "min-h-[32px] v-input rounded-lg px-1.5 text-[11px] font-mono cursor-pointer disabled:opacity-50"
    : "min-h-[38px] v-input rounded-lg px-2 text-[12px] font-mono cursor-pointer disabled:opacity-50";

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={ariaLabel} dir="ltr">
      <select
        aria-label="Hour"
        disabled={disabled}
        value={h12}
        onChange={(e) => emit(Number(e.target.value), mm, isPm)}
        className={baseCls}
      >
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
          <option key={h} value={h} style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}>
            {String(h).padStart(2, "0")}
          </option>
        ))}
      </select>

      <span className="v-text-muted font-mono text-[12px]">:</span>

      <select
        aria-label="Minute"
        disabled={disabled}
        value={mm}
        onChange={(e) => emit(h12, Number(e.target.value), isPm)}
        className={baseCls}
      >
        {Array.from({ length: 60 }, (_, i) => i).map((m) => (
          <option key={m} value={m} style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}>
            {String(m).padStart(2, "0")}
          </option>
        ))}
      </select>

      <select
        aria-label="AM/PM"
        disabled={disabled}
        value={isPm ? "PM" : "AM"}
        onChange={(e) => emit(h12, mm, e.target.value === "PM")}
        className={baseCls}
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <option value="AM" style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}>
          {lang === "ar" ? "صباحاً (AM)" : "AM"}
        </option>
        <option value="PM" style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}>
          {lang === "ar" ? "مساءً (PM)" : "PM"}
        </option>
      </select>
    </div>
  );
};
