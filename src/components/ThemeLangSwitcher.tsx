import React from "react";
import { createTranslator } from "../i18n";
import { DashboardLang, DashboardTheme } from "../types";

interface ThemeLangSwitcherProps {
  lang: DashboardLang;
  theme: DashboardTheme;
  onChangeLang: (lang: DashboardLang) => void;
  onChangeTheme: (theme: DashboardTheme) => void;
  compact?: boolean;
}

export const ThemeLangSwitcher: React.FC<ThemeLangSwitcherProps> = ({
  lang,
  theme,
  onChangeLang,
  onChangeTheme,
  compact = false
}) => {
  const t = createTranslator(lang);

  const langs: Array<{ id: DashboardLang; label: string }> = [
    { id: "ar", label: "العربية" },
    { id: "en", label: "EN" },
    { id: "ru", label: "RU" }
  ];

  const themes: Array<{ id: DashboardTheme; aria: string; color: string }> = [
    { id: "dark", aria: t("themeDark"), color: "#090B10" },
    { id: "light", aria: t("themeLight"), color: "#2563EB" },
    { id: "feminine", aria: t("themeFeminine"), color: "#DB2777" }
  ];

  const activeModeLabelColor =
    theme === "dark" ? "#F59E0B" : theme === "light" ? "#2563EB" : "#DB2777";

  // Fixed RTL order on container so Languages are cleanly on the RIGHT and Mode + color swatches are cleanly on the LEFT
  return (
    <div
      dir="rtl"
      className={`w-full flex items-center justify-between gap-2 ${
        compact ? "text-[10.5px] sm:text-[11.5px]" : "text-[11px] sm:text-[12px]"
      }`}
    >
      {/* Right Side: Languages (Active language text colored by active mode: gold/blue/pink, NO card box) */}
      <div
        role="group"
        aria-label={t("langLabel")}
        className="inline-flex items-center gap-1.5 sm:gap-2.5"
      >
        {langs.map((item, idx) => {
          const active = lang === item.id;
          return (
            <React.Fragment key={item.id}>
              {idx > 0 && (
                <span className="v-text-muted opacity-40 select-none" aria-hidden="true">
                  ·
                </span>
              )}
              <button
                type="button"
                onClick={() => onChangeLang(item.id)}
                aria-pressed={active}
                className={`px-0.5 py-0.5 bg-transparent border-0 cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? "font-bold"
                    : "font-medium v-text-muted hover:v-text-primary"
                }`}
                style={active ? { color: activeModeLabelColor } : undefined}
              >
                {item.label}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* Left Side: "المود:" colored by active mode + 3 color circles ONLY (no theme names, no card box) */}
      <div
        role="group"
        aria-label={t("themeLabel")}
        className="inline-flex items-center gap-1.5 sm:gap-2"
      >
        <span
          dir={lang === "ar" ? "rtl" : "ltr"}
          className="font-bold whitespace-nowrap select-none"
          style={{ color: activeModeLabelColor }}
        >
          {t("themeLabel")}:
        </span>

        {themes.map((item) => {
          const active = theme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTheme(item.id)}
              aria-label={item.aria}
              title={item.aria}
              aria-pressed={active}
              className={`w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full cursor-pointer transition-transform shrink-0 ${
                active ? "scale-115 ring-2 ring-offset-1" : "opacity-80 hover:opacity-100 hover:scale-105"
              }`}
              style={{
                backgroundColor: item.color,
                border:
                  item.id === "dark"
                    ? "1.5px solid rgba(255,255,255,0.45)"
                    : "1.5px solid rgba(15,23,42,0.22)",
                boxShadow: active ? `0 0 0 2px ${item.color}55` : undefined
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
