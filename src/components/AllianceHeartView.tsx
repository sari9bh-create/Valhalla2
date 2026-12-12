import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  Clock,
  Dices,
  Heart,
  Info,
  Languages,
  Send,
  Trash2,
  UserPlus,
  Users
} from "lucide-react";
import { AllianceHeartConfig, AppConfig, SectionConfig, TrilingualTranslations } from "../types";
import {
  computeNextSendAtClient,
  formatCountdownAr,
  formatIsoDateAr,
  formatMinutesToDurationAr,
  formatTime12HourAr,
  formatTrilingualDiscordBodyClient,
  getClientGollionCycleDay,
  parseBulkNamesClient,
  resolveEffectiveCardImagesClient
} from "../utils/clientHelpers";
import { SectionCardEditor } from "./SectionCardEditor";
import { Time12Picker } from "./Time12Picker";

interface AllianceHeartViewProps {
  section: SectionConfig;
  config: AppConfig;
  isAdmin: boolean;
  onUpdateSection: (sectionId: string, patch: Partial<SectionConfig>) => void;
  onUpdateHeart: (patch: Partial<AllianceHeartConfig>) => void;
  onTranslate: (payload: {
    title: string;
    text: string;
    sourceLang?: "ar" | "en" | "ru";
  }) => Promise<{ sourceLang: "ar" | "en" | "ru"; translations: TrilingualTranslations } | null>;
  onManualDraw: (sendToDiscord: boolean) => Promise<void>;
  onTestSend: (payload: {
    sectionId: string;
    title: string;
    messageTitle?: string;
    text: string;
    translations?: TrilingualTranslations;
    color: number;
    thumbnail: string;
    image: string;
    defaultThumbnail?: string;
    defaultImage?: string;
    footerText: string;
  }) => Promise<void>;
  drawing: boolean;
  testingSend: boolean;
}

export const AllianceHeartView: React.FC<AllianceHeartViewProps> = ({
  section,
  config,
  isAdmin,
  onUpdateSection,
  onUpdateHeart,
  onTranslate,
  onManualDraw,
  onTestSend,
  drawing,
  testingSend
}) => {
  const heart = config.allianceHeart;
  const [bulkInput, setBulkInput] = useState("");
  const [deduplicate, setDeduplicate] = useState(true);
  const [translatingTemplate, setTranslatingTemplate] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const sampleName = heart.pool[0] || heart.winners[0]?.name || "اسم البطل المختار";

  const renderedTranslations = useMemo<TrilingualTranslations>(() => {
    const baseTr = heart.translations;
    const arText = (baseTr?.ar?.text || heart.winTemplate || "").replace(/\{name\}/g, sampleName);
    const enText = (baseTr?.en?.text || heart.winTemplate || "").replace(/\{name\}/g, sampleName);
    const ruText = (baseTr?.ru?.text || heart.winTemplate || "").replace(/\{name\}/g, sampleName);
    return {
      ar: { title: baseTr?.ar?.title || section.title || section.name, text: arText },
      en: { title: baseTr?.en?.title || "❤️ Alliance Heart", text: enText },
      ru: { title: baseTr?.ru?.title || "❤️ Сердце альянса", text: ruText }
    };
  }, [heart.translations, heart.winTemplate, sampleName, section.title, section.name]);

  const previewDescription = useMemo(
    () =>
      formatTrilingualDiscordBodyClient(
        section.title || section.name,
        renderedTranslations.ar.text,
        renderedTranslations
      ),
    [renderedTranslations, section.title, section.name]
  );

  const cycleInfo = useMemo(
    () => getClientGollionCycleDay(config.gollionAnchorDate, now),
    [config.gollionAnchorDate, now]
  );

  const nextDrawDate = useMemo(
    () =>
      heart.enabled
        ? computeNextSendAtClient(
            { cycleDay: heart.cycleDay || 1, times: [heart.drawTime || "20:50"] },
            config.gollionAnchorDate,
            now,
            true
          )
        : null,
    [heart.enabled, heart.cycleDay, heart.drawTime, config.gollionAnchorDate, now]
  );

  const effectiveImgs = resolveEffectiveCardImagesClient(heart, section);

  const handleAppendNames = () => {
    if (!bulkInput.trim()) return;
    const nextPool = parseBulkNamesClient(bulkInput, heart.pool, deduplicate);
    onUpdateHeart({
      pool: nextPool,
      emptyCycleStartedAt: nextPool.length > 0 ? null : heart.emptyCycleStartedAt
    });
    setBulkInput("");
  };

  const handleReplacePool = () => {
    const nextPool = parseBulkNamesClient(bulkInput, [], deduplicate);
    onUpdateHeart({
      pool: nextPool,
      emptyCycleStartedAt: nextPool.length > 0 ? null : heart.emptyCycleStartedAt
    });
    setBulkInput("");
  };

  const handleRemoveName = (idx: number) => {
    const nextPool = heart.pool.filter((_, i) => i !== idx);
    onUpdateHeart({ pool: nextPool });
  };

  const handleTranslateTemplate = async () => {
    setTranslatingTemplate(true);
    try {
      const res = await onTranslate({
        title: section.title || section.name,
        text: heart.winTemplate
      });
      if (res?.translations) {
        onUpdateHeart({ translations: res.translations });
      }
    } finally {
      setTranslatingTemplate(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Pinned Discord Card Studio for Alliance Heart */}
      <SectionCardEditor
        section={section}
        isAdmin={isAdmin}
        previewTitle={section.title || section.name}
        previewText={previewDescription}
        previewFooter="إدارة تنبيهات Valhalla · قرعة قلب التحالف"
        previewThumbnail={effectiveImgs.thumbnail}
        previewImage={effectiveImgs.image}
        onUpdateSection={(patch) => {
          onUpdateSection(section.id, patch);
          const heartPatch: Partial<AllianceHeartConfig> = {};
          if (patch.thumbnail !== undefined) heartPatch.thumbnail = patch.thumbnail;
          if (patch.image !== undefined) heartPatch.image = patch.image;
          if (patch.defaultThumbnail !== undefined) heartPatch.defaultThumbnail = patch.defaultThumbnail;
          if (patch.defaultImage !== undefined) heartPatch.defaultImage = patch.defaultImage;
          if (patch.defaultImagesConfirmed !== undefined) {
            heartPatch.defaultImagesConfirmed = patch.defaultImagesConfirmed;
          }
          if (Object.keys(heartPatch).length > 0) {
            onUpdateHeart(heartPatch);
          }
        }}
        testingSend={testingSend}
        onTestSend={() =>
          onTestSend({
            sectionId: "heart",
            title: section.title || section.name,
            messageTitle: section.title || section.name,
            text: renderedTranslations.ar.text,
            translations: renderedTranslations,
            color: section.color,
            thumbnail: heart.thumbnail || section.thumbnail || "",
            image: heart.image || section.image || "",
            defaultThumbnail: heart.defaultThumbnail || section.defaultThumbnail || "",
            defaultImage: heart.defaultImage || section.defaultImage || "",
            footerText: "إدارة تنبيهات Valhalla"
          })
        }
      />

      {/* How the Raffle Works + Live Countdown */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
                آلية عمل قرعة «قلب التحالف» بتوقيت السعودية (نظام 12 ساعة)
              </h3>
              <p className="text-[11.5px] sm:text-[12.5px] text-slate-300 leading-relaxed">
                تعمل القرعة تلقائياً في{" "}
                <span className="text-white font-semibold">
                  اليوم {heart.cycleDay === 2 ? "الثاني" : "الأول"}
                </span>{" "}
                من دورة الـ 48 ساعة عند الساعة{" "}
                <span className="font-mono text-emerald-300">
                  {formatTime12HourAr(heart.drawTime || "20:50")}
                </span>{" "}
                بتوقيت السعودية (Asia/Riyadh). عند الفوز يُحذف اسم الفائز تلقائياً من القائمة ويُرسل باللغات الثلاث إلى Discord، وإذا فرغت القائمة يرسل النظام تنبيهاً متكرراً كل{" "}
                <span className="font-mono text-amber-300">
                  {formatMinutesToDurationAr(heart.emptyAlertIntervalMinutes)}
                </span>{" "}
                لتعبئتها.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-center shrink-0">
            <div className="text-[10px] text-rose-200">العد التنازلي للسحب القادم</div>
            <div className="text-[14px] font-bold font-mono text-rose-300 tabular-nums mt-0.5">
              {heart.enabled ? formatCountdownAr(nextDrawDate, now) : "متوقف"}
            </div>
            {cycleInfo.started && (
              <div className="text-[10px] text-slate-400 mt-0.5">
                الدورة #{cycleInfo.cycleIndex + 1} · اليوم {cycleInfo.cycleDay}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Raffle Schedule & Template Settings (Zero Minute Offset) */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-rose-400" />
            <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              جدولة القرعة وتنبيه نفاد الأسماء
            </h3>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={heart.enabled}
            onClick={() => onUpdateHeart({ enabled: !heart.enabled })}
            className={`min-h-[36px] px-3 rounded-lg text-[11px] sm:text-[12px] font-semibold border cursor-pointer transition-colors ${
              heart.enabled
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                : "bg-slate-800 border-slate-700 text-slate-400"
            }`}
          >
            {heart.enabled ? "السحب التلقائي مفعّل" : "السحب التلقائي متوقف"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="heart-cycle-day"
              className="block text-[11.5px] font-medium text-slate-300 mb-1"
            >
              يوم التشغيل من دورة 48 ساعة
            </label>
            <select
              id="heart-cycle-day"
              value={heart.cycleDay || 1}
              onChange={(e) => onUpdateHeart({ cycleDay: Number(e.target.value) === 2 ? 2 : 1 })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-rose-500"
            >
              <option value={1}>اليوم الأول من الدورة</option>
              <option value={2}>اليوم الثاني من الدورة</option>
            </select>
          </div>

          <div>
            <span className="block text-[11.5px] font-medium text-slate-300 mb-1">
              وقت السحب (توقيت السعودية 12 ساعة)
            </span>
            <Time12Picker
              value={heart.drawTime || "20:50"}
              onChange={(val) => onUpdateHeart({ drawTime: val })}
              ariaLabel="وقت سحب قلب التحالف"
            />
          </div>

          <div>
            <label
              htmlFor="heart-empty-interval"
              className="block text-[11.5px] font-medium text-slate-300 mb-1"
            >
              تكرار تنبيه نفاد الأسماء (بالدقائق)
            </label>
            <input
              id="heart-empty-interval"
              type="number"
              min={15}
              max={2880}
              value={heart.emptyAlertIntervalMinutes}
              onChange={(e) =>
                onUpdateHeart({
                  emptyAlertIntervalMinutes: Math.max(15, Number(e.target.value) || 300)
                })
              }
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-rose-500"
            />
            <span className="block text-[10.5px] text-slate-400 mt-1">
              يعادل {formatMinutesToDurationAr(heart.emptyAlertIntervalMinutes)}
            </span>
          </div>

          <div>
            <label
              htmlFor="heart-empty-channel"
              className="block text-[11.5px] font-medium text-slate-300 mb-1"
            >
              قناة تنبيه نفاد الأسماء
            </label>
            <select
              id="heart-empty-channel"
              value={heart.emptyAlertChannelId}
              onChange={(e) => onUpdateHeart({ emptyAlertChannelId: e.target.value })}
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-rose-500"
            >
              {config.channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <label
              htmlFor="heart-win-template"
              className="text-[11.5px] font-medium text-slate-300"
            >
              قالب رسالة الفائز — استخدم <code className="text-rose-300 font-mono">{"{name}"}</code> لإدراج الاسم
            </label>
            <button
              type="button"
              disabled={translatingTemplate}
              onClick={handleTranslateTemplate}
              className="min-h-[28px] px-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-[10.5px] flex items-center gap-1 cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{translatingTemplate ? "جارٍ الترجمة..." : "ترجمة القالب للغات الثلاث"}</span>
            </button>
          </div>
          <textarea
            id="heart-win-template"
            rows={4}
            value={heart.winTemplate}
            onChange={(e) => onUpdateHeart({ winTemplate: e.target.value })}
            className="w-full bg-[#0B0F17] border border-slate-700/80 rounded-xl p-2.5 text-[12px] text-slate-100 leading-relaxed focus:outline-none focus:border-rose-500"
          />
        </div>
      </section>

      {/* Bulk Names Pool & Manual Draw */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-rose-400" />
              <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
                قائمة أسماء القرعة (إضافة دفعة واحدة)
              </h3>
            </div>
            <span className="text-[12px] font-mono font-bold text-rose-300 tabular-nums">
              الأسماء المتبقية: {heart.pool.length}
            </span>
          </div>

          <div>
            <label
              htmlFor="heart-bulk-names"
              className="block text-[11.5px] text-slate-300 mb-1.5"
            >
              أدخل قائمة الأسماء هنا بحيث يحتوي <strong className="text-white">كل سطر على اسم واحد</strong>:
            </label>
            <textarea
              id="heart-bulk-names"
              rows={7}
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              placeholder={"مثال:\nأحمد\nسارة\nفهد\nنورة"}
              className="w-full bg-[#0B0F17] border border-slate-700/80 rounded-xl p-3 text-[12.5px] text-slate-100 placeholder:text-slate-600 leading-relaxed focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-[11.5px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={deduplicate}
                onChange={(e) => setDeduplicate(e.target.checked)}
                className="rounded border-slate-600 bg-[#0B0F17] text-rose-500"
              />
              <span>تجاهل الأسماء المكررة تلقائياً</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAppendNames}
                disabled={!bulkInput.trim()}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white text-[11.5px] sm:text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>إضافة للقائمة</span>
              </button>

              <button
                type="button"
                onClick={handleReplacePool}
                disabled={!bulkInput.trim()}
                className="min-h-[38px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-slate-700 text-slate-200 text-[11.5px] cursor-pointer transition-colors"
              >
                استبدال القائمة
              </button>
            </div>
          </div>

          {/* Remaining Pool List */}
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-slate-300">
                الأسماء الجاهزة للسحب ({heart.pool.length})
              </span>
              {heart.pool.length > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdateHeart({ pool: [] })}
                  className="text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  تفريغ القائمة
                </button>
              )}
            </div>

            {heart.pool.length === 0 ? (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 flex items-center gap-2 text-[11.5px] text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>القائمة فارغة حالياً. أضف الأسماء في المستطيل أعلاه لتفعيل السحب.</span>
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded-xl bg-[#0B0F17] border border-slate-800">
                {heart.pool.map((playerName, idx) => (
                  <span
                    key={`${playerName}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#192234] border border-slate-700/80 px-2.5 py-1 text-[11.5px] text-slate-100"
                  >
                    <span>{playerName}</span>
                    <button
                      type="button"
                      aria-label={`حذف ${playerName} من القرعة`}
                      onClick={() => handleRemoveName(idx)}
                      className="text-slate-400 hover:text-rose-400 cursor-pointer leading-none"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Manual Draw Actions */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={drawing || heart.pool.length === 0}
              onClick={() => onManualDraw(true)}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-gradient-to-l from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 disabled:opacity-45 text-white text-[12px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <Send className="w-4 h-4" />
              <span>{drawing ? "جارٍ السحب..." : "سحب يدوي + إرسال لـ Discord"}</span>
            </button>

            <button
              type="button"
              disabled={drawing || heart.pool.length === 0}
              onClick={() => onManualDraw(false)}
              className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-slate-700 text-slate-100 text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Dices className="w-4 h-4 text-rose-400" />
              <span>سحب يدوي (بدون إرسال)</span>
            </button>
          </div>
        </section>

        {/* Winners History */}
        <section className="lg:col-span-5 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
                سجل الفائزين ({heart.winners.length})
              </h3>
            </div>
            {heart.winners.length > 0 && (
              <button
                type="button"
                onClick={() => onUpdateHeart({ winners: [] })}
                className="text-[11px] text-slate-400 hover:text-rose-400 cursor-pointer"
              >
                مسح السجل
              </button>
            )}
          </div>

          {heart.winners.length === 0 ? (
            <div className="rounded-xl bg-[#0B0F17] border border-slate-800/80 p-6 text-center space-y-1.5">
              <Heart className="w-6 h-6 text-rose-500/50 mx-auto" />
              <p className="text-[12px] text-slate-400">
                لم يتم سحب أي فائز بعد. عند الفوز يُحذف الاسم تلقائياً من القائمة ويُحفظ هنا.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {heart.winners.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl bg-[#0B0F17] border border-slate-800/90 p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold text-slate-100 truncate">
                      ❤️ {w.name}
                    </div>
                    <div className="text-[10.5px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span>{formatIsoDateAr(w.drawnAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {w.manual
                          ? "سحب يدوي"
                          : `دورة #${(w.cycleIndex ?? 0) + 1}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={w.sentToDiscord ? "text-emerald-400" : "text-slate-500"}>
                        {w.sentToDiscord ? "أُرسل لـ Discord" : "محلي فقط"}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={`حذف سجل الفائز ${w.name}`}
                    onClick={() =>
                      onUpdateHeart({
                        winners: heart.winners.filter((item) => item.id !== w.id)
                      })
                    }
                    className="min-h-[32px] min-w-[32px] rounded-lg text-slate-500 hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
