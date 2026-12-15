import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BellRing,
  Clock,
  Dices,
  Heart,
  Info,
  Languages,
  Lock,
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
  buildSectionDiscordFooterClient,
  computeNextSendAtClient,
  detectTextLangClient,
  formatCountdownAr,
  formatIsoDateAr,
  formatMinutesToDurationAr,
  formatTime12HourLoc,
  formatTrilingualDiscordBodyClient,
  getClientGollionCycleDay,
  getLocalizedChannelNameClient,
  getLocalizedSectionNameClient,
  getLocalizedSectionTitleClient,
  mergeHeartPoolWithWinnerLockClient,
  resolveEffectiveCardImagesClient,
  resolveHeartEmptyAlertTranslationsClient,
  resolveHeartWinTranslationsClient,
  resolveSectionTranslationsClient
} from "../utils/clientHelpers";
import {
  canDeleteSectionClient,
  canManageSectionClient,
  hasFullAccessClient,
  isPrimaryAdminClient,
  isSiteAdminClient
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
  onTestEmptyAlert?: () => Promise<void>;
  drawing: boolean;
  testingSend: boolean;
  testingEmptyAlert?: boolean;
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
  onTestEmptyAlert,
  drawing,
  testingSend,
  testingEmptyAlert = false
}) => {
  const t = createTranslator(lang);
  const isPrimaryAdmin = isPrimaryAdminClient(config.currentUser);
  const canEdit = canManageSectionClient(config.currentUser, section, "heart");
  const canAdminManageEmpty =
    isSiteAdminClient(config.currentUser) || hasFullAccessClient(config.currentUser);
  const deleteVerdict = canDeleteSectionClient(config.currentUser, section, config, lang);

  const heart = config.allianceHeart;
  const [bulkInput, setBulkInput] = useState("");
  const [deduplicate, setDeduplicate] = useState(true);
  const [poolLockError, setPoolLockError] = useState<string | null>(null);
  const [translatingTemplate, setTranslatingTemplate] = useState(false);
  const [translatingEmptyAlert, setTranslatingEmptyAlert] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const sampleName = heart.pool[0] || heart.winners[0]?.name || "HeroName";

  const renderedTranslations = useMemo<TrilingualTranslations>(
    () =>
      resolveHeartWinTranslationsClient(
        heart,
        section.title || section.name,
        sampleName
      ),
    [heart, sampleName, section.title, section.name]
  );

  const sectionTr = useMemo(() => resolveSectionTranslationsClient(section), [section]);

  const previewDescription = useMemo(
    () =>
      formatTrilingualDiscordBodyClient(
        section.title || section.name,
        renderedTranslations.ar.text,
        renderedTranslations,
        sectionTr
      ),
    [renderedTranslations, section.title, section.name, sectionTr]
  );

  const renderedEmptyAlertTranslations = useMemo<TrilingualTranslations>(
    () => resolveHeartEmptyAlertTranslationsClient(heart),
    [heart]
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
  const cycleWinners = Array.isArray(heart.cycleWinners) ? heart.cycleWinners : [];
  const lockActive = heart.pool.length > 0 && cycleWinners.length > 0;

  const handleAppendNames = () => {
    if (!canEdit || !bulkInput.trim()) return;
    setPoolLockError(null);
    const merged = mergeHeartPoolWithWinnerLockClient({
      rawText: bulkInput,
      currentPool: heart.pool,
      cycleWinners,
      mode: "append",
      deduplicate
    });

    if (merged.blockedNames.length > 0) {
      setPoolLockError(`${t("heartBlockedReaddMsg")} ${merged.blockedNames.join("، ")}`);
    }

    if (merged.addedCount > 0) {
      onUpdateHeart({
        pool: merged.nextPool,
        emptyCycleStartedAt: merged.nextPool.length > 0 ? null : heart.emptyCycleStartedAt
      });
    }

    if (merged.blockedNames.length === 0) {
      setBulkInput("");
    } else if (merged.addedCount > 0) {
      setBulkInput(merged.blockedNames.join("\n"));
    }
  };

  const handleReplacePool = () => {
    if (!canEdit) return;
    setPoolLockError(null);
    const merged = mergeHeartPoolWithWinnerLockClient({
      rawText: bulkInput,
      currentPool: heart.pool,
      cycleWinners,
      mode: "replace",
      deduplicate
    });

    if (merged.blockedNames.length > 0) {
      setPoolLockError(`${t("heartBlockedReaddMsg")} ${merged.blockedNames.join("، ")}`);
      if (merged.nextPool.join("\n") === heart.pool.join("\n")) {
        return;
      }
    }

    onUpdateHeart({
      pool: merged.nextPool,
      cycleWinners: merged.nextPool.length === 0 ? [] : cycleWinners,
      emptyCycleStartedAt:
        merged.nextPool.length > 0 ? null : heart.emptyCycleStartedAt || new Date().toISOString()
    });
    if (merged.blockedNames.length === 0) {
      setBulkInput("");
    } else {
      setBulkInput(merged.blockedNames.join("\n"));
    }
  };

  const handleRemoveName = (idx: number) => {
    if (!canEdit) return;
    setPoolLockError(null);
    const nextPool = heart.pool.filter((_, i) => i !== idx);
    onUpdateHeart({
      pool: nextPool,
      cycleWinners: nextPool.length === 0 ? [] : cycleWinners,
      emptyCycleStartedAt:
        nextPool.length === 0 ? heart.emptyCycleStartedAt || new Date().toISOString() : null
    });
  };

  const handleWinTemplateChange = (val: string) => {
    const detected = detectTextLangClient(val);
    onUpdateHeart({
      winTemplate: val,
      sourceLang: detected,
      needsTranslation: heart.winAutoTranslate !== false
    });
  };

  const handleTranslateTemplate = async () => {
    if (!canEdit) return;
    setTranslatingTemplate(true);
    try {
      const detected = detectTextLangClient(heart.winTemplate);
      const res = await onTranslate({
        title: section.title || section.name,
        text: heart.winTemplate,
        sectionId: "heart",
        sourceLang: detected
      });
      if (res?.translations) {
        onUpdateHeart({
          sourceLang: res.sourceLang,
          translations: res.translations,
          needsTranslation: false
        });
      }
    } finally {
      setTranslatingTemplate(false);
    }
  };

  const handleTranslateEmptyAlert = async () => {
    if (!canEdit) return;
    setTranslatingEmptyAlert(true);
    try {
      const rawTitle =
        heart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»";
      const rawBody =
        heart.emptyAlertTemplate || renderedEmptyAlertTranslations.ar.text;
      const detected = detectTextLangClient(`${rawTitle}\n${rawBody}`);
      const res = await onTranslate({
        title: rawTitle,
        text: rawBody,
        sectionId: "heart",
        sourceLang: detected
      });
      if (res?.translations) {
        onUpdateHeart({
          emptyAlertSourceLang: res.sourceLang,
          emptyAlertTranslations: res.translations,
          emptyAlertNeedsTranslation: false
        });
      }
    } finally {
      setTranslatingEmptyAlert(false);
    }
  };

  const selectedEmptyChannel = config.channels.find(
    (c) => c.id === heart.emptyAlertChannelId
  );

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
        previewTitle={getLocalizedSectionTitleClient(section, lang)}
        previewText={previewDescription}
        previewFooter={buildSectionDiscordFooterClient(config, "heart")}
        previewThumbnail={effectiveImgs.thumbnail}
        previewImage={effectiveImgs.image}
        onUpdateSection={(patch) => {
          if (!canEdit) return;
          onUpdateSection(section.id, patch);
          const heartPatch: Partial<AllianceHeartConfig> = {};
          if (patch.thumbnail !== undefined) heartPatch.thumbnail = patch.thumbnail;
          if (patch.image !== undefined) heartPatch.image = patch.image;
          if (patch.defaultThumbnail !== undefined)
            heartPatch.defaultThumbnail = patch.defaultThumbnail;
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
            footerText: buildSectionDiscordFooterClient(config, "heart")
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
              <p className="text-[10.5px] v-text-muted">{t("heartDrawCountNote")}</p>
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

      <section className="v-surface border v-border rounded-2xl p-3.5 sm:p-5 space-y-4">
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
            <label
              htmlFor="heart-cycle-day"
              className="block text-[11.5px] font-medium v-text-secondary mb-1"
            >
              {t("cycleDay48Label")}
            </label>
            <select
              id="heart-cycle-day"
              disabled={!canEdit}
              value={heart.cycleDay || 1}
              onChange={(e) =>
                onUpdateHeart({ cycleDay: Number(e.target.value) === 2 ? 2 : 1 })
              }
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
            <label
              htmlFor="heart-empty-interval"
              className="block text-[11.5px] font-medium v-text-secondary mb-1"
            >
              {t("heartIntervalMinutesLabel")}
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
            <label
              htmlFor="heart-empty-channel"
              className="flex items-center gap-1 text-[11.5px] font-medium v-text-secondary mb-1"
            >
              <BellRing className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{t("heartEmptyChannelLabel")}</span>
              {!canAdminManageEmpty && <Lock className="w-3 h-3 v-text-muted shrink-0" />}
            </label>
            <select
              id="heart-empty-channel"
              disabled={!canAdminManageEmpty}
              value={heart.emptyAlertChannelId || ""}
              onChange={(e) => onUpdateHeart({ emptyAlertChannelId: e.target.value })}
              className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
            >
              <option value="">{t("heartEmptyChannelNone")}</option>
              {config.channels.map((ch) => {
                const chSec = ch.sectionId ? config.sections[ch.sectionId] : null;
                const tag = chSec ? getLocalizedSectionNameClient(chSec, lang) : t("noSectionBadge");
                return (
                  <option key={ch.id} value={ch.id}>
                    {getLocalizedChannelNameClient(ch, lang)} ({tag}){ch.enabled ? "" : ` [${t("disabled")}]`}
                  </option>
                );
              })}
            </select>
            <span className="block text-[10px] v-text-muted mt-1 leading-snug">
              {selectedEmptyChannel
                ? `← ${getLocalizedChannelNameClient(selectedEmptyChannel, lang)} · ${t("heartEmptyChannelAdminOnlyNote")}`
                : t("heartEmptyChannelAdminOnlyNote")}
            </span>
          </div>
        </div>

        {/* Winner announcement template (always authoritative in live preview & Discord) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="heart-win-template"
                className="text-[11.5px] font-semibold v-text-secondary"
              >
                {t("heartWinTemplateLabel")}
              </label>
              {heart.winReviewStatus === "pending_review" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border v-review-pending-blink">
                  {t("reviewPendingBadge")}
                </span>
              )}
              {heart.winReviewStatus === "reviewed" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold v-review-done-badge">
                  {t("reviewDoneBadge")}
                </span>
              )}
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={heart.winAutoTranslate !== false}
                  onClick={() =>
                    onUpdateHeart({
                      winAutoTranslate: heart.winAutoTranslate === false,
                      needsTranslation: heart.winAutoTranslate === false
                    })
                  }
                  className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                    heart.winAutoTranslate !== false ? "v-ok-box" : "v-warn-box"
                  }`}
                >
                  {heart.winAutoTranslate !== false
                    ? t("autoTranslateToggleOn")
                    : t("autoTranslateToggleOff")}
                </button>
                <button
                  type="button"
                  disabled={translatingTemplate}
                  onClick={handleTranslateTemplate}
                  className="min-h-[28px] px-2.5 rounded-lg v-accent-soft text-[10.5px] flex items-center gap-1 cursor-pointer"
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span>{translatingTemplate ? t("translatingShort") : t("autoTranslateNow")}</span>
                </button>
              </div>
            )}
          </div>
          <textarea
            id="heart-win-template"
            rows={4}
            disabled={!canEdit}
            value={heart.winTemplate}
            onChange={(e) => handleWinTemplateChange(e.target.value)}
            className="w-full v-input rounded-xl p-2.5 text-[12px] leading-relaxed disabled:opacity-60"
          />
        </div>

        {/* Empty-pool direct alert message & title */}
        <div className="pt-3 border-t v-border space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="heart-empty-alert-title"
                className="text-[11.5px] font-semibold v-text-secondary flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{t("heartEmptyAlertTitleLabel")}</span>
              </label>
              {heart.emptyAlertReviewStatus === "pending_review" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border v-review-pending-blink">
                  {t("reviewPendingBadge")}
                </span>
              )}
              {heart.emptyAlertReviewStatus === "reviewed" && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold v-review-done-badge">
                  {t("reviewDoneBadge")}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {canEdit && (
                <>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={heart.emptyAlertAutoTranslate !== false}
                    onClick={() =>
                      onUpdateHeart({
                        emptyAlertAutoTranslate: heart.emptyAlertAutoTranslate === false,
                        emptyAlertNeedsTranslation: heart.emptyAlertAutoTranslate === false
                      })
                    }
                    className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                      heart.emptyAlertAutoTranslate !== false ? "v-ok-box" : "v-warn-box"
                    }`}
                  >
                    {heart.emptyAlertAutoTranslate !== false
                      ? t("autoTranslateToggleOn")
                      : t("autoTranslateToggleOff")}
                  </button>
                  <button
                    type="button"
                    disabled={translatingEmptyAlert}
                    onClick={handleTranslateEmptyAlert}
                    className="min-h-[28px] px-2.5 rounded-lg v-accent-soft text-[10.5px] flex items-center gap-1 cursor-pointer"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>
                      {translatingEmptyAlert ? t("translatingShort") : t("autoTranslateNow")}
                    </span>
                  </button>
                </>
              )}

              {canAdminManageEmpty && onTestEmptyAlert && (
                <button
                  type="button"
                  disabled={testingEmptyAlert || !heart.emptyAlertChannelId}
                  onClick={onTestEmptyAlert}
                  className="min-h-[28px] px-2.5 rounded-lg v-warn-box text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3 h-3" />
                  <span>{testingEmptyAlert ? "..." : t("heartTestEmptyAlertBtn")}</span>
                </button>
              )}
            </div>
          </div>

          <input
            id="heart-empty-alert-title"
            type="text"
            disabled={!canEdit}
            value={heart.emptyAlertTitle || ""}
            onChange={(e) =>
              onUpdateHeart({
                emptyAlertTitle: e.target.value,
                emptyAlertSourceLang: detectTextLangClient(
                  `${e.target.value}\n${heart.emptyAlertTemplate || ""}`
                ),
                emptyAlertNeedsTranslation: heart.emptyAlertAutoTranslate !== false
              })
            }
            placeholder="⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»"
            className="w-full min-h-[36px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
          />

          <div>
            <label
              htmlFor="heart-empty-alert-template"
              className="block text-[11px] font-medium v-text-secondary mb-1"
            >
              {t("heartEmptyAlertMsgLabel")}
            </label>
            <textarea
              id="heart-empty-alert-template"
              rows={3}
              disabled={!canEdit}
              value={heart.emptyAlertTemplate || ""}
              onChange={(e) =>
                onUpdateHeart({
                  emptyAlertTemplate: e.target.value,
                  emptyAlertSourceLang: detectTextLangClient(
                    `${heart.emptyAlertTitle || ""}\n${e.target.value}`
                  ),
                  emptyAlertNeedsTranslation: heart.emptyAlertAutoTranslate !== false
                })
              }
              className="w-full v-input rounded-xl p-2.5 text-[12px] leading-relaxed disabled:opacity-60"
            />
          </div>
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
                onChange={(e) => {
                  setBulkInput(e.target.value);
                  if (poolLockError) setPoolLockError(null);
                }}
                placeholder={"Name 1\nName 2\nName 3"}
                className="w-full v-input rounded-xl p-3 text-[12.5px] leading-relaxed"
              />

              {poolLockError && (
                <div
                  role="alert"
                  className="rounded-xl v-err-box px-3 py-2.5 flex items-start gap-2 text-[11.5px] font-semibold"
                >
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{poolLockError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11.5px] v-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deduplicate}
                    onChange={(e) => setDeduplicate(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <span>{t("deduplicateLabel")}</span>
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

          {lockActive && (
            <div className="rounded-xl v-surface-2 border v-border px-3 py-2 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-400">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{t("heartLockedNamesLabel")}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {cycleWinners.map((wName, i) => (
                  <span
                    key={`${wName}-${i}`}
                    className="inline-flex items-center gap-1 rounded-md v-warn-box px-2 py-0.5 text-[11px] font-medium"
                  >
                    <Lock className="w-2.5 h-2.5 shrink-0" />
                    <span>{wName}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 border-t v-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium v-text-secondary">
                ({heart.pool.length})
              </span>
              {heart.pool.length > 0 && canAdminManageEmpty && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateHeart({
                      pool: [],
                      cycleWinners: [],
                      emptyCycleStartedAt: new Date().toISOString()
                    })
                  }
                  className="text-[11px] text-rose-400 hover:opacity-80 cursor-pointer"
                >
                  {t("clearPoolBtn")}
                </button>
              )}
            </div>

            {heart.pool.length === 0 ? (
              <div className="rounded-xl v-warn-box p-3 flex items-center gap-2 text-[11.5px] font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t("heartPoolEmptyNotice")}</span>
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
            {heart.winners.length > 0 && canAdminManageEmpty && (
              <button
                type="button"
                onClick={() => onUpdateHeart({ winners: [], cycleWinners: [] })}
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
                        {w.manual ? t("manualDrawLabel") : `#${(w.cycleIndex ?? 0) + 1}`}
                      </span>
                    </div>
                  </div>

                  {canAdminManageEmpty && (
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
