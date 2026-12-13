import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Calendar, Check, CheckCircle2, Clock, Copy, Database, Play, RefreshCw, Search } from "lucide-react";
import { AppConfig, CronPingStatus, CronResponse } from "../types";
import {
  DAY_SHORT_AR,
  colorNumberToHex,
  computeNextSendAtClient,
  formatCountdownAr,
  formatIsoDateAr,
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
  cronPing: CronPingStatus | null;
  cronSecretEnabled?: boolean;
  onRefreshStatus?: () => void;
  refreshing?: boolean;
  onSelectSection: (sectionId: string) => void;
}

export const ScheduleOverviewView: React.FC<ScheduleOverviewViewProps> = ({
  config,
  storageMode,
  onRunCron,
  runningCron,
  lastCronResult,
  cronPing,
  cronSecretEnabled = false,
  onRefreshStatus,
  refreshing = false,
  onSelectSection
}) => {
  const [now, setNow] = useState(() => new Date());
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);
  const [queueQuery, setQueueQuery] = useState("");

  const cronEndpointUrl =
    typeof window !== "undefined" ? `${window.location.origin}/api/cron` : "/api/cron";

  const handleCopyCronUrl = async () => {
    try {
      await navigator.clipboard.writeText(cronEndpointUrl);
      setCopiedCronUrl(true);
      window.setTimeout(() => setCopiedCronUrl(false), 2500);
    } catch {
      // ignore clipboard error
    }
  };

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
      hasChannel: boolean;
      scheduleLabel: string;
    }> = [];

    const hasEnabledChannel = (secId: string, taskId: string) =>
      config.channels.some(
        (ch) =>
          Boolean(ch.enabled) &&
          Boolean(ch.webhook && ch.webhook.trim()) &&
          ch.sectionId === secId &&
          (!ch.taskId || ch.taskId === taskId)
      );

    for (const msg of config.weeklyMessages) {
      const sec = config.sections[msg.channel];
      const isEnabled = msg.enabled && (sec ? sec.enabled : true);
      const nextDate = computeNextSendAtClient(msg, config.gollionAnchorDate, now, false);
      const daysText = msg.days.map((d) => DAY_SHORT_AR[d]).join("، ");
      const timesText = msg.times.map(formatTime12HourCompact).join("، ");
      list.push({
        id: msg.id,
        taskName: msg.taskName,
        sectionName: sec?.name || msg.channel,
        sectionId: msg.channel,
        colorHex: colorNumberToHex(msg.color ?? sec?.color),
        nextDate,
        enabled: isEnabled,
        hasChannel: hasEnabledChannel(msg.channel, msg.id),
        scheduleLabel: daysText ? `${daysText} · ${timesText}` : timesText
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
        hasChannel: hasEnabledChannel("gollion", gm.id),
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
  }, [config.weeklyMessages, config.gollionMessages, config.sections, config.channels, config.gollionAnchorDate, now]);

  const filteredQueue = useMemo(() => {
    const q = queueQuery.trim().toLowerCase();
    if (!q) return upcomingQueue;
    return upcomingQueue.filter(
      (item) =>
        item.taskName.toLowerCase().includes(q) ||
        item.sectionName.toLowerCase().includes(q) ||
        item.scheduleLabel.toLowerCase().includes(q)
    );
  }, [upcomingQueue, queueQuery]);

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

        {/* External Cron Setup Helper (required on Vercel Hobby for per-minute automatic execution) */}
        <div className="rounded-xl bg-[#0B0F17] border border-slate-800/90 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-indigo-300">
              رابط المجدول التلقائي الخارجي (cron-job.org — كل 1 دقيقة)
            </span>
            <button
              type="button"
              onClick={handleCopyCronUrl}
              className="min-h-[30px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCronUrl ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedCronUrl ? "تم نسخ الرابط" : "نسخ رابط المجدول"}</span>
            </button>
          </div>
          <div
            dir="ltr"
            className="text-[11px] font-mono text-slate-300 bg-[#121826] border border-slate-800 rounded-lg px-2.5 py-1.5 overflow-x-auto"
          >
            {cronEndpointUrl}
          </div>
          <p className="text-[10.5px] text-slate-400 leading-relaxed">
            على خطة Vercel المجانية يجب تفعيل استدعاء هذا الرابط كل دقيقة عبر cron-job.org.{" "}
            {cronSecretEnabled ? (
              <span className="text-amber-300 font-semibold">
                تنبيه: متغير <span className="font-mono">CRON_SECRET</span> مفعّل حالياً في Vercel، لذا يجب إضافة <span dir="ltr" className="font-mono text-slate-200">?secret=YOUR_SECRET</span> في نهاية الرابط أو ترويسة <span dir="ltr" className="font-mono text-slate-200">Authorization: Bearer YOUR_SECRET</span> (أو حذف CRON_SECRET من Vercel ثم Redeploy).
              </span>
            ) : (
              <span>لا يوجد CRON_SECRET مفعّل حالياً — الرابط أعلاه يعمل مباشرة في cron-job.org.</span>
            )}
          </p>

          {/* External Cron Connectivity Diagnostic */}
          {(() => {
            const ext = cronPing?.external || null;
            const extAtMs = ext?.at ? Date.parse(ext.at) : 0;
            const ageMin = extAtMs > 0 ? Math.max(0, Math.floor((now.getTime() - extAtMs) / 60000)) : null;

            if (ext && ext.status === 401) {
              return (
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-start gap-2 text-rose-200">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">فشل مصادقة المجدول الخارجي (401 Unauthorized)</div>
                      <div className="text-rose-300/90 mt-0.5">
                        {ext.error || "CRON_SECRET غير متطابق."} · آخر محاولة: {formatIsoDateAr(ext.at)}
                      </div>
                    </div>
                  </div>
                  {onRefreshStatus && (
                    <button
                      type="button"
                      onClick={onRefreshStatus}
                      disabled={refreshing}
                      className="min-h-[30px] px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-100 text-[10.5px] font-medium flex items-center gap-1 self-end sm:self-center shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                      <span>تحديث الحالة</span>
                    </button>
                  )}
                </div>
              );
            }

            if (ext && ext.ok && ageMin !== null && ageMin <= 5) {
              return (
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-start gap-2 text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">المجدول التلقائي الخارجي متصل ويعمل</div>
                      <div className="text-emerald-300/85 mt-0.5">
                        آخر استدعاء من cron-job.org: {formatIsoDateAr(ext.at)} (منذ {ageMin} دقيقة)
                      </div>
                    </div>
                  </div>
                  {onRefreshStatus && (
                    <button
                      type="button"
                      onClick={onRefreshStatus}
                      disabled={refreshing}
                      className="min-h-[30px] px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-100 text-[10.5px] font-medium flex items-center gap-1 self-end sm:self-center shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                      <span>تحديث الحالة</span>
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                <div className="flex items-start gap-2 text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">
                      {ext
                        ? `توقف الاتصال التلقائي منذ ${ageMin} دقيقة`
                        : "لم يصل أي استدعاء تلقائي من cron-job.org حتى الآن"}
                    </div>
                    <div className="text-amber-300/90 mt-0.5 leading-relaxed">
                      {ext
                        ? `آخر اتصال مسجّل: ${formatIsoDateAr(ext.at)} — تأكد أن المهمة مفعّلة في cron-job.org كل دقيقة.`
                        : "الإرسال التلقائي في وقته يتطلب اتصال cron-job.org بهذا الرابط كل دقيقة (وتأكد من عدم حظر الرابط بواسطة Vercel Deployment Protection)."}
                    </div>
                  </div>
                </div>
                {onRefreshStatus && (
                  <button
                    type="button"
                    onClick={onRefreshStatus}
                    disabled={refreshing}
                    className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-100 text-[10.5px] font-medium flex items-center gap-1 self-end sm:self-center shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                    <span>تحقق الآن</span>
                  </button>
                )}
              </div>
            );
          })()}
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              طابور الإرسال القادم ({filteredQueue.length})
            </h3>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={queueQuery}
                onChange={(e) => setQueueQuery(e.target.value)}
                placeholder="ابحث في الطابور..."
                aria-label="بحث في طابور الإرسال القادم"
                className="w-full min-h-[34px] bg-[#0B0F17] border border-slate-700/80 rounded-lg pr-8 pl-2.5 py-1 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <div className="space-y-2 max-h-[440px] overflow-y-auto">
            {filteredQueue.length === 0 ? (
              <div className="rounded-xl bg-[#0B0F17] border border-slate-800/80 p-4 text-center text-[11.5px] text-slate-400">
                لا توجد مهام مطابقة للبحث في طابور الإرسال.
              </div>
            ) : (
              filteredQueue.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectSection(t.sectionId)}
                  style={{ borderRightColor: t.colorHex }}
                  className="w-full text-right rounded-xl bg-[#0B0F17] hover:bg-[#161E31] border border-slate-800/90 border-r-4 px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[12px] font-semibold truncate ${
                          t.enabled ? "text-slate-100" : "text-slate-500 line-through"
                        }`}
                      >
                        {t.taskName}
                      </span>
                      {t.enabled && !t.hasChannel && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300 shrink-0">
                          بدون قناة ديسكورد
                        </span>
                      )}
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
              ))
            )}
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
