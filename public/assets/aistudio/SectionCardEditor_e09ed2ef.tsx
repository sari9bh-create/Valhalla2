import React, { useState } from "react";
import { ChevronDown, ChevronUp, Palette, Send, Sparkles } from "lucide-react";
import { SectionConfig } from "../types";
import { COLOR_PRESETS, colorNumberToHex, hexToColorNumber } from "../utils/clientHelpers";
import { DiscordEmbedPreview } from "./DiscordEmbedPreview";
import { ImageField } from "./ImageField";

interface SectionCardEditorProps {
  section: SectionConfig;
  previewTitle?: string;
  previewText: string;
  previewFooter?: string;
  previewThumbnail?: string;
  previewImage?: string;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onTestSend: () => Promise<void>;
  testingSend: boolean;
}

export const SectionCardEditor: React.FC<SectionCardEditorProps> = ({
  section,
  previewTitle,
  previewText,
  previewFooter,
  previewThumbnail,
  previewImage,
  onUpdateSection,
  onTestSend,
  testingSend
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const hexColor = colorNumberToHex(section.color);

  return (
    <section
      aria-label={`تعديل بطاقة Discord لقسم ${section.name}`}
      className="bg-[#121826] border border-slate-800 rounded-2xl p-3 sm:p-4 lg:sticky lg:top-16 lg:z-20 shadow-lg"
    >
      {/* Top Studio Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ backgroundColor: hexColor }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-[13.5px] sm:text-[14.5px] font-bold text-slate-100 truncate">
              بطاقة Discord — {section.name}
            </h2>
            <p className="hidden sm:block text-[10.5px] text-slate-400 truncate">
              التعديلات والصور هنا تُعمّم تلقائياً على جميع رسائل القسم وفي الإرسال إلى Discord
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={section.enabled}
            onClick={() => onUpdateSection({ enabled: !section.enabled })}
            className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              section.enabled
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25"
                : "bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            {section.enabled ? "القسم مفعّل" : "القسم متوقف"}
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "فتح محرر البطاقة" : "طي محرر البطاقة"}
            className="min-h-[34px] min-w-[34px] px-2 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-slate-300 hover:text-white flex items-center gap-1 text-[11px] cursor-pointer"
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            <span className="hidden sm:inline">{collapsed ? "إظهار" : "طي"}</span>
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 pt-3 items-start">
          {/* Controls Column */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor={`sec-name-${section.id}`}
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  اسم القسم في القائمة
                </label>
                <input
                  id={`sec-name-${section.id}`}
                  type="text"
                  value={section.name}
                  onChange={(e) => onUpdateSection({ name: e.target.value })}
                  className="w-full min-h-[36px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor={`sec-title-${section.id}`}
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  عنوان بطاقة Discord (Title)
                </label>
                <input
                  id={`sec-title-${section.id}`}
                  type="text"
                  value={section.title}
                  onChange={(e) => onUpdateSection({ title: e.target.value })}
                  className="w-full min-h-[36px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Color Picker Row */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor={`sec-color-${section.id}`}
                  className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5"
                >
                  <Palette className="w-3.5 h-3.5 text-slate-400" />
                  <span>اللون الجانبي للبطاقة</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
                  {hexColor}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  id={`sec-color-${section.id}`}
                  type="color"
                  value={hexColor}
                  onChange={(e) => onUpdateSection({ color: hexToColorNumber(e.target.value) })}
                  className="w-9 h-8 rounded-lg bg-[#0B0F17] border border-slate-700 cursor-pointer p-0.5"
                />
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-label={`اختيار اللون ${preset}`}
                    onClick={() => onUpdateSection({ color: hexToColorNumber(preset) })}
                    className={`w-6 h-6 rounded-md border transition-transform cursor-pointer ${
                      hexColor === preset
                        ? "border-white scale-110"
                        : "border-white/20 hover:scale-105"
                    }`}
                    style={{ backgroundColor: preset }}
                  />
                ))}
              </div>
            </div>

            {/* Thumbnail & Image */}
            <div className="grid grid-cols-1 gap-2.5 pt-0.5">
              <ImageField
                id={`sec-thumb-${section.id}`}
                label="الصورة المربعة (Thumbnail)"
                hint="تُعمم على القسم"
                value={section.thumbnail || ""}
                onChange={(val) => onUpdateSection({ thumbnail: val })}
                previewShape="square"
              />
              <ImageField
                id={`sec-img-${section.id}`}
                label="الصورة السفلية (Image)"
                hint="تُعمم على القسم"
                value={section.image || ""}
                onChange={(val) => onUpdateSection({ image: val })}
                previewShape="wide"
              />
            </div>
          </div>

          {/* Live Preview Column */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>معاينة حية لشكل بطاقة Discord</span>
              </span>

              <button
                type="button"
                onClick={onTestSend}
                disabled={testingSend}
                className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingSend ? "جارٍ الإرسال..." : "اختبار إرسال لـ Discord"}</span>
              </button>
            </div>

            <DiscordEmbedPreview
              title={previewTitle || section.title || section.name}
              description={previewText}
              color={section.color}
              thumbnail={previewThumbnail || section.thumbnail}
              image={previewImage || section.image}
              footerText={previewFooter}
            />
          </div>
        </div>
      )}
    </section>
  );
};
