import React, { useEffect, useMemo, useState } from "react";
import { Calendar, Clock, Database, Play, RefreshCw } from "lucide-react";
import { AppConfig, CronResponse } from "../types";
import {
  formatMinutesToDurationAr,
  formatOffsetToRiyadh,
  getClientGollionCycle,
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
    () => getClientGollionCycle(config.gollionStart, now),
    [config.gollionStart, now]
  );

  const todaysTasks = useMemo(() => {
    const list: Array<{
      id: string;
      time: string;
      taskName: string;
      sectionName: string;
      sectionId: string;
      enabled: boolean;
    }> = [];

    for (const msg of config.weeklyMessages) {
      if (!msg.days.includes(riyadh.dayOfWeek)) continue;
      const sec = config.sections[msg.channel];
      const isEnabled = msg.enabled && (sec ? sec.enabled : true);
      for (const t of msg.times) {
        list.push({
          id: `${msg.id}-${t}`,
          time: t,
          taskName: msg.taskName,
          sectionName: sec?.name || msg.channel,
          sectionId: msg.channel,
          enabled: isEnabled
        });
      }
    }

    list.sort((a, b) => a.time.localeCompare(b.time));
    return list;
  }, [config.weeklyMessages, config.sections, riyadh.dayOfWeek]);

  const storageLabel =
    storageMode === "upstash"
      ? "Upstash Redis REST (سحابي)"
      : storageMode === "kv"
      ? "Vercel KV (سحابي)"
      : "تخزين محلي (معاينة — يُربط تلقائياً بـ Upstash عند إضافة متغيرات البيئة)";

  return (
    <div className="space-y-4">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            <span>توقيت الرياض (GMT+3)</span>
          </div>
          <div className="text-[16px] sm:text-[18px] font-bold font-mono text-slate-100 tabular-nums mt-1">
            {riyadh.hhmmss}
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
            {gollionCycle?.started ? `#${gollionCycle.cycleIndex + 1}` : "لم تبدأ"}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            {gollionCycle?.started
              ? `متبقي ${formatMinutesToDurationAr(gollionCycle.nextCycleInMinutes)} للدورة القادمة`
              : "تبدأ حسب التاريخ المحدد"}
          </div>
        </div>

        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>مهام اليوم ({riyadh.dayName})</span>
          </div>
          <div className="text-[16px] sm:text-[18px] font-bold font-mono text-emerald-300 tabular-nums mt-1">
            {todaysTasks.filter((t) => t.enabled).length}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            إجمالي المجدول اليوم: {todaysTasks.length}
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
              يفحص المهام المستحقة في الدقيقة الحالية بتوقيت GMT+3، ودورة الغوليون (48 ساعة)، وقرعة قلب التحالف.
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
                نتيجة آخر فحص ({lastCronResult.riyadh?.hhmm} GMT+3):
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

      {/* Today's Schedule + Gollion Offsets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
          <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
            جدول مهام اليوم ({riyadh.dayName})
          </h3>
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {todaysTasks.map((t) => {
              const isPast = t.time < riyadh.hhmm;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectSection(t.sectionId)}
                  className="w-full text-right rounded-xl bg-[#0B0F17] hover:bg-[#161E31] border border-slate-800/90 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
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
                      {t.sectionName} · {t.enabled ? "مفعّلة" : "متوقفة"}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[12px] tabular-nums shrink-0 ${
                      isPast ? "text-slate-500" : "text-indigo-300 font-semibold"
                    }`}
                  >
                    {t.time}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
          <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
            مواعيد دورة فخ الغوليون وقلب التحالف
          </h3>
          <div className="space-y-2">
            {config.gollionMessages.map((gm) => {
              const info = formatOffsetToRiyadh(config.gollionStart, gm.offset);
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
                      إزاحة +{gm.offset} دقيقة
                    </div>
                  </div>
                  <span className="font-mono text-[11.5px] text-amber-300 tabular-nums shrink-0">
                    {info.label}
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
                  إزاحة +{config.allianceHeart.offsetFromGollionStart} دقيقة · متبقي{" "}
                  {config.allianceHeart.pool.length} اسم
                </div>
              </div>
              <span className="font-mono text-[11.5px] text-rose-300 tabular-nums shrink-0">
                {
                  formatOffsetToRiyadh(
                    config.gollionStart,
                    config.allianceHeart.offsetFromGollionStart
                  ).label
                }
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
