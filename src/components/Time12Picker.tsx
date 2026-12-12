import React from "react";

interface Time12PickerProps {
  value: string; // canonical "HH:MM" (Asia/Riyadh)
  onChange: (nextHhmm: string) => void;
  ariaLabel?: string;
  compact?: boolean;
}

export const Time12Picker: React.FC<Time12PickerProps> = ({
  value,
  onChange,
  ariaLabel = "اختيار الوقت بنظام 12 ساعة",
  compact = false
}) => {
  const [hStr, mStr] = (value || "09:00").split(":");
  const h24 = Math.max(0, Math.min(23, Number(hStr) || 0));
  const mm = Math.max(0, Math.min(59, Number(mStr) || 0));
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  const emit = (nextH12: number, nextMin: number, nextPm: boolean) => {
    let computed24 = nextH12 % 12;
    if (nextPm) computed24 += 12;
    onChange(`${String(computed24).padStart(2, "0")}:${String(nextMin).padStart(2, "0")}`);
  };

  const baseCls = compact
    ? "min-h-[32px] bg-[#0B0F17] border border-slate-700 rounded-lg px-1.5 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
    : "min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer";

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={ariaLabel} dir="ltr">
      <select
        aria-label="الساعة"
        value={h12}
        onChange={(e) => emit(Number(e.target.value), mm, isPm)}
        className={baseCls}
      >
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
          <option key={h} value={h} className="bg-[#121826]">
            {String(h).padStart(2, "0")}
          </option>
        ))}
      </select>

      <span className="text-slate-400 font-mono text-[12px]">:</span>

      <select
        aria-label="الدقيقة"
        value={mm}
        onChange={(e) => emit(h12, Number(e.target.value), isPm)}
        className={baseCls}
      >
        {Array.from({ length: 60 }, (_, i) => i).map((m) => (
          <option key={m} value={m} className="bg-[#121826]">
            {String(m).padStart(2, "0")}
          </option>
        ))}
      </select>

      <select
        aria-label="الفترة صباحاً أو مساءً"
        value={isPm ? "PM" : "AM"}
        onChange={(e) => emit(h12, mm, e.target.value === "PM")}
        className={baseCls}
        dir="rtl"
      >
        <option value="AM" className="bg-[#121826]">
          صباحاً (AM)
        </option>
        <option value="PM" className="bg-[#121826]">
          مساءً (PM)
        </option>
      </select>
    </div>
  );
};
