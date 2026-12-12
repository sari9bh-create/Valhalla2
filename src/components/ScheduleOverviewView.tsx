import React, { useEffect, useMemo, useState } from "react";
import { Calendar, Clock, Database, Play, RefreshCw } from "lucide-react";
import { AppConfig, CronResponse } from "../types";
import {
  colorNumberToHex,
  computeNextSendAtClient,
  formatCountdownAr,
  formatTime12HourAr,
  formatTime12HourCompact,
  getClientGollionCycleDay,
  getRiyadhNowParts
} from "../utils/clientHelpers";

interface ScheduleOverviewViewProps {
  config: AppConfig;
  storageMode: string;
  onRunCron: () => Promise<CronResponse | null>;
  runningCron: boolean;
  lastCronResult: CronResponse | null;
  onSelectSection: (sectionId: string) => void;
}

export const ScheduleOverviewView: React.FC<ScheduleOverviewViewProps> = ({
  config,
  storageMode,
  onRunCron,
  runningCron,
  lastCronResult,
  onSelectSection
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const riyadh = useMemo(() => getRiyadhNowParts(now), [now]);
  const gollionCycle = useMemo(
    () => getClientGollionCycleDay(config.gollionAnchorDate, now),
    [config.gollionAnchorDate, now]
  );

  // Ordered queue of all upcoming tasks (soonest first, recently sent pushed to bottom)
  const upcomingQueue = useMemo(() => {
    const list: Array<{
      id: string;
      taskName: string;
      sectionName: string;
      sectionId: string;
      colorHex: string;
      nextDate: Date | null;
      enabled: boolean;
      scheduleLabel: string;
    }> = [];

    for (const msg of config.weeklyMessages) {
      const sec = config.sections[msg.channel];
      const isEnabled = msg.enabled && (sec ? sec.enabled : true);
      const nextDate = computeNextSendAtClient(msg, config.gollionAnchorDate, now, false);
      list.push({
        id: msg.id,
        taskName: msg.taskName,
        sectionName: sec?.name || msg.channel,
        sectionId: msg.channel,
        colorHex: colorNumberToHex(msg.color ?? sec?.color),
        nextDate,
        enabled: isEnabled,
        scheduleLabel: msg.times.map(formatTime12HourCompact).join("، ")
      });
    }

    for (const gm of config.gollionMessages) {
      const sec = config.sections.gollion;
      const isEnabled = gm.enabled && (sec ? sec.enabled : true);
      const nextDate = computeNextSendAtClient(gm, config.gollionAnchorDate, now, true);
      list.push({
        id: gm.id,
        taskName: gm.taskName,
        sectionName: sec?.name || "فخ الغوليون",
        sectionId: "gollion",
        colorHex: colorNumberToHex(gm.color ?? sec?.color),
        nextDate,
        enabled: isEnabled,
        scheduleLabel: `اليوم ${gm.cycleDay} · ${gm.times.map(formatTime12HourCompact).join("، ")}`
      });
    }

    list.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const aMs = a.nextDate ? a.nextDate.getTime() : Number.MAX_SAFE_INTEGER;
      const bMs = b.nextDate ? b.nextDate.getTime() : Number.MAX_SAFE_INTEGER;
      return aMs - bMs;
    });

    return list;
  }, [config.weeklyMessages, config.gollionMessages, config.sections, config.gollionAnchorDate, now]);

  const todaysCount = useMemo(() => {
    return config.weeklyMessages.filter(
      (m) => m.enabled && (config.sections[m.channel]?.enabled ?? true) && m.days.includes(riyadh.dayOfWeek)
    ).length;
  }, [config.weeklyMessages, config.sections, riyadh.dayOfWeek]);

  const storageLabel =
    storageMode === "upstash"
      ? "Upstash Redis REST (سحابي)"
      : storageMode === "kv"
      ? "Vercel KV (سحابي)"
      : "تخزين محلي (معاينة — يُربط تلقائياً بـ Upstash عند إضافة متغيرات البيئة)";

  const heartNextDate = useMemo(
    () =>
      config.allianceHeart.enabled
        ? computeNextSendAtClient(
            {
              cycleDay: config.allianceHeart.cycleDay || 1,
              times: [config.allianceHeart.drawTime || "20:50"]
            },
            config.gollionAnchorDate,
            now,
            true
          )
        : null,
    [config.allianceHeart, config.gollionAnchorDate, now]
  );

  return (
    <div className="space-y-4">
      {/* Top KPI Summary Strip — Exclusive Asia/Riyadh 12h Clock */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            <span>التوقيت السعودي (Asia/Riyadh)</span>
          </div>
          <div className="text-[15px] sm:text-[17px] font-bold font-mono text-slate-100 tabular-nums mt-1">
            {riyadh.time12}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            {riyadh.dayName} · {riyadh.dateStr}
          </div>
        </div>

        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
            <span>دورة فخ الغوليون</span>
          </div>
          <div className="text-[15px] sm:text-[17px] font-bold font-mono text-amber-300 tabular-nums mt-1">
            {gollionCycle.started ? `#${gollionCycle.cycleIndex + 1} · اليوم ${gollionCycle.cycleDay}` : "لم تبدأ"}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            دورة كل 48 ساعة حسب التاريخ السعودي
          </div>
        </div>

        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>مهام اليوم ({riyadh.dayName})</span>
          </div>
          <div className="text-[16px] sm:text-[18px] font-bold font-mono text-emerald-300 tabular-nums mt-1">
            {todaysCount}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            إجمالي المهام في النظام: {upcomingQueue.length}
          </div>
        </div>

        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-sky-400" />
            <span>قاعدة البيانات</span>
          </div>
          <div className="text-[12.5px] sm:text-[13.5px] font-bold text-sky-300 mt-1.5 leading-snug">
            {storageMode === "local" ? "وضع المعاينة المحلي" : "متصل بالسحابة"}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5 truncate" title={storageLabel}>
            {storageLabel}
          </div>
        </div>
      </div>

      {/* Manual Cron Execution Card */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              مجدول الإرسال التلقائي (/api/cron)
            </h2>
            <p className="text-[11px] sm:text-[12px] text-slate-400 mt-0.5">
              يفحص التوقيت السعودي (Asia/Riyadh) كل دقيقة ويرسل الرسالة المنسقة باللغات الثلاث مع نقل الرسالة المرسلة تلقائياً لأسفل القائمة.
            </p>
          </div>

          <button
            type="button"
            disabled={runningCron}
            onClick={onRunCron}
            className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[12px] font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors"
          >
            <Play className="w-4 h-4" />
            <span>{runningCron ? "جارٍ الفحص..." : "تشغيل الفحص الآن"}</span>
          </button>
        </div>

        {lastCronResult && (
          <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3 space-y-2 text-[11.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                نتيجة آخر فحص ({formatTime12HourAr(lastCronResult.riyadh?.hhmm || "")} بتوقيت السعودية):
              </span>
              <span className="font-mono text-slate-300 tabular-nums">
                تم الإرسال: {lastCronResult.sentCount} · أخطاء: {lastCronResult.errorCount}
              </span>
            </div>

            {lastCronResult.logs.length === 0 ? (
              <p className="text-slate-400">لا توجد مهام مستحقة في هذه الدقيقة.</p>
            ) : (
              <div className="space-y-1.5">
                {lastCronResult.logs.map((log, i) => (
                  <div
                    key={`${log.id || log.taskName}-${i}`}
                    className={`rounded-lg px-2.5 py-1.5 border ${
                      log.ok
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                        : "bg-rose-500/10 border-rose-500/25 text-rose-200"
                    }`}
                  >
                    <div className="font-medium">{log.taskName}</div>
                    {log.error && <div className="text-[10.5px] mt-0.5">{log.error}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Upcoming Ordered Queue + Gollion/Heart Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              طابور الإرسال القادم (الأقرب أولاً — والمرسلة بالأسفل)
            </h3>
          </div>
          <div className="space-y-2 max-h-[440px] overflow-y-auto">
            {upcomingQueue.slice(0, 40).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectSection(t.sectionId)}
                style={{ borderRightColor: t.colorHex }}
                className="w-full text-right rounded-xl bg-[#0B0F17] hover:bg-[#161E31] border border-slate-800/90 border-r-4 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div
                    className={`text-[12px] font-semibold truncate ${
                      t.enabled ? "text-slate-100" : "text-slate-500 line-through"
                    }`}
                  >
                    {t.taskName}
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    {t.sectionName} · {t.scheduleLabel}
                  </div>
                </div>
                <span
                  className={`font-mono text-[11px] tabular-nums shrink-0 ${
                    t.enabled ? "text-emerald-300 font-semibold" : "text-slate-500"
                  }`}
                >
                  {t.enabled ? formatCountdownAr(t.nextDate, now) : "متوقف"}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
          <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
            مواعيد فخ الغوليون وقلب التحالف (12 ساعة)
          </h3>
          <div className="space-y-2">
            {config.gollionMessages.map((gm) => {
              const nextDt = computeNextSendAtClient(gm, config.gollionAnchorDate, now, true);
              return (
                <button
                  key={gm.id}
                  type="button"
                  onClick={() => onSelectSection("gollion")}
                  className="w-full text-right rounded-xl bg-[#0B0F17] hover:bg-[#161E31] border border-slate-800/90 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-slate-100 truncate">
                      {gm.taskName}
                    </div>
                    <div className="text-[10.5px] text-slate-400 font-mono">
                      اليوم {gm.cycleDay} · {gm.times.map(formatTime12HourAr).join("، ")}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-amber-300 tabular-nums shrink-0">
                    {gm.enabled ? formatCountdownAr(nextDt, now) : "متوقف"}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onSelectSection("heart")}
              className="w-full text-right rounded-xl bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/30 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-rose-200 truncate">
                  ❤️ قرعة قلب التحالف التلقائية
                </div>
                <div className="text-[10.5px] text-rose-300/80 font-mono">
                  اليوم {config.allianceHeart.cycleDay || 1} ·{" "}
                  {formatTime12HourAr(config.allianceHeart.drawTime || "20:50")} ·{" "}
                  متبقي {config.allianceHeart.pool.length} اسم
                </div>
              </div>
              <span className="font-mono text-[11px] text-rose-300 tabular-nums shrink-0">
                {config.allianceHeart.enabled ? formatCountdownAr(heartNextDate, now) : "متوقف"}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
