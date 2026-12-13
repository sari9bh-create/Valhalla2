import React from "react";
import { Globe, Palette } from "lucide-react";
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

  const themes: Array<{ id: DashboardTheme; label: string; dot: string }> = [
    { id: "dark", label: t("themeDark"), dot: "#D4A853" },
    { id: "light", label: t("themeLight"), dot: "#2563EB" },
    { id: "feminine", label: t("themeFeminine"), dot: "#DB2777" }
  ];

  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${compact ? "justify-center" : "justify-between"}`}
    >
      {/* 3 Languages Switcher */}
      <div
        role="group"
        aria-label={t("langLabel")}
        className="inline-flex items-center gap-1 p-1 rounded-xl v-surface-2 border v-border"
      >
        <Globe className="w-3.5 h-3.5 v-text-muted mx-1 shrink-0" aria-hidden="true" />
        {langs.map((item) => {
          const active = lang === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeLang(item.id)}
              aria-pressed={active}
              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active ? "v-accent-btn shadow-xs" : "v-text-secondary hover:opacity-90"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 3 Themes Switcher */}
      <div
        role="group"
        aria-label={t("themeLabel")}
        className="inline-flex items-center gap-1 p-1 rounded-xl v-surface-2 border v-border"
      >
        <Palette className="w-3.5 h-3.5 v-text-muted mx-1 shrink-0" aria-hidden="true" />
        {themes.map((item) => {
          const active = theme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTheme(item.id)}
              aria-pressed={active}
              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active ? "v-accent-btn shadow-xs" : "v-text-secondary hover:opacity-90"
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/20"
                style={{ backgroundColor: item.dot }}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
