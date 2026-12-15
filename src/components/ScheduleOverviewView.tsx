import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Lock,
  Play,
  RefreshCw,
  Search
} from "lucide-react";
import { DAY_SHORT_BY_LANG, createTranslator } from "../i18n";
import { AppConfig, CronPingStatus, CronResponse, DashboardLang } from "../types";
import {
  colorNumberToHex,
  computeNextSendAtClient,
  formatCountdownAr,
  formatIsoDateAr,
  formatTime12HourCompact,
  formatTime12HourLoc,
  getClientGollionCycleDay,
  getLocalizedMessageTitleClient,
  getLocalizedSectionNameClient,
  getRiyadhNowParts
} from "../utils/clientHelpers";
import { canRunCheckClient, getDefaultSectionIcon } from "../utils/permissions";
import { SectionEmblemIcon } from "./RankAndSectionIcons";

interface ScheduleOverviewViewProps {
  config: AppConfig;
  lang: DashboardLang;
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
  lang,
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
  const t = createTranslator(lang);
  const dayShorts = DAY_SHORT_BY_LANG[lang];
  const isRtl = lang === "ar";
  const allowRunCheck = canRunCheckClient(config.currentUser);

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
      // ignore
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const riyadh = useMemo(() => getRiyadhNowParts(now, lang), [now, lang]);
  const gollionCycle = useMemo(
    () => getClientGollionCycleDay(config.gollionAnchorDate, now),
    [config.gollionAnchorDate, now]
  );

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
      const daysText = msg.days.map((d) => dayShorts[d]).join(" · ");
      const timesText = msg.times.map((tm) => formatTime12HourCompact(tm, lang)).join(" · ");
      list.push({
        id: msg.id,
        taskName: getLocalizedMessageTitleClient(msg, lang),
        sectionName: getLocalizedSectionNameClient(sec, lang, msg.channel),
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
        taskName: getLocalizedMessageTitleClient(gm, lang),
        sectionName: getLocalizedSectionNameClient(sec, lang, "gollion"),
        sectionId: "gollion",
        colorHex: colorNumberToHex(gm.color ?? sec?.color),
        nextDate,
        enabled: isEnabled,
        hasChannel: hasEnabledChannel("gollion", gm.id),
        scheduleLabel: `${t("dayWord")} ${gm.cycleDay} · ${gm.times
          .map((tm) => formatTime12HourCompact(tm, lang))
          .join(" · ")}`
      });
    }

    list.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const aMs = a.nextDate ? a.nextDate.getTime() : Number.MAX_SAFE_INTEGER;
      const bMs = b.nextDate ? b.nextDate.getTime() : Number.MAX_SAFE_INTEGER;
      return aMs - bMs;
    });

    return list;
  }, [config.weeklyMessages, config.gollionMessages, config.sections, config.channels, config.gollionAnchorDate, now, lang]);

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
      ? t("storageUpstashRedis")
      : storageMode === "kv"
      ? t("storageVercelKv")
      : t("storageLocalPreview");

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
    <div className="space-y-3 sm:space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] v-text-muted flex items-center gap-1.5">
            <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5" style={{ color: "var(--accent-text)" }} />
            <span className="truncate">{t("saudiTimeTitle")}</span>
          </div>
          <div className="text-[13.5px] sm:text-[17px] font-bold font-mono v-text-primary tabular-nums mt-1">
            {riyadh.time12}
          </div>
          <div className="text-[9.5px] sm:text-[10.5px] v-text-muted mt-0.5">
            {riyadh.dayName} · {riyadh.dateStr}
          </div>
        </div>

        <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] v-text-muted flex items-center gap-1.5">
            <RefreshCw className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400" />
            <span className="truncate">{t("gollionCardTitle")}</span>
          </div>
          <div className="text-[13.5px] sm:text-[17px] font-bold font-mono tabular-nums mt-1" style={{ color: "var(--warn-text)" }}>
            {gollionCycle.started ? `#${gollionCycle.cycleIndex + 1} · ${t("dayWord")} ${gollionCycle.cycleDay}` : t("stopped")}
          </div>
          <div className="text-[9.5px] sm:text-[10.5px] v-text-muted mt-0.5">{t("cycle48hBadge")}</div>
        </div>

        <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] v-text-muted flex items-center gap-1.5">
            <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-500" />
            <span className="truncate">
              {t("todayTasksTitle")} ({riyadh.dayName})
            </span>
          </div>
          <div className="text-[14px] sm:text-[18px] font-bold font-mono tabular-nums mt-1" style={{ color: "var(--ok-text)" }}>
            {todaysCount}
          </div>
          <div className="text-[9.5px] sm:text-[10.5px] v-text-muted mt-0.5 tabular-nums">
            {t("totalLabel")}: {upcomingQueue.length}
          </div>
        </div>

        <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-3.5">
          <div className="text-[10px] sm:text-[11px] v-text-muted flex items-center gap-1.5">
            <Database className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-400" />
            <span className="truncate">{t("dbCardTitle")}</span>
          </div>
          <div className="text-[12px] sm:text-[13.5px] font-bold v-text-primary mt-1.5 leading-snug">
            {storageMode === "local" ? t("storageLocalLabel") : t("storageCloudLabel")}
          </div>
          <div className="text-[9.5px] sm:text-[10.5px] v-text-muted mt-0.5 truncate" title={storageLabel}>
            {storageLabel}
          </div>
        </div>
      </div>

      <section className="v-surface border v-border rounded-2xl p-2.5 sm:p-5 space-y-2.5 sm:space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
              {t("cronRunnerTitle")}
            </h2>
            <p className="text-[11px] sm:text-[12px] v-text-muted mt-0.5">
              Asia/Riyadh · AR → EN → RU
            </p>
          </div>

          {allowRunCheck ? (
            <button
              type="button"
              disabled={runningCron}
              onClick={onRunCron}
              className="min-h-[40px] px-4 rounded-xl v-accent-btn disabled:opacity-50 text-[12px] font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>{runningCron ? t("checkingCron") : t("runCronNow")}</span>
            </button>
          ) : (
            <div className="rounded-xl v-warn-box px-3 py-2 flex items-center gap-2 text-[11px] font-medium shrink-0">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{t("checkPermissionLocked")}</span>
            </div>
          )}
        </div>

        <div className="rounded-xl v-surface-2 border v-border p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold" style={{ color: "var(--accent-text)" }}>
              cron-job.org (/api/cron)
            </span>
            <button
              type="button"
              onClick={handleCopyCronUrl}
              className="min-h-[30px] px-2.5 rounded-lg v-ghost-btn text-[11px] flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCronUrl ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedCronUrl ? t("copiedBtn") : t("copyUrlBtn")}</span>
            </button>
          </div>
          <div
            dir="ltr"
            className="text-[11px] font-mono v-input rounded-lg px-2.5 py-1.5 overflow-x-auto"
          >
            {cronEndpointUrl}
          </div>

          {cronSecretEnabled && (
            <p className="text-[10.5px] font-mono" style={{ color: "var(--warn-text)" }}>
              {t("cronSecretHint")}
            </p>
          )}

          {(() => {
            const ext = cronPing?.external || null;
            const extAtMs = ext?.at ? Date.parse(ext.at) : 0;
            const ageMin = extAtMs > 0 ? Math.max(0, Math.floor((now.getTime() - extAtMs) / 60000)) : null;

            if (ext && ext.status === 401) {
              return (
                <div className="rounded-lg v-err-box px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">{t("cronUnauthorizedTitle")}</div>
                      <div className="mt-0.5">
                        {ext.error || t("cronUnauthorizedTitle")} · {formatIsoDateAr(ext.at, lang)}
                      </div>
                    </div>
                  </div>
                  {onRefreshStatus && (
                    <button
                      type="button"
                      onClick={onRefreshStatus}
                      disabled={refreshing}
                      className="min-h-[30px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                      <span>{t("refresh")}</span>
                    </button>
                  )}
                </div>
              );
            }

            if (ext && ext.ok && ageMin !== null && ageMin <= 5) {
              return (
                <div className="rounded-lg v-ok-box px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">{t("cronActiveLabel")}</div>
                      <div className="mt-0.5">
                        {formatIsoDateAr(ext.at, lang)} ({ageMin}{t("minuteShort")})
                      </div>
                    </div>
                  </div>
                  {onRefreshStatus && (
                    <button
                      type="button"
                      onClick={onRefreshStatus}
                      disabled={refreshing}
                      className="min-h-[30px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                      <span>{t("refresh")}</span>
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div className="rounded-lg v-warn-box px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">
                      {ext ? `${t("cronIdlePrefix")} (${ageMin}${t("minuteShort")})` : t("cronWaitingExternal")}
                    </div>
                  </div>
                </div>
                {onRefreshStatus && (
                  <button
                    type="button"
                    onClick={onRefreshStatus}
                    disabled={refreshing}
                    className="min-h-[30px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                    <span>{t("refresh")}</span>
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {lastCronResult && (
          <div className="rounded-xl v-surface-2 border v-border p-3 space-y-2 text-[11.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold v-text-primary">
                {formatTime12HourLoc(lastCronResult.riyadh?.hhmm || "", lang)}
              </span>
              <span className="font-mono v-text-secondary tabular-nums">
                {t("cronSentLabel")} {lastCronResult.sentCount} · {t("cronErrorsLabel")} {lastCronResult.errorCount}
              </span>
            </div>

            {lastCronResult.logs.length > 0 && (
              <div className="space-y-1.5">
                {lastCronResult.logs.map((log, i) => (
                  <div
                    key={`${log.id || log.taskName}-${i}`}
                    className={`rounded-lg px-2.5 py-1.5 ${log.ok ? "v-ok-box" : "v-err-box"}`}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
        <section className="lg:col-span-7 v-surface border v-border rounded-2xl p-2.5 sm:p-5 space-y-2.5 sm:space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
              {t("upcomingQueueTitle")} ({filteredQueue.length})
            </h3>
            <div className="relative w-full sm:w-56">
              <Search
                className={`w-3.5 h-3.5 v-text-muted absolute ${
                  isRtl ? "right-2.5" : "left-2.5"
                } top-1/2 -translate-y-1/2 pointer-events-none`}
              />
              <input
                type="search"
                value={queueQuery}
                onChange={(e) => setQueueQuery(e.target.value)}
                placeholder={t("searchQueuePlaceholder")}
                aria-label={t("searchQueuePlaceholder")}
                className={`w-full min-h-[32px] sm:min-h-[34px] v-input rounded-lg ${
                  isRtl ? "pr-8 pl-2.5" : "pl-8 pr-2.5"
                } py-1 text-[11px] sm:text-[11.5px]`}
              />
            </div>
          </div>

          <div className="space-y-1.5 sm:space-y-2 max-h-[440px] overflow-y-auto">
            {filteredQueue.length === 0 ? (
              <div className="rounded-xl v-surface-2 border v-border p-4 text-center text-[11.5px] v-text-muted">
                {t("noMatchingMessages")}
              </div>
            ) : (
              filteredQueue.map((item) => {
                const sec = config.sections[item.sectionId];
                const secIcon = getDefaultSectionIcon(sec || { id: item.sectionId });
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSection(item.sectionId)}
                    className="w-full text-start rounded-xl v-surface-2 hover:opacity-95 border v-border px-2.5 py-2 sm:px-3 sm:py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    style={{ borderInlineStartWidth: "3px", borderInlineStartColor: item.colorHex }}
                  >
                    <div className="min-w-0 flex items-start gap-2">
                      <span
                        className="w-5 h-5 rounded-md flex items-center justify-center mt-0.5 shrink-0"
                        style={{ backgroundColor: `${item.colorHex}22`, color: item.colorHex }}
                        aria-hidden="true"
                      >
                        <SectionEmblemIcon icon={secIcon} className="w-3 h-3" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[11.5px] sm:text-[12px] font-semibold truncate ${
                              item.enabled ? "v-text-primary" : "v-text-muted line-through"
                            }`}
                          >
                            {item.taskName}
                          </span>
                          {item.enabled && !item.hasChannel && (
                            <span className="text-[9.5px] font-medium" style={{ color: "var(--warn-text)" }}>
                              · {t("noDiscordChannelBadge")}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] sm:text-[10.5px] v-text-muted">
                          {item.sectionName} · {item.scheduleLabel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[10.5px] sm:text-[11px] tabular-nums shrink-0 ${
                        item.enabled ? "font-semibold" : "v-text-muted"
                      }`}
                      style={item.enabled ? { color: "var(--ok-text)" } : undefined}
                    >
                      {item.enabled ? formatCountdownAr(item.nextDate, now, lang) : t("stopped")}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="lg:col-span-5 v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-3">
          <h3 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
            {t("gollionHeartScheduleTitle")}
          </h3>
          <div className="space-y-2">
            {config.gollionMessages.map((gm) => {
              const nextDt = computeNextSendAtClient(gm, config.gollionAnchorDate, now, true);
              return (
                <button
                  key={gm.id}
                  type="button"
                  onClick={() => onSelectSection("gollion")}
                  className="w-full text-start rounded-xl v-surface-2 hover:opacity-95 border v-border px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold v-text-primary truncate">
                      {getLocalizedMessageTitleClient(gm, lang)}
                    </div>
                    <div className="text-[10.5px] v-text-muted font-mono">
                      {t("dayWord")} {gm.cycleDay} ·{" "}
                      {gm.times.map((tm) => formatTime12HourLoc(tm, lang)).join(" · ")}
                    </div>
                  </div>
                  <span
                    className="font-mono text-[11px] tabular-nums shrink-0"
                    style={{ color: "var(--warn-text)" }}
                  >
                    {gm.enabled ? formatCountdownAr(nextDt, now, lang) : t("stopped")}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onSelectSection("heart")}
              className="w-full text-start rounded-xl v-err-box px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[12px] font-semibold truncate">
                  ❤️ {getLocalizedSectionNameClient(config.sections.heart, lang, "heart")}
                </div>
                <div className="text-[10.5px] font-mono opacity-85">
                  {t("dayWord")} {config.allianceHeart.cycleDay || 1} ·{" "}
                  {formatTime12HourLoc(config.allianceHeart.drawTime || "20:50", lang)} ·{" "}
                  {config.allianceHeart.pool.length}
                </div>
              </div>
              <span className="font-mono text-[11px] tabular-nums shrink-0">
                {config.allianceHeart.enabled
                  ? formatCountdownAr(heartNextDate, now, lang)
                  : t("stopped")}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
