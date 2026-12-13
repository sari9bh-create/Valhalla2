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
import { createTranslator } from "../i18n";
import {
  AllianceHeartConfig,
  AppConfig,
  DashboardLang,
  SectionConfig,
  TrilingualTranslations
} from "../types";
import {
  computeNextSendAtClient,
  formatCountdownAr,
  formatIsoDateAr,
  formatMinutesToDurationAr,
  formatTime12HourLoc,
  formatTrilingualDiscordBodyClient,
  getClientGollionCycleDay,
  parseBulkNamesClient,
  resolveEffectiveCardImagesClient
} from "../utils/clientHelpers";
import {
  canDeleteSectionClient,
  canManageSectionClient,
  isPrimaryAdminClient
} from "../utils/permissions";
import { SectionCardEditor } from "./SectionCardEditor";
import { Time12Picker } from "./Time12Picker";

interface AllianceHeartViewProps {
  section: SectionConfig;
  config: AppConfig;
  lang: DashboardLang;
  supervisorsNames?: string[];
  onRequestDeleteSection?: () => void;
  onUpdateSection: (sectionId: string, patch: Partial<SectionConfig>) => void;
  onUpdateHeart: (patch: Partial<AllianceHeartConfig>) => void;
  onTranslate: (payload: {
    title: string;
    text: string;
    sectionId?: string;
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
  lang,
  supervisorsNames = [],
  onRequestDeleteSection,
  onUpdateSection,
  onUpdateHeart,
  onTranslate,
  onManualDraw,
  onTestSend,
  drawing,
  testingSend
}) => {
  const t = createTranslator(lang);
  const isPrimaryAdmin = isPrimaryAdminClient(config.currentUser);
  const canEdit = canManageSectionClient(config.currentUser, section, "heart");
  const deleteVerdict = canDeleteSectionClient(config.currentUser, section, config, lang);

  const heart = config.allianceHeart;
  const [bulkInput, setBulkInput] = useState("");
  const [deduplicate, setDeduplicate] = useState(true);
  const [translatingTemplate, setTranslatingTemplate] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const sampleName = heart.pool[0] || heart.winners[0]?.name || "HeroName";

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
    if (!canEdit || !bulkInput.trim()) return;
    const nextPool = parseBulkNamesClient(bulkInput, heart.pool, deduplicate);
    onUpdateHeart({
      pool: nextPool,
      emptyCycleStartedAt: nextPool.length > 0 ? null : heart.emptyCycleStartedAt
    });
    setBulkInput("");
  };

  const handleReplacePool = () => {
    if (!canEdit) return;
    const nextPool = parseBulkNamesClient(bulkInput, [], deduplicate);
    onUpdateHeart({
      pool: nextPool,
      emptyCycleStartedAt: nextPool.length > 0 ? null : heart.emptyCycleStartedAt
    });
    setBulkInput("");
  };

  const handleRemoveName = (idx: number) => {
    if (!canEdit) return;
    const nextPool = heart.pool.filter((_, i) => i !== idx);
    onUpdateHeart({ pool: nextPool });
  };

  const handleTranslateTemplate = async () => {
    if (!canEdit) return;
    setTranslatingTemplate(true);
    try {
      const res = await onTranslate({
        title: section.title || section.name,
        text: heart.winTemplate,
        sectionId: "heart"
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
      <SectionCardEditor
        section={section}
        lang={lang}
        isPrimaryAdmin={isPrimaryAdmin}
        canEdit={canEdit}
        hasGlobalTranslationKey={config.hasGlobalTranslationKey}
        supervisorsNames={supervisorsNames}
        deleteVerdict={deleteVerdict}
        onRequestDeleteSection={onRequestDeleteSection}
        previewTitle={section.title || section.name}
        previewText={previewDescription}
        previewFooter={t("appName")}
        previewThumbnail={effectiveImgs.thumbnail}
        previewImage={effectiveImgs.image}
        onUpdateSection={(patch) => {
          if (!canEdit) return;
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
            footerText: t("appName")
          })
        }
      />

      <section className="v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
            <div className="w-8 h-8 rounded-lg v-err-box flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
                {t("heartHowItWorks")}
              </h3>
              <p className="text-[11.5px] sm:text-[12.5px] v-text-secondary leading-relaxed">
                {heart.cycleDay === 2 ? t("cycleDay2") : t("cycleDay1")} ·{" "}
                <span className="font-mono font-semibold" style={{ color: "var(--ok-text)" }}>
                  {formatTime12HourLoc(heart.drawTime || "20:50", lang)}
                </span>{" "}
                ·{" "}
                <span className="font-mono" style={{ color: "var(--warn-text)" }}>
                  {formatMinutesToDurationAr(heart.emptyAlertIntervalMinutes, lang)}
                </span>
              </p>
            </div>
          </div>

          <div className="rounded-xl v-err-box px-3 py-2 text-center shrink-0">
            <div className="text-[10px]">{t("remainingLabel")}</div>
            <div className="text-[14px] font-bold font-mono tabular-nums mt-0.5">
              {heart.enabled ? formatCountdownAr(nextDrawDate, now, lang) : t("stopped")}
            </div>
            {cycleInfo.started && (
              <div className="text-[10px] v-text-muted mt-0.5">
                #{cycleInfo.cycleIndex + 1} · {t("dayWord")} {cycleInfo.cycleDay}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b v-border">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-rose-500" />
            <h3 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
              {t("heartScheduleTitle")}
            </h3>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={heart.enabled}
            disabled={!canEdit}
            onClick={() => canEdit && onUpdateHeart({ enabled: !heart.enabled })}
            className={`min-h-[36px] px-3 rounded-lg text-[11px] sm:text-[12px] font-semibold cursor-pointer disabled:opacity-50 transition-colors ${
              heart.enabled ? "v-ok-box" : "v-ghost-btn"
            }`}
          >
            {heart.enabled ? t("heartAutoEnabled") : t("heartAutoDisabled")}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="heart-cycle-day" className="block text-[11.5px] font-medium v-text-secondary mb-1">
              {t("cycleDay48Label")}
            </label>
            <select
              id="heart-cycle-day"
              disabled={!canEdit}
              value={heart.cycleDay || 1}
              onChange={(e) => onUpdateHeart({ cycleDay: Number(e.target.value) === 2 ? 2 : 1 })}
              className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
            >
              <option value={1}>{t("cycleDay1")}</option>
              <option value={2}>{t("cycleDay2")}</option>
            </select>
          </div>

          <div>
            <span className="block text-[11.5px] font-medium v-text-secondary mb-1">
              {t("pickTimeLabel")}
            </span>
            <Time12Picker
              value={heart.drawTime || "20:50"}
              disabled={!canEdit}
              lang={lang}
              onChange={(val) => onUpdateHeart({ drawTime: val })}
              ariaLabel={t("pickTimeLabel")}
            />
          </div>

          <div>
            <label htmlFor="heart-empty-interval" className="block text-[11.5px] font-medium v-text-secondary mb-1">
              Interval (min)
            </label>
            <input
              id="heart-empty-interval"
              type="number"
              min={15}
              max={2880}
              disabled={!canEdit}
              value={heart.emptyAlertIntervalMinutes}
              onChange={(e) =>
                onUpdateHeart({
                  emptyAlertIntervalMinutes: Math.max(15, Number(e.target.value) || 300)
                })
              }
              className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] font-mono disabled:opacity-60"
            />
            <span className="block text-[10.5px] v-text-muted mt-1">
              {formatMinutesToDurationAr(heart.emptyAlertIntervalMinutes, lang)}
            </span>
          </div>

          <div>
            <label htmlFor="heart-empty-channel" className="block text-[11.5px] font-medium v-text-secondary mb-1">
              {t("linkedChannelsTitle")}
            </label>
            <select
              id="heart-empty-channel"
              disabled={!canEdit}
              value={heart.emptyAlertChannelId}
              onChange={(e) => onUpdateHeart({ emptyAlertChannelId: e.target.value })}
              className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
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
            <label htmlFor="heart-win-template" className="text-[11.5px] font-medium v-text-secondary">
              {"{name}"}
            </label>
            {canEdit && (
              <button
                type="button"
                disabled={translatingTemplate}
                onClick={handleTranslateTemplate}
                className="min-h-[28px] px-2.5 rounded-lg v-accent-soft text-[10.5px] flex items-center gap-1 cursor-pointer"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{translatingTemplate ? t("translatingShort") : t("autoTranslateNow")}</span>
              </button>
            )}
          </div>
          <textarea
            id="heart-win-template"
            rows={4}
            disabled={!canEdit}
            value={heart.winTemplate}
            onChange={(e) => onUpdateHeart({ winTemplate: e.target.value })}
            className="w-full v-input rounded-xl p-2.5 text-[12px] leading-relaxed disabled:opacity-60"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-rose-500" />
              <h3 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
                {t("heartPoolTitle")}
              </h3>
            </div>
            <span className="text-[12px] font-mono font-bold text-rose-400 tabular-nums">
              {heart.pool.length}
            </span>
          </div>

          {canEdit && (
            <>
              <textarea
                id="heart-bulk-names"
                rows={6}
                value={bulkInput}
                onChange={(e) => setBulkInput(e.target.value)}
                placeholder={"Name 1\nName 2\nName 3"}
                className="w-full v-input rounded-xl p-3 text-[12.5px] leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11.5px] v-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deduplicate}
                    onChange={(e) => setDeduplicate(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <span>Deduplicate</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAppendNames}
                    disabled={!bulkInput.trim()}
                    className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white text-[11.5px] sm:text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{t("addToPoolBtn")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleReplacePool}
                    disabled={!bulkInput.trim()}
                    className="min-h-[38px] px-3 rounded-xl v-ghost-btn disabled:opacity-45 text-[11.5px] cursor-pointer"
                  >
                    {t("replacePoolBtn")}
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="pt-2 border-t v-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium v-text-secondary">
                ({heart.pool.length})
              </span>
              {heart.pool.length > 0 && canEdit && (
                <button
                  type="button"
                  onClick={() => onUpdateHeart({ pool: [] })}
                  className="text-[11px] text-rose-400 hover:opacity-80 cursor-pointer"
                >
                  {t("clearPoolBtn")}
                </button>
              )}
            </div>

            {heart.pool.length === 0 ? (
              <div className="rounded-xl v-warn-box p-3 flex items-center gap-2 text-[11.5px]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>0</span>
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded-xl v-surface-2 border v-border">
                {heart.pool.map((playerName, idx) => (
                  <span
                    key={`${playerName}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg v-surface border v-border px-2.5 py-1 text-[11.5px] v-text-primary"
                  >
                    <span>{playerName}</span>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`${t("delete")} ${playerName}`}
                        onClick={() => handleRemoveName(idx)}
                        className="v-text-muted hover:text-rose-400 cursor-pointer leading-none"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          {canEdit && (
            <div className="pt-2 border-t v-border flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={drawing || heart.pool.length === 0}
                onClick={() => onManualDraw(true)}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white text-[12px] font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{t("drawAndSendBtn")}</span>
              </button>

              <button
                type="button"
                disabled={drawing || heart.pool.length === 0}
                onClick={() => onManualDraw(false)}
                className="min-h-[42px] px-4 rounded-xl v-ghost-btn disabled:opacity-45 text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Dices className="w-4 h-4 text-rose-400" />
                <span>{t("drawOnlyBtn")}</span>
              </button>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b v-border">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              <h3 className="text-[13.5px] sm:text-[15px] font-bold v-text-primary">
                {t("heartWinnersTitle")} ({heart.winners.length})
              </h3>
            </div>
            {heart.winners.length > 0 && canEdit && (
              <button
                type="button"
                onClick={() => onUpdateHeart({ winners: [] })}
                className="text-[11px] v-text-muted hover:text-rose-400 cursor-pointer"
              >
                {t("clearHistoryBtn")}
              </button>
            )}
          </div>

          {heart.winners.length === 0 ? (
            <div className="rounded-xl v-surface-2 border v-border p-6 text-center space-y-1.5">
              <Heart className="w-6 h-6 text-rose-500/50 mx-auto" />
              <p className="text-[12px] v-text-muted">—</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {heart.winners.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl v-surface-2 border v-border p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold v-text-primary truncate">
                      ❤️ {w.name}
                    </div>
                    <div className="text-[10.5px] v-text-muted flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span>{formatIsoDateAr(w.drawnAt, lang)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {w.manual ? "Manual" : `#${(w.cycleIndex ?? 0) + 1}`}
                      </span>
                    </div>
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`${t("delete")} ${w.name}`}
                      onClick={() =>
                        onUpdateHeart({
                          winners: heart.winners.filter((item) => item.id !== w.id)
                        })
                      }
                      className="min-h-[32px] min-w-[32px] rounded-lg v-text-muted hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
