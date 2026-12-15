import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Languages,
  Lock,
  Repeat,
  Save,
  Search,
  ShieldCheck,
  XCircle
} from "lucide-react";
import { DAY_SHORT_BY_LANG, createTranslator } from "../i18n";
import {
  AppConfig,
  DashboardLang,
  GollionMessage,
  PendingMessageEdit,
  ReviewAlertItem,
  ReviewStatus,
  SectionConfig,
  TrilingualTranslations,
  WeeklyMessage
} from "../types";
import {
  detectTextLangClient,
  formatIsoDateAr,
  formatMinutesToDurationAr,
  formatTime12HourCompact,
  formatTime12HourLoc,
  getLocalizedChannelNameClient,
  getLocalizedMessageTitleClient,
  getLocalizedSectionNameClient,
  resolveHeartEmptyAlertTranslationsClient,
  resolveHeartWinTranslationsClient,
  resolveSectionTranslationsClient
} from "../utils/clientHelpers";
import {
  canManageSectionClient,
  canReviewSectionsClient,
  getDefaultSectionIcon,
  hasFullAccessClient,
  isSiteAdminClient
} from "../utils/permissions";
import { SectionEmblemIcon } from "./RankAndSectionIcons";

export interface SaveSectionNamesPayload {
  sectionId: string;
  name: string;
  title: string;
  autoTranslate: boolean;
  sourceLang: "ar" | "en" | "ru";
  translations: TrilingualTranslations;
  translateNow?: boolean;
}

export interface ReviewMessagePayload {
  itemType: "weekly" | "gollion" | "heart_win" | "heart_empty";
  itemId: string;
  decision: "approve" | "reject" | "save_reviewed" | "translate_only";
  taskName: string;
  text: string;
  autoTranslate: boolean;
  sourceLang: "ar" | "en" | "ru";
  translations: TrilingualTranslations;
  reviewNote?: string;
}

interface SectionsManagementViewProps {
  config: AppConfig;
  lang: DashboardLang;
  savingSectionId: string | null;
  reviewingId: string | null;
  onSaveSectionNames: (payload: SaveSectionNamesPayload) => Promise<boolean>;
  onReviewMessage: (payload: ReviewMessagePayload) => Promise<boolean>;
  onDismissReviewAlerts: (alertId?: string) => Promise<boolean>;
  onUpdateReviewAlertChannel: (channelId: string) => void;
}

interface ReviewItemViewModel {
  key: string;
  itemType: "weekly" | "gollion" | "heart_win" | "heart_empty";
  itemId: string;
  sectionId: string;
  liveTitle: string;
  liveText: string;
  draftTitle: string;
  draftText: string;
  autoTranslate: boolean;
  sourceLang: "ar" | "en" | "ru";
  translations: TrilingualTranslations;
  reviewStatus: ReviewStatus;
  hasPendingEdit: boolean;
  pendingEdit: PendingMessageEdit | null;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  readOnlyTimes: string[];
  readOnlyRepeatText: string;
}

interface DraftEditorState {
  taskName: string;
  text: string;
  autoTranslate: boolean;
  sourceLang: "ar" | "en" | "ru";
  translations: TrilingualTranslations;
  reviewNote: string;
}

function emptyTr(): TrilingualTranslations {
  return {
    ar: { title: "", text: "" },
    en: { title: "", text: "" },
    ru: { title: "", text: "" }
  };
}

function normalizeTrClient(
  raw?: Partial<TrilingualTranslations> | null,
  fallbackTitle = "",
  fallbackText = "",
  fallbackLang: "ar" | "en" | "ru" = "ar"
): TrilingualTranslations {
  const base = emptyTr();
  for (const code of ["ar", "en", "ru"] as const) {
    base[code] = {
      title: String(raw?.[code]?.title || (code === fallbackLang ? fallbackTitle : "")),
      text: String(raw?.[code]?.text || (code === fallbackLang ? fallbackText : ""))
    };
  }
  return base;
}

export const SectionsManagementView: React.FC<SectionsManagementViewProps> = ({
  config,
  lang,
  savingSectionId,
  reviewingId,
  onSaveSectionNames,
  onReviewMessage,
  onDismissReviewAlerts,
  onUpdateReviewAlertChannel
}) => {
  const t = useMemo(() => createTranslator(lang), [lang]);
  const isRtl = lang === "ar";
  const me = config.currentUser;
  const isSiteAdmin = isSiteAdminClient(me);
  const hasFull = hasFullAccessClient(me);
  const canReview = canReviewSectionsClient(me);
  const dayShorts = DAY_SHORT_BY_LANG[lang];

  const allSections = useMemo(
    () => Object.values(config.sections || {}),
    [config.sections]
  );

  const visibleSections = useMemo(
    () =>
      allSections.filter(
        (sec) => canReview || canManageSectionClient(me, sec, sec.id)
      ),
    [allSections, canReview, me]
  );

  const [selectedSecId, setSelectedSecId] = useState<string>(
    () => visibleSections[0]?.id || allSections[0]?.id || "arcadia"
  );
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending" | "done">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  useEffect(() => {
    if (visibleSections.length > 0 && !visibleSections.some((s) => s.id === selectedSecId)) {
      setSelectedSecId(visibleSections[0].id);
    }
  }, [visibleSections, selectedSecId]);

  const activeSection = useMemo<SectionConfig | null>(
    () => config.sections?.[selectedSecId] || visibleSections[0] || null,
    [config.sections, selectedSecId, visibleSections]
  );

  // Section trilingual names draft state
  const [secName, setSecName] = useState("");
  const [secTitle, setSecTitle] = useState("");
  const [secAutoTranslate, setSecAutoTranslate] = useState(true);
  const [secSourceLang, setSecSourceLang] = useState<"ar" | "en" | "ru">("ar");
  const [secTranslations, setSecTranslations] = useState<TrilingualTranslations>(emptyTr);

  useEffect(() => {
    if (!activeSection) return;
    const resolved = resolveSectionTranslationsClient(activeSection);
    setSecName(activeSection.name || "");
    setSecTitle(activeSection.title || activeSection.name || "");
    setSecAutoTranslate(activeSection.autoTranslate !== false);
    setSecSourceLang(
      activeSection.sourceLang ||
        detectTextLangClient(`${activeSection.title || ""} ${activeSection.name || ""}`)
    );
    setSecTranslations(
      resolved ||
        normalizeTrClient(
          activeSection.translations,
          activeSection.title || activeSection.name,
          activeSection.name
        )
    );
  }, [activeSection]);

  // Pending counts per section across all messages
  const pendingCountBySection = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of config.weeklyMessages || []) {
      if (m.reviewStatus === "pending_review") {
        map[m.channel] = (map[m.channel] || 0) + 1;
      }
    }
    for (const m of config.gollionMessages || []) {
      const ch = m.channel || "gollion";
      if (m.reviewStatus === "pending_review") {
        map[ch] = (map[ch] || 0) + 1;
      }
    }
    if (config.allianceHeart?.winReviewStatus === "pending_review") {
      map.heart = (map.heart || 0) + 1;
    }
    if (config.allianceHeart?.emptyAlertReviewStatus === "pending_review") {
      map.heart = (map.heart || 0) + 1;
    }
    return map;
  }, [config.weeklyMessages, config.gollionMessages, config.allianceHeart]);

  const unreadAlerts = useMemo<ReviewAlertItem[]>(
    () =>
      (Array.isArray(config.reviewAlerts) ? config.reviewAlerts : []).filter(
        (a) => a && a.status === "unread"
      ),
    [config.reviewAlerts]
  );

  // Build ReviewItemViewModels for the currently selected section
  const sectionReviewItems = useMemo<ReviewItemViewModel[]>(() => {
    if (!activeSection) return [];
    const items: ReviewItemViewModel[] = [];

    if (activeSection.id === "heart") {
      const heart = config.allianceHeart;
      const winPending = heart.winPendingEdit || null;
      const winSrcLang =
        winPending?.sourceLang ||
        heart.sourceLang ||
        detectTextLangClient(winPending?.text || heart.winTemplate || "");
      const winFallbackTr = resolveHeartWinTranslationsClient(
        heart,
        activeSection.title || activeSection.name
      );
      const winTr = winPending
        ? normalizeTrClient(
            winPending.translations,
            winPending.taskName || activeSection.title || activeSection.name,
            winPending.text,
            winSrcLang
          )
        : winFallbackTr;

      items.push({
        key: "heart_win:heart_win",
        itemType: "heart_win",
        itemId: "heart_win",
        sectionId: "heart",
        liveTitle: activeSection.title || activeSection.name,
        liveText: heart.winTemplate || "",
        draftTitle: winPending?.taskName || activeSection.title || activeSection.name,
        draftText: winPending?.text ?? heart.winTemplate ?? "",
        autoTranslate:
          winPending?.autoTranslate !== undefined
            ? winPending.autoTranslate !== false
            : heart.winAutoTranslate !== false,
        sourceLang: winSrcLang,
        translations: winTr,
        reviewStatus: heart.winReviewStatus || "approved",
        hasPendingEdit: Boolean(winPending),
        pendingEdit: winPending,
        reviewedByName: heart.winReviewedByName,
        reviewedAt: heart.winReviewedAt,
        reviewNote: heart.winReviewNote,
        readOnlyTimes: [heart.drawTime || "20:50"],
        readOnlyRepeatText: `${t("repeat48hLabel")} — ${
          heart.cycleDay === 2 ? t("cycleDay2") : t("cycleDay1")
        }`
      });

      const emptyPending = heart.emptyAlertPendingEdit || null;
      const emptyTitleLive =
        heart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»";
      const emptySrcLang =
        emptyPending?.sourceLang ||
        heart.emptyAlertSourceLang ||
        detectTextLangClient(emptyPending?.text || heart.emptyAlertTemplate || "");
      const emptyFallbackTr = resolveHeartEmptyAlertTranslationsClient(heart);
      const emptyTr = emptyPending
        ? normalizeTrClient(
            emptyPending.translations,
            emptyPending.taskName || emptyTitleLive,
            emptyPending.text,
            emptySrcLang
          )
        : emptyFallbackTr;

      items.push({
        key: "heart_empty:heart_empty",
        itemType: "heart_empty",
        itemId: "heart_empty",
        sectionId: "heart",
        liveTitle: emptyTitleLive,
        liveText: heart.emptyAlertTemplate || "",
        draftTitle: emptyPending?.taskName || emptyTitleLive,
        draftText: emptyPending?.text ?? heart.emptyAlertTemplate ?? "",
        autoTranslate:
          emptyPending?.autoTranslate !== undefined
            ? emptyPending.autoTranslate !== false
            : heart.emptyAlertAutoTranslate !== false,
        sourceLang: emptySrcLang,
        translations: emptyTr,
        reviewStatus: heart.emptyAlertReviewStatus || "approved",
        hasPendingEdit: Boolean(emptyPending),
        pendingEdit: emptyPending,
        reviewedByName: heart.emptyAlertReviewedByName,
        reviewedAt: heart.emptyAlertReviewedAt,
        reviewNote: heart.emptyAlertReviewNote,
        readOnlyTimes: [],
        readOnlyRepeatText: formatMinutesToDurationAr(
          heart.emptyAlertIntervalMinutes || 300,
          lang
        )
      });
      return items;
    }

    const isGollion = activeSection.id === "gollion";
    const list: Array<WeeklyMessage | GollionMessage> = isGollion
      ? (config.gollionMessages || []).filter((m) => !m.channel || m.channel === "gollion")
      : (config.weeklyMessages || []).filter((m) => m.channel === activeSection.id);

    for (const msg of list) {
      const pending = msg.pendingEdit || null;
      const srcLang =
        pending?.sourceLang ||
        msg.sourceLang ||
        detectTextLangClient(`${pending?.taskName || msg.taskName}\n${pending?.text || msg.text}`);
      const draftTitle = pending?.taskName ?? msg.taskName;
      const draftText = pending?.text ?? msg.text;
      const tr = normalizeTrClient(
        pending?.translations || msg.translations,
        draftTitle,
        draftText,
        srcLang
      );

      let repeatStr = "";
      if (isGollion || "cycleDay" in msg) {
        const gm = msg as GollionMessage;
        repeatStr = `${t("repeat48hLabel")} — ${
          gm.cycleDay === 2 ? t("cycleDay2") : t("cycleDay1")
        }`;
      } else {
        const wm = msg as WeeklyMessage;
        const daysLabel = (wm.days || []).map((d) => dayShorts[d] || "").filter(Boolean).join(" · ");
        repeatStr = `${t("repeatWeeklyLabel")}${daysLabel ? `: ${daysLabel}` : ""}`;
      }

      const itemType = isGollion || "cycleDay" in msg ? "gollion" : "weekly";
      items.push({
        key: `${itemType}:${msg.id}`,
        itemType,
        itemId: msg.id,
        sectionId: activeSection.id,
        liveTitle: msg.taskName,
        liveText: msg.text,
        draftTitle,
        draftText,
        autoTranslate:
          pending?.autoTranslate !== undefined
            ? pending.autoTranslate !== false
            : msg.autoTranslate !== false,
        sourceLang: srcLang,
        translations: tr,
        reviewStatus: msg.reviewStatus || "approved",
        hasPendingEdit: Boolean(pending),
        pendingEdit: pending,
        reviewedByName: msg.reviewedByName,
        reviewedAt: msg.reviewedAt,
        reviewNote: msg.reviewNote,
        readOnlyTimes: Array.isArray(msg.times) ? msg.times : [],
        readOnlyRepeatText: repeatStr
      });
    }

    // Put pending_review items first for quick review visibility
    items.sort((a, b) => {
      const aPend = a.reviewStatus === "pending_review" ? 0 : 1;
      const bPend = b.reviewStatus === "pending_review" ? 0 : 1;
      return aPend - bPend;
    });
    return items;
  }, [activeSection, config.allianceHeart, config.gollionMessages, config.weeklyMessages, dayShorts, lang, t]);

  // Local editable drafts per expanded item key
  const [draftsByKey, setDraftsByKey] = useState<Record<string, DraftEditorState>>({});

  useEffect(() => {
    setDraftsByKey((prev) => {
      let changed = false;
      const next: Record<string, DraftEditorState> = { ...prev };
      for (const item of sectionReviewItems) {
        const cur = prev[item.key];
        if (!cur || expandedKey !== item.key) {
          const same =
            cur &&
            cur.taskName === item.draftTitle &&
            cur.text === item.draftText &&
            cur.autoTranslate === item.autoTranslate &&
            cur.sourceLang === item.sourceLang &&
            cur.reviewNote === (item.reviewNote || "") &&
            cur.translations.ar.title === item.translations.ar.title &&
            cur.translations.ar.text === item.translations.ar.text &&
            cur.translations.en.title === item.translations.en.title &&
            cur.translations.en.text === item.translations.en.text &&
            cur.translations.ru.title === item.translations.ru.title &&
            cur.translations.ru.text === item.translations.ru.text;
          if (!same) {
            changed = true;
            next[item.key] = {
              taskName: item.draftTitle,
              text: item.draftText,
              autoTranslate: item.autoTranslate,
              sourceLang: item.sourceLang,
              translations: item.translations,
              reviewNote: item.reviewNote || ""
            };
          }
        }
      }
      return changed ? next : prev;
    });
  }, [sectionReviewItems, expandedKey]);

  const filteredItems = useMemo(() => {
    return sectionReviewItems.filter((item) => {
      const isPending = item.reviewStatus === "pending_review";
      if (reviewFilter === "pending" && !isPending) return false;
      if (reviewFilter === "done" && isPending) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const combined = [
          item.draftTitle,
          item.draftText,
          item.translations.ar.title,
          item.translations.ar.text,
          item.translations.en.title,
          item.translations.en.text,
          item.translations.ru.title,
          item.translations.ru.text
        ]
          .join("\n")
          .toLowerCase();
        if (!combined.includes(q)) return false;
      }
      return true;
    });
  }, [sectionReviewItems, reviewFilter, searchQuery]);

  const pendingInSectionCount = useMemo(
    () => sectionReviewItems.filter((i) => i.reviewStatus === "pending_review").length,
    [sectionReviewItems]
  );

  const canEditActiveSection =
    Boolean(activeSection) &&
    (canReview || isSiteAdmin || hasFull || canManageSectionClient(me, activeSection, activeSection?.id));

  const updateDraft = (key: string, patch: Partial<DraftEditorState>) => {
    setDraftsByKey((prev) => {
      const base = prev[key];
      if (!base) return prev;
      return {
        ...prev,
        [key]: { ...base, ...patch }
      };
    });
  };

  const handleJumpToAlert = (alert: ReviewAlertItem) => {
    if (alert.sectionId && config.sections?.[alert.sectionId]) {
      setSelectedSecId(alert.sectionId);
    }
    setReviewFilter("all");
    const targetKey = `${alert.itemType}:${alert.messageId}`;
    setExpandedKey(targetKey);
  };

  const handleSyncDraftFromServer = (item: ReviewItemViewModel, serverItem?: ReviewItemViewModel) => {
    const src = serverItem || item;
    setDraftsByKey((prev) => ({
      ...prev,
      [src.key]: {
        taskName: src.draftTitle,
        text: src.draftText,
        autoTranslate: src.autoTranslate,
        sourceLang: src.sourceLang,
        translations: src.translations,
        reviewNote: src.reviewNote || ""
      }
    }));
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header & Text-Only Policy Notice */}
      <section className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 pb-2.5 border-b v-border">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg v-accent-soft flex items-center justify-center shrink-0 mt-0.5">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-[14px] sm:text-[16px] font-bold v-text-primary">
                {t("sectionsAdminTitle")}
              </h1>
              <p className="text-[11px] sm:text-[12px] v-text-muted mt-0.5">
                {t("sectionsAdminDesc")}
              </p>
            </div>
          </div>

          {(isSiteAdmin || canReview) && (
            <div className="sm:w-72 shrink-0">
              <label
                htmlFor="review-alert-discord-ch"
                className="flex items-center gap-1 text-[10.5px] font-medium v-text-secondary mb-1"
              >
                <BellRing className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>{t("reviewAlertChannelLabel")}</span>
              </label>
              <select
                id="review-alert-discord-ch"
                value={config.reviewAlertChannelId || ""}
                onChange={(e) => onUpdateReviewAlertChannel(e.target.value)}
                className="w-full min-h-[34px] v-input rounded-lg px-2 text-[11px]"
              >
                <option value="">{t("heartEmptyChannelNone")}</option>
                {config.channels.map((ch) => {
                  const secObj = ch.sectionId ? config.sections?.[ch.sectionId] : undefined;
                  const secTag = ch.sectionId
                    ? getLocalizedSectionNameClient(secObj, lang, ch.sectionId)
                    : t("noSectionBadge");
                  return (
                    <option key={ch.id} value={ch.id}>
                      {getLocalizedChannelNameClient(ch, lang)} ({secTag})
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>

        <div
          data-testid="sections-admin-text-only-notice"
          className="rounded-xl v-surface-2 border v-border px-3 py-2 flex items-start gap-2 text-[11px] v-text-secondary"
        >
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--accent-text)" }} />
          <div className="space-y-1">
            <div>{t("sectionsAdminTextOnlyNotice")}</div>
            {(isSiteAdmin || canReview) && (
              <div className="text-[10.5px] v-text-muted">{t("reviewBatchPolicyNotice")}</div>
            )}
          </div>
        </div>

        {!canReview && (
          <div className="rounded-xl v-warn-box px-3 py-2 flex items-center gap-2 text-[11px] font-medium">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>{t("readOnlySectionBanner")}</span>
          </div>
        )}
      </section>

      {/* Unread Review Alerts Panel (Flashing Red for Reviewer) */}
      {canReview && unreadAlerts.length > 0 && (
        <section
          data-testid="review-alerts-panel"
          className="rounded-2xl border p-3 sm:p-4 space-y-2.5 v-review-pending-blink"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[12.5px] sm:text-[13.5px]">
              <BellRing className="w-4 h-4 shrink-0" />
              <span>
                {t("reviewAlertBannerTitle")} ({unreadAlerts.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => void onDismissReviewAlerts()}
              className="min-h-[28px] px-2.5 rounded-lg v-surface border v-border text-[10.5px] font-semibold v-text-primary cursor-pointer"
            >
              {t("dismissAlertsBtn")}
            </button>
          </div>

          <div className="space-y-1.5">
            {unreadAlerts.map((alert) => {
              const alertSecObj = alert.sectionId ? config.sections?.[alert.sectionId] : undefined;
              const alertSecName = alertSecObj
                ? getLocalizedSectionNameClient(alertSecObj, lang, alert.sectionId)
                : alert.sectionName;
              const alertMsgObj =
                alert.itemType === "gollion"
                  ? config.gollionMessages?.find((m) => m.id === alert.messageId)
                  : alert.itemType === "weekly"
                  ? config.weeklyMessages?.find((m) => m.id === alert.messageId)
                  : undefined;
              const alertTaskTitle = alertMsgObj
                ? getLocalizedMessageTitleClient(alertMsgObj, lang)
                : alert.taskName;
              return (
              <div
                key={alert.id}
                className="rounded-xl v-surface border v-border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold v-text-primary truncate">
                    {alertSecName} — {alertTaskTitle}
                  </div>
                  <div className="v-text-muted flex flex-wrap items-center gap-2 text-[10.5px]">
                    <span>
                      {t("editedByLabel")} <strong>{alert.editedByName}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatIsoDateAr(alert.editedAt, lang)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleJumpToAlert(alert)}
                  className="min-h-[30px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-bold cursor-pointer shrink-0"
                >
                  {t("reviewPendingBadge")}
                </button>
              </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section Switcher Bar (NO colors/times/images editing — only switching sections) */}
      <section className="v-surface border v-border rounded-2xl p-2.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleSections.map((sec) => {
            const active = activeSection?.id === sec.id;
            const pendingN = pendingCountBySection[sec.id] || 0;
            const secIcon = getDefaultSectionIcon(sec);
            return (
              <button
                key={sec.id}
                type="button"
                data-testid={`sec-admin-pill-${sec.id}`}
                onClick={() => {
                  setSelectedSecId(sec.id);
                  setExpandedKey(null);
                }}
                className={`min-h-[34px] px-3 rounded-xl border text-[11px] sm:text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active ? "v-accent-btn border-transparent" : "v-surface-2 v-border v-text-secondary hover:opacity-90"
                }`}
              >
                <SectionEmblemIcon icon={secIcon} className="w-3.5 h-3.5 shrink-0" />
                <span>{getLocalizedSectionNameClient(sec, lang)}</span>
                {pendingN > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none v-review-pending-blink border">
                    {pendingN}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Section Names & Trilingual Translations Editor (Strictly Text-Only) */}
        {activeSection && (
          <div
            data-testid="section-names-editor"
            className="rounded-xl v-surface-2 border v-border p-3 sm:p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
              <div className="flex items-center gap-2">
                <Languages className="w-4 h-4 shrink-0" style={{ color: "var(--accent-text)" }} />
                <span className="text-[12.5px] sm:text-[13.5px] font-bold v-text-primary">
                  {t("sectionTranslationsHeading")} — {getLocalizedSectionNameClient(activeSection, lang)}
                </span>
              </div>

              {canEditActiveSection && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={secAutoTranslate}
                  data-testid="section-auto-translate-toggle"
                  onClick={() => setSecAutoTranslate((v) => !v)}
                  className={`min-h-[30px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    secAutoTranslate ? "v-ok-box" : "v-warn-box"
                  }`}
                >
                  {secAutoTranslate ? t("autoTranslateToggleOn") : t("autoTranslateToggleOff")}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="sec-hub-name"
                  className="block text-[11px] v-text-secondary mb-1"
                >
                  {t("sectionListNameLabel")}
                </label>
                <input
                  id="sec-hub-name"
                  type="text"
                  disabled={!canEditActiveSection}
                  value={secName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSecName(val);
                    const det = detectTextLangClient(`${secTitle}\n${val}`);
                    setSecSourceLang(det);
                    if (secAutoTranslate) {
                      setSecTranslations((prev) => ({
                        ...prev,
                        [det]: { title: secTitle || val, text: val }
                      }));
                    }
                  }}
                  className="w-full min-h-[36px] v-input rounded-lg px-2.5 text-[12px] disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="sec-hub-title"
                  className="block text-[11px] v-text-secondary mb-1"
                >
                  {t("sectionDiscordTitleLabel")}
                </label>
                <input
                  id="sec-hub-title"
                  type="text"
                  disabled={!canEditActiveSection}
                  value={secTitle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSecTitle(val);
                    const det = detectTextLangClient(`${val}\n${secName}`);
                    setSecSourceLang(det);
                    if (secAutoTranslate) {
                      setSecTranslations((prev) => ({
                        ...prev,
                        [det]: { title: val, text: secName || val }
                      }));
                    }
                  }}
                  className="w-full min-h-[36px] v-input rounded-lg px-2.5 text-[12px] disabled:opacity-60"
                />
              </div>
            </div>

            {/* 3 Languages Section Names Grid (Always editable; manual overrides preserved when Auto OFF) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {(
                [
                  { code: "ar", label: "العربية (1)", dir: "rtl" as const },
                  { code: "en", label: "English (2)", dir: "ltr" as const },
                  { code: "ru", label: "Русский (3)", dir: "ltr" as const }
                ] as const
              ).map((L) => (
                <div
                  key={L.code}
                  dir={L.dir}
                  className="rounded-xl v-surface border v-border p-2.5 space-y-1.5"
                >
                  <div className="text-[10.5px] font-bold" style={{ color: "var(--accent-text)" }}>
                    {L.label}
                  </div>
                  <input
                    type="text"
                    disabled={!canEditActiveSection}
                    aria-label={`${activeSection.id} ${L.code} title`}
                    value={secTranslations[L.code]?.title || ""}
                    onChange={(e) =>
                      setSecTranslations((prev) => ({
                        ...prev,
                        [L.code]: {
                          title: e.target.value,
                          text: prev[L.code]?.text || ""
                        }
                      }))
                    }
                    placeholder={L.label}
                    className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11.5px] disabled:opacity-60"
                  />
                  <input
                    type="text"
                    disabled={!canEditActiveSection}
                    aria-label={`${activeSection.id} ${L.code} name`}
                    value={secTranslations[L.code]?.text || ""}
                    onChange={(e) =>
                      setSecTranslations((prev) => ({
                        ...prev,
                        [L.code]: {
                          title: prev[L.code]?.title || "",
                          text: e.target.value
                        }
                      }))
                    }
                    placeholder={t("sectionListNameLabel")}
                    className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px] disabled:opacity-60"
                  />
                </div>
              ))}
            </div>

            {canEditActiveSection && (
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {secAutoTranslate && (
                  <button
                    type="button"
                    disabled={savingSectionId === activeSection.id}
                    onClick={() =>
                      void onSaveSectionNames({
                        sectionId: activeSection.id,
                        name: secName.trim() || activeSection.name,
                        title: secTitle.trim() || secName.trim() || activeSection.title,
                        autoTranslate: true,
                        sourceLang: secSourceLang,
                        translations: secTranslations,
                        translateNow: true
                      })
                    }
                    className="min-h-[34px] px-3 rounded-lg v-accent-soft text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>{t("autoTranslateNow")}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={savingSectionId === activeSection.id}
                  onClick={() =>
                    void onSaveSectionNames({
                      sectionId: activeSection.id,
                      name: secName.trim() || activeSection.name,
                      title: secTitle.trim() || secName.trim() || activeSection.title,
                      autoTranslate: secAutoTranslate,
                      sourceLang: secSourceLang,
                      translations: secTranslations,
                      translateNow: false
                    })
                  }
                  className="min-h-[34px] px-3.5 rounded-lg v-accent-btn text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingSectionId === activeSection.id ? t("saving") : t("saveSectionNamesBtn")}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section Messages Collapsed Strip / Review Drawer List */}
      {activeSection && (
        <section className="v-surface border v-border rounded-2xl p-3 sm:p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
                {t("messagesAndTasks")} — {getLocalizedSectionNameClient(activeSection, lang)}
              </h2>
              <span className="text-[11px] font-mono v-text-muted tabular-nums">
                ({filteredItems.length} {t("ofCount")} {sectionReviewItems.length})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center v-surface-2 border v-border rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setReviewFilter("all")}
                  className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer ${
                    reviewFilter === "all" ? "v-accent-btn" : "v-text-muted"
                  }`}
                >
                  {t("filterReviewAll")}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("pending")}
                  className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer flex items-center gap-1 ${
                    reviewFilter === "pending"
                      ? "v-accent-btn"
                      : pendingInSectionCount > 0
                      ? "v-review-pending-blink border"
                      : "v-text-muted"
                  }`}
                >
                  <span>{t("filterReviewPending")}</span>
                  <span className="font-mono">({pendingInSectionCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("done")}
                  className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer ${
                    reviewFilter === "done" ? "v-accent-btn" : "v-text-muted"
                  }`}
                >
                  {t("filterReviewDone")}
                </button>
              </div>
            </div>
          </div>

          <div className="relative">
            <Search
              className={`w-3.5 h-3.5 v-text-muted absolute ${
                isRtl ? "right-3" : "left-3"
              } top-1/2 -translate-y-1/2 pointer-events-none`}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchMessagesPlaceholder")}
              className={`w-full min-h-[34px] v-input rounded-xl ${
                isRtl ? "pr-8 pl-3" : "pl-8 pr-3"
              } text-[11.5px]`}
            />
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-xl v-surface-2 border v-border p-5 text-center text-[12px] v-text-muted">
              {t("noMatchingMessages")}
            </div>
          ) : (
            <div data-testid="sections-review-strips" className="space-y-2">
              {filteredItems.map((item) => {
                const isExpanded = expandedKey === item.key;
                const isPending = item.reviewStatus === "pending_review";
                const isRejected = item.reviewStatus === "rejected";
                const isReviewed = item.reviewStatus === "reviewed";
                const draft = draftsByKey[item.key] || {
                  taskName: item.draftTitle,
                  text: item.draftText,
                  autoTranslate: item.autoTranslate,
                  sourceLang: item.sourceLang,
                  translations: item.translations,
                  reviewNote: item.reviewNote || ""
                };
                const isBusy = reviewingId === item.itemId;

                return (
                  <article
                    key={item.key}
                    data-testid={`review-strip-${item.itemId}`}
                    className={`rounded-xl border transition-colors ${
                      isPending
                        ? "v-review-pending-blink"
                        : isRejected
                        ? "v-err-box"
                        : isReviewed
                        ? "v-review-done-strip"
                        : "v-surface-2 v-border"
                    }`}
                  >
                    {/* Collapsed Horizontal Strip (شريط) */}
                    <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
                        <span
                          data-testid={`review-badge-${item.itemId}`}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold shrink-0 border ${
                            isPending
                              ? "v-review-pending-blink"
                              : isRejected
                              ? "v-err-box"
                              : "v-review-done-badge"
                          }`}
                        >
                          {isPending ? (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : isRejected ? (
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {isPending
                              ? t("reviewPendingBadge")
                              : isRejected
                              ? t("reviewRejectedBadge")
                              : t("reviewDoneBadge")}
                          </span>
                        </span>

                        <span className="text-[12.5px] sm:text-[13.5px] font-bold v-text-primary truncate">
                          {(lang !== "ar" && item.translations?.[lang]?.title?.trim()) || item.draftTitle}
                        </span>

                        {item.pendingEdit?.editedByName && (
                          <span className="text-[10.5px] v-text-muted shrink-0">
                            ({t("editedByLabel")} {item.pendingEdit.editedByName})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.readOnlyTimes.length > 0 && (
                          <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono v-text-muted">
                            <Clock className="w-3 h-3" />
                            <span>
                              {item.readOnlyTimes
                                .map((tm) => formatTime12HourCompact(tm, lang))
                                .join(" · ")}
                            </span>
                          </span>
                        )}

                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          data-testid={`toggle-review-${item.itemId}`}
                          onClick={() => {
                            if (isExpanded) {
                              setExpandedKey(null);
                            } else {
                              handleSyncDraftFromServer(item);
                              setExpandedKey(item.key);
                            }
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg v-surface border v-border text-[11px] font-semibold v-text-primary flex items-center gap-1 cursor-pointer"
                        >
                          <span>{isExpanded ? t("close") : t("edit")}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Review & 3-Language Text Drawer */}
                    {isExpanded && (
                      <div className="px-3 pb-3.5 pt-2.5 border-t v-border v-surface space-y-3 rounded-b-xl">
                        {/* Read-Only Schedule Summary (Publish Time + Repeat Method — NEVER editable here) */}
                        <div
                          data-testid={`readonly-schedule-${item.itemId}`}
                          className="rounded-xl v-surface-2 border v-border p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            {item.readOnlyTimes.length > 0 && (
                              <div className="flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
                                <span className="v-text-muted">{t("publishTimeReadonly")}:</span>
                                <span className="font-mono font-bold v-text-primary">
                                  {item.readOnlyTimes
                                    .map((tm) => formatTime12HourLoc(tm, lang))
                                    .join(" · ")}
                                </span>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5">
                              <Repeat className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent-text)" }} />
                              <span className="v-text-muted">{t("repeatMethodReadonly")}:</span>
                              <span className="font-semibold v-text-primary">
                                {item.readOnlyRepeatText}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {item.reviewedByName && item.reviewedAt && (
                              <span className="text-[10px] v-text-muted">
                                {item.reviewedByName} · {formatIsoDateAr(item.reviewedAt, lang)}
                              </span>
                            )}
                            {canReview && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={draft.autoTranslate}
                                onClick={() =>
                                  updateDraft(item.key, { autoTranslate: !draft.autoTranslate })
                                }
                                className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                                  draft.autoTranslate ? "v-ok-box" : "v-warn-box"
                                }`}
                              >
                                {draft.autoTranslate
                                  ? t("autoTranslateToggleOn")
                                  : t("autoTranslateToggleOff")}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Base Title & Base Body */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10.5px] v-text-secondary mb-1">
                              {t("taskTitleLabel")}
                            </label>
                            <input
                              type="text"
                              disabled={!canReview}
                              value={draft.taskName}
                              onChange={(e) => {
                                const val = e.target.value;
                                const det = detectTextLangClient(`${val}\n${draft.text}`);
                                updateDraft(item.key, {
                                  taskName: val,
                                  sourceLang: det,
                                  translations: {
                                    ...draft.translations,
                                    [det]: {
                                      title: val,
                                      text: draft.translations[det]?.text || draft.text
                                    }
                                  }
                                });
                              }}
                              className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px] disabled:opacity-60"
                            />
                          </div>

                          <div>
                            <label className="block text-[10.5px] v-text-secondary mb-1">
                              {t("msgBodyLabel")}
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canReview}
                              value={draft.text}
                              onChange={(e) => {
                                const val = e.target.value;
                                const det = detectTextLangClient(`${draft.taskName}\n${val}`);
                                updateDraft(item.key, {
                                  text: val,
                                  sourceLang: det,
                                  translations: {
                                    ...draft.translations,
                                    [det]: {
                                      title: draft.translations[det]?.title || draft.taskName,
                                      text: val
                                    }
                                  }
                                });
                              }}
                              className="w-full v-input rounded-lg p-2 text-[11.5px] leading-relaxed disabled:opacity-60"
                            />
                          </div>
                        </div>

                        {/* All 3 Languages Check & Edit Cards (AR / EN / RU side-by-side) */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                          {(
                            [
                              { code: "ar", label: "العربية (1)", dir: "rtl" as const },
                              { code: "en", label: "English (2)", dir: "ltr" as const },
                              { code: "ru", label: "Русский (3)", dir: "ltr" as const }
                            ] as const
                          ).map((L) => (
                            <div
                              key={L.code}
                              dir={L.dir}
                              className="rounded-xl v-surface-2 border v-border p-2.5 space-y-1.5"
                            >
                              <div
                                className="text-[10.5px] font-bold"
                                style={{ color: "var(--accent-text)" }}
                              >
                                {L.label}
                              </div>
                              <input
                                type="text"
                                disabled={!canReview}
                                aria-label={`${item.itemId} ${L.code} title`}
                                value={draft.translations[L.code]?.title || ""}
                                onChange={(e) =>
                                  updateDraft(item.key, {
                                    translations: {
                                      ...draft.translations,
                                      [L.code]: {
                                        title: e.target.value,
                                        text: draft.translations[L.code]?.text || ""
                                      }
                                    }
                                  })
                                }
                                className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px] disabled:opacity-60"
                              />
                              <textarea
                                rows={3}
                                disabled={!canReview}
                                aria-label={`${item.itemId} ${L.code} text`}
                                value={draft.translations[L.code]?.text || ""}
                                onChange={(e) =>
                                  updateDraft(item.key, {
                                    translations: {
                                      ...draft.translations,
                                      [L.code]: {
                                        title: draft.translations[L.code]?.title || "",
                                        text: e.target.value
                                      }
                                    }
                                  })
                                }
                                className="w-full v-input rounded-lg p-2 text-[11px] leading-relaxed disabled:opacity-60"
                              />
                            </div>
                          ))}
                        </div>

                        {/* Reviewer Actions */}
                        {canReview && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t v-border">
                            <input
                              type="text"
                              value={draft.reviewNote}
                              onChange={(e) =>
                                updateDraft(item.key, { reviewNote: e.target.value })
                              }
                              placeholder={t("reviewNotePlaceholder")}
                              className="flex-1 min-h-[34px] v-input rounded-lg px-2.5 text-[11px]"
                            />

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {draft.autoTranslate && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    const ok = await onReviewMessage({
                                      itemType: item.itemType,
                                      itemId: item.itemId,
                                      decision: "translate_only",
                                      taskName: draft.taskName,
                                      text: draft.text,
                                      autoTranslate: true,
                                      sourceLang: draft.sourceLang,
                                      translations: draft.translations
                                    });
                                    if (ok) {
                                      setDraftsByKey((prev) => {
                                        const next = { ...prev };
                                        delete next[item.key];
                                        return next;
                                      });
                                    }
                                  }}
                                  className="min-h-[34px] px-3 rounded-lg v-accent-soft text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Languages className="w-3.5 h-3.5" />
                                  <span>{t("autoTranslateNow")}</span>
                                </button>
                              )}

                              {item.hasPendingEdit && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  data-testid={`reject-review-${item.itemId}`}
                                  onClick={async () => {
                                    const ok = await onReviewMessage({
                                      itemType: item.itemType,
                                      itemId: item.itemId,
                                      decision: "reject",
                                      taskName: draft.taskName,
                                      text: draft.text,
                                      autoTranslate: draft.autoTranslate,
                                      sourceLang: draft.sourceLang,
                                      translations: draft.translations,
                                      reviewNote: draft.reviewNote
                                    });
                                    if (ok) setExpandedKey(null);
                                  }}
                                  className="min-h-[34px] px-3 rounded-lg v-err-box text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>{t("rejectReviewBtn")}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                data-testid={`approve-review-${item.itemId}`}
                                onClick={async () => {
                                  const ok = await onReviewMessage({
                                    itemType: item.itemType,
                                    itemId: item.itemId,
                                    decision: "approve",
                                    taskName: draft.taskName,
                                    text: draft.text,
                                    autoTranslate: draft.autoTranslate,
                                    sourceLang: draft.sourceLang,
                                    translations: draft.translations,
                                    reviewNote: draft.reviewNote
                                  });
                                  if (ok) setExpandedKey(null);
                                }}
                                className="min-h-[34px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isBusy ? t("saving") : t("approveReviewBtn")}</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
