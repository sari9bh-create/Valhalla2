import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  Languages,
  Plus,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X
} from "lucide-react";
import { DAY_NAMES_BY_LANG, DAY_SHORT_BY_LANG, createTranslator } from "../i18n";
import {
  AppConfig,
  DashboardLang,
  GollionMessage,
  SectionConfig,
  TrilingualTranslations,
  WeeklyMessage
} from "../types";
import {
  buildSectionDiscordFooterClient,
  colorNumberToHex,
  computeNextSendAtClient,
  extractDominantHexFromImage,
  formatCountdownAr,
  formatIsoDateAr,
  formatTime12HourCompact,
  formatTime12HourLoc,
  formatTrilingualDiscordBodyClient,
  getClientGollionCycleDay,
  getLocalizedMessageTitleClient,
  getLocalizedSectionNameClient,
  getLocalizedSectionTitleClient,
  getRiyadhNowParts,
  hexToColorNumber,
  resolveEffectiveCardImagesClient,
  resolveSectionTranslationsClient
} from "../utils/clientHelpers";
import {
  canDeleteSectionClient,
  canManageSectionClient,
  isPrimaryAdminClient
} from "../utils/permissions";
import { ColorPickerField } from "./ColorPickerField";
import { ImageField } from "./ImageField";
import { SectionCardEditor } from "./SectionCardEditor";
import { Time12Picker } from "./Time12Picker";

export interface UpdateConfigOptions {
  autoSaveImmediate?: boolean;
  dirtyMessageId?: string;
}

interface MessagesSectionViewProps {
  section: SectionConfig;
  config: AppConfig;
  lang: DashboardLang;
  supervisorsNames?: string[];
  onRequestDeleteSection?: () => void;
  dirtyMessageIds: Set<string>;
  saving: boolean;
  onSaveMessage: (msgId: string) => Promise<void>;
  onUpdateSection: (sectionId: string, patch: Partial<SectionConfig>) => void;
  onUpdateConfig: (updater: (prev: AppConfig) => AppConfig, options?: UpdateConfigOptions) => void;
  onCreateAndSave?: (
    updater: (prev: AppConfig) => AppConfig,
    successMessage?: string
  ) => Promise<boolean>;
  onTranslate: (payload: {
    title: string;
    text: string;
    sectionId?: string;
    sourceLang?: "ar" | "en" | "ru";
    silent?: boolean;
  }) => Promise<{ sourceLang: "ar" | "en" | "ru"; translations: TrilingualTranslations } | null>;
  onTestSend: (payload: {
    sectionId: string;
    taskId?: string;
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
  testingSendId: string | null;
}

export const MessagesSectionView: React.FC<MessagesSectionViewProps> = ({
  section,
  config,
  lang,
  supervisorsNames = [],
  onRequestDeleteSection,
  dirtyMessageIds,
  saving,
  onSaveMessage,
  onUpdateSection,
  onUpdateConfig,
  onCreateAndSave,
  onTranslate,
  onTestSend,
  testingSendId
}) => {
  const t = createTranslator(lang);
  const isPrimaryAdmin = isPrimaryAdminClient(config.currentUser);
  const canEdit = canManageSectionClient(config.currentUser, section, section.id);
  const deleteVerdict = canDeleteSectionClient(config.currentUser, section, config, lang);

  const isGollion = section.id === "gollion";
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const sectionMessages = useMemo(() => {
    const raw = isGollion
      ? config.gollionMessages.filter((m) => m.channel === "gollion")
      : config.weeklyMessages.filter((m) => m.channel === section.id);

    return [...raw]
      .map((m) => {
        const nextDt = computeNextSendAtClient(m, config.gollionAnchorDate, now, isGollion);
        return { msg: m, nextDt };
      })
      .sort((a, b) => {
        const aMs = a.nextDt ? a.nextDt.getTime() : Number.MAX_SAFE_INTEGER;
        const bMs = b.nextDt ? b.nextDt.getTime() : Number.MAX_SAFE_INTEGER;
        return aMs - bMs;
      });
  }, [config.gollionMessages, config.weeklyMessages, config.gollionAnchorDate, isGollion, section.id, now]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [dayFilter, setDayFilter] = useState<number | "all">("all");
  const [showAddForm, setShowAddForm] = useState(false);

  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const [activeLangTab, setActiveLangTab] = useState<Record<string, "ar" | "en" | "ru">>({});
  const [autoMatchedMsgColor, setAutoMatchedMsgColor] = useState<Record<string, boolean>>({});
  const debounceTimers = useRef<Record<string, number>>({});

  const [newTaskName, setNewTaskName] = useState("");
  const [newText, setNewText] = useState("");
  const [newDays, setNewDays] = useState<number[]>(() => [
    getRiyadhNowParts(new Date(Date.now() + 2 * 60000), lang).dayOfWeek
  ]);
  const [newTimes, setNewTimes] = useState<string[]>(() => [
    getRiyadhNowParts(new Date(Date.now() + 2 * 60000), lang).hhmm
  ]);
  const [newCycleDay, setNewCycleDay] = useState<1 | 2>(1);
  const [newColor, setNewColor] = useState<number>(section.color);
  const [newTranslations, setNewTranslations] = useState<TrilingualTranslations | null>(null);
  const [newAutoTranslate, setNewAutoTranslate] = useState(true);
  const [newTranslating, setNewTranslating] = useState(false);
  const [creatingMsg, setCreatingMsg] = useState(false);

  useEffect(() => {
    setShowAddForm(false);
  }, [section.id]);

  useEffect(() => {
    setNewColor(section.color);
  }, [section.color]);

  useEffect(() => {
    if (!showAddForm || !canEdit || !newAutoTranslate) return;
    setNewTranslations(null);
    if (!newTaskName.trim() && !newText.trim()) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      setNewTranslating(true);
      try {
        const res = await onTranslate({
          title: newTaskName,
          text: newText,
          sectionId: section.id,
          silent: true
        });
        if (!cancelled && res?.translations) {
          setNewTranslations(res.translations);
        }
      } finally {
        if (!cancelled) setNewTranslating(false);
      }
    }, 650);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [newTaskName, newText, showAddForm, canEdit, section.id, newAutoTranslate]);

  const filteredMessages = useMemo(() => {
    return sectionMessages.filter(({ msg: m }) => {
      if (statusFilter === "enabled" && !m.enabled) return false;
      if (statusFilter === "disabled" && m.enabled) return false;
      if (!isGollion && dayFilter !== "all") {
        const wm = m as WeeklyMessage;
        if (!wm.days.includes(dayFilter)) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = m.taskName.toLowerCase().includes(q);
        const matchText = m.text.toLowerCase().includes(q);
        const matchEn = m.translations?.en?.text?.toLowerCase().includes(q);
        const matchRu = m.translations?.ru?.text?.toLowerCase().includes(q);
        if (!matchName && !matchText && !matchEn && !matchRu) return false;
      }
      return true;
    });
  }, [sectionMessages, statusFilter, dayFilter, isGollion, searchQuery]);

  const activePreviewEntry = useMemo(() => {
    const found = sectionMessages.find(({ msg }) => msg.id === (expandedId || selectedId));
    return found || sectionMessages[0] || null;
  }, [sectionMessages, expandedId, selectedId]);

  const activePreviewMsg = activePreviewEntry?.msg || null;

  const gollionCycle = useMemo(
    () => getClientGollionCycleDay(config.gollionAnchorDate, now),
    [config.gollionAnchorDate, now]
  );

  const handleUpdateWeeklyMsg = (
    id: string,
    patch: Partial<WeeklyMessage>,
    options: UpdateConfigOptions = { dirtyMessageId: id }
  ) => {
    if (!canEdit) return;
    onUpdateConfig(
      (prev) => ({
        ...prev,
        weeklyMessages: prev.weeklyMessages.map((m) => (m.id === id ? { ...m, ...patch } : m))
      }),
      options
    );
  };

  const handleUpdateGollionMsg = (
    id: string,
    patch: Partial<GollionMessage>,
    options: UpdateConfigOptions = { dirtyMessageId: id }
  ) => {
    if (!canEdit) return;
    onUpdateConfig(
      (prev) => ({
        ...prev,
        gollionMessages: prev.gollionMessages.map((m) => (m.id === id ? { ...m, ...patch } : m))
      }),
      options
    );
  };

  const handleMessageImageWithAutoColor = async (
    msg: WeeklyMessage | GollionMessage,
    field: "thumbnail" | "image",
    nextVal: string
  ) => {
    if (!canEdit) return;
    const patch: Partial<WeeklyMessage & GollionMessage> = { [field]: nextVal };
    const effectiveImg =
      nextVal ||
      (field === "thumbnail"
        ? msg.defaultThumbnail || section.defaultThumbnail
        : msg.defaultImage || section.defaultImage) ||
      "";
    if (effectiveImg) {
      const extracted = await extractDominantHexFromImage(effectiveImg);
      if (extracted) {
        patch.color = hexToColorNumber(extracted);
        setAutoMatchedMsgColor((prev) => ({ ...prev, [msg.id]: true }));
      }
    }
    if (isGollion) handleUpdateGollionMsg(msg.id, patch, { dirtyMessageId: msg.id });
    else handleUpdateWeeklyMsg(msg.id, patch, { dirtyMessageId: msg.id });
  };

  const triggerAutoTranslateForMessage = (
    msgId: string,
    nextTitle: string,
    nextBody: string,
    autoEnabled = true
  ) => {
    if (!canEdit || !autoEnabled) return;
    if (debounceTimers.current[msgId]) window.clearTimeout(debounceTimers.current[msgId]);
    debounceTimers.current[msgId] = window.setTimeout(async () => {
      setTranslatingIds((prev) => ({ ...prev, [msgId]: true }));
      try {
        const res = await onTranslate({
          title: nextTitle,
          text: nextBody,
          sectionId: section.id,
          silent: true
        });
        if (res?.translations) {
          const patch = {
            sourceLang: res.sourceLang,
            translations: res.translations,
            needsTranslation: false
          };
          if (isGollion) handleUpdateGollionMsg(msgId, patch, { dirtyMessageId: msgId });
          else handleUpdateWeeklyMsg(msgId, patch, { dirtyMessageId: msgId });
        }
      } finally {
        setTranslatingIds((prev) => ({ ...prev, [msgId]: false }));
      }
    }, 700);
  };

  const handleManualTranslateNow = async (msgId: string, title: string, text: string) => {
    if (!canEdit) return;
    setTranslatingIds((prev) => ({ ...prev, [msgId]: true }));
    try {
      const res = await onTranslate({ title, text, sectionId: section.id });
      if (res?.translations) {
        const patch = {
          sourceLang: res.sourceLang,
          translations: res.translations,
          needsTranslation: false
        };
        if (isGollion) handleUpdateGollionMsg(msgId, patch, { dirtyMessageId: msgId });
        else handleUpdateWeeklyMsg(msgId, patch, { dirtyMessageId: msgId });
      }
    } finally {
      setTranslatingIds((prev) => ({ ...prev, [msgId]: false }));
    }
  };

  const handleDeleteMessage = (id: string) => {
    if (!canEdit) return;
    onUpdateConfig(
      (prev) =>
        isGollion
          ? { ...prev, gollionMessages: prev.gollionMessages.filter((m) => m.id !== id) }
          : { ...prev, weeklyMessages: prev.weeklyMessages.filter((m) => m.id !== id) },
      { autoSaveImmediate: true }
    );
    if (expandedId === id) setExpandedId(null);
    if (selectedId === id) setSelectedId(null);
  };

  const handleCreateMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || creatingMsg || !newTaskName.trim() || !newText.trim()) return;

    setCreatingMsg(true);
    try {
      let finalTr = newTranslations;
      let detectedLang: "ar" | "en" | "ru" = "ar";
      if (!finalTr && newAutoTranslate) {
        setNewTranslating(true);
        try {
          const res = await Promise.race([
            onTranslate({
              title: newTaskName.trim(),
              text: newText.trim(),
              sectionId: section.id,
              silent: true
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
          ]);
          if (res?.translations) {
            finalTr = res.translations;
            detectedLang = res.sourceLang;
          }
        } finally {
          setNewTranslating(false);
        }
      }

      const newId = `${isGollion ? "g" : "m"}_${Date.now()}`;
      const isIndividual =
        section.id === "events" ||
        section.id === "turbo" ||
        newTaskName.includes("الزعيم مجموعة");
      const detectedFallback: "ar" | "en" | "ru" = /[\u0600-\u06FF]/.test(
        `${newTaskName}\n${newText}`
      )
        ? "ar"
        : /[\u0400-\u04FF]/.test(`${newTaskName}\n${newText}`)
        ? "ru"
        : "en";
      const fallbackTranslations: TrilingualTranslations = {
        ar:
          detectedFallback === "ar"
            ? { title: newTaskName.trim(), text: newText.trim() }
            : { title: "", text: "" },
        en:
          detectedFallback === "en"
            ? { title: newTaskName.trim(), text: newText.trim() }
            : { title: "", text: "" },
        ru:
          detectedFallback === "ru"
            ? { title: newTaskName.trim(), text: newText.trim() }
            : { title: "", text: "" }
      };

      const updater = isGollion
        ? (prev: AppConfig): AppConfig => {
            const msg: GollionMessage = {
              id: newId,
              taskName: newTaskName.trim(),
              enabled: true,
              cycleDay: newCycleDay,
              times: newTimes.length > 0 ? [...newTimes] : ["21:00"],
              channel: "gollion",
              color: newColor,
              thumbnail: "",
              image: "",
              defaultThumbnail: "",
              defaultImage: "",
              defaultImagesConfirmed: false,
              text: newText.trim(),
              sourceLang: finalTr ? detectedLang : detectedFallback,
              autoTranslate: newAutoTranslate,
              needsTranslation: newAutoTranslate && !finalTr,
              translations: finalTr || fallbackTranslations
            };
            return { ...prev, gollionMessages: [...prev.gollionMessages, msg] };
          }
        : (prev: AppConfig): AppConfig => {
            const msg: WeeklyMessage = {
              id: newId,
              taskName: newTaskName.trim(),
              enabled: true,
              days: newDays.length > 0 ? [...newDays].sort((a, b) => a - b) : [1],
              times: newTimes.length > 0 ? [...newTimes] : ["20:00"],
              channel: section.id,
              taskType: isIndividual ? "individual" : "standard",
              color: newColor,
              thumbnail: "",
              image: "",
              defaultThumbnail: "",
              defaultImage: "",
              defaultImagesConfirmed: false,
              text: newText.trim(),
              sourceLang: finalTr ? detectedLang : detectedFallback,
              autoTranslate: newAutoTranslate,
              needsTranslation: newAutoTranslate && !finalTr,
              translations: finalTr || fallbackTranslations
            };
            return { ...prev, weeklyMessages: [...prev.weeklyMessages, msg] };
          };

      let savedOk = true;
      if (onCreateAndSave) {
        savedOk = await onCreateAndSave(updater, `${newTaskName.trim()}`);
      } else {
        onUpdateConfig(updater, { autoSaveImmediate: true });
      }

      if (savedOk) {
        setNewTaskName("");
        setNewText("");
        setNewTranslations(null);
        setShowAddForm(false);
        setSelectedId(newId);
        setExpandedId(newId);
      }
    } finally {
      setCreatingMsg(false);
    }
  };

  const allSectionOptions = Object.values(config.sections).filter((s) =>
    canManageSectionClient(config.currentUser, s, s.id)
  );
  const previewImgs = resolveEffectiveCardImagesClient(activePreviewMsg, section);
  const sectionTr = useMemo(() => resolveSectionTranslationsClient(section), [section]);
  const localizedSecName = getLocalizedSectionNameClient(section, lang);
  const localizedSecTitle = getLocalizedSectionTitleClient(section, lang);
  const sectionDiscordFooter = useMemo(
    () => buildSectionDiscordFooterClient(config, section.id),
    [config, section.id]
  );
  const previewFormattedText = activePreviewMsg
    ? formatTrilingualDiscordBodyClient(
        activePreviewMsg.taskName,
        activePreviewMsg.text,
        activePreviewMsg.translations,
        sectionTr
      )
    : localizedSecName;

  const newDraftNextDt = useMemo(() => {
    return computeNextSendAtClient(
      { days: newDays, times: newTimes, cycleDay: newCycleDay },
      config.gollionAnchorDate,
      now,
      isGollion
    );
  }, [newDays, newTimes, newCycleDay, config.gollionAnchorDate, now, isGollion]);

  const newDraftCountdown = useMemo(
    () => formatCountdownAr(newDraftNextDt, now, lang),
    [newDraftNextDt, now, lang]
  );

  const isNewDraftFar = Boolean(
    newDraftNextDt && newDraftNextDt.getTime() - now.getTime() > 23 * 3600 * 1000
  );

  const dayNames = DAY_NAMES_BY_LANG[lang];
  const dayShorts = DAY_SHORT_BY_LANG[lang];
  const isRtl = lang === "ar";

  return (
    <div className="space-y-3 sm:space-y-4">
      <SectionCardEditor
        section={section}
        lang={lang}
        isPrimaryAdmin={isPrimaryAdmin}
        canEdit={canEdit}
        hasGlobalTranslationKey={config.hasGlobalTranslationKey}
        supervisorsNames={supervisorsNames}
        deleteVerdict={deleteVerdict}
        onRequestDeleteSection={onRequestDeleteSection}
        previewTitle={localizedSecTitle}
        previewText={previewFormattedText}
        previewColor={activePreviewMsg?.color ?? section.color}
        previewFooter={sectionDiscordFooter}
        previewThumbnail={previewImgs.thumbnail}
        previewImage={previewImgs.image}
        onUpdateSection={(patch) => canEdit && onUpdateSection(section.id, patch)}
        testingSend={testingSendId === "section-top"}
        onTestSend={() =>
          onTestSend({
            sectionId: section.id,
            taskId: activePreviewMsg?.id,
            title: section.title || section.name,
            messageTitle: activePreviewMsg?.taskName || section.name,
            text: activePreviewMsg?.text || `${section.name}`,
            translations: activePreviewMsg?.translations,
            color: activePreviewMsg?.color ?? section.color,
            thumbnail: activePreviewMsg?.thumbnail || section.thumbnail || "",
            image: activePreviewMsg?.image || section.image || "",
            defaultThumbnail: activePreviewMsg?.defaultThumbnail || section.defaultThumbnail || "",
            defaultImage: activePreviewMsg?.defaultImage || section.defaultImage || "",
            footerText: sectionDiscordFooter
          })
        }
      />

      {isGollion && (
        <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[12.5px] sm:text-[14.5px] font-bold v-text-primary">
                {t("gollionCycleTitle")}
              </h3>
              <p className="text-[10.5px] sm:text-[11px] v-text-muted mt-0.5">{t("gollionCycleDesc")}</p>
            </div>
            {gollionCycle.started && (
              <div className="rounded-lg v-warn-box px-2 py-0.5 text-[10.5px] font-mono tabular-nums">
                {t("cycleWord")} #{gollionCycle.cycleIndex + 1} · {t("dayWord")} {gollionCycle.cycleDay}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
            <div>
              <label
                htmlFor="gollion-anchor-date"
                className="block text-[10.5px] sm:text-[11.5px] font-medium v-text-secondary mb-1"
              >
                {t("gollionAnchorLabel")}
              </label>
              <input
                id="gollion-anchor-date"
                type="date"
                dir="ltr"
                disabled={!canEdit}
                value={config.gollionAnchorDate}
                onChange={(e) =>
                  canEdit &&
                  onUpdateConfig(
                    (prev) => ({ ...prev, gollionAnchorDate: e.target.value }),
                    { autoSaveImmediate: true }
                  )
                }
                className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px] font-mono disabled:opacity-60"
              />
            </div>

            <div className="text-[10.5px] sm:text-[11px] v-text-muted leading-relaxed">{t("gollionAnchorNote")}</div>
          </div>
        </div>
      )}

      <div className="v-surface border v-border rounded-2xl p-2.5 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <h3 className="text-[12.5px] sm:text-[15px] font-bold v-text-primary">
              {t("messagesAndTasks")} — {localizedSecName}
            </h3>
            <span className="text-[10.5px] sm:text-[11px] font-mono v-text-muted tabular-nums">
              ({filteredMessages.length} {t("ofCount")} {sectionMessages.length})
            </span>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                if (!showAddForm) {
                  const nextMinRiyadh = getRiyadhNowParts(new Date(Date.now() + 2 * 60000), lang);
                  setNewDays([nextMinRiyadh.dayOfWeek]);
                  setNewTimes([nextMinRiyadh.hhmm]);
                }
                setShowAddForm((v) => !v);
              }}
              className="min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl v-accent-btn text-[11px] sm:text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {showAddForm ? <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
              <span>{showAddForm ? t("closeFormBtn") : t("addMessageBtn")}</span>
            </button>
          )}
        </div>

        {showAddForm && canEdit && (
          <form
            onSubmit={handleCreateMessage}
            className="rounded-xl v-surface-2 border v-border p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12.5px] font-bold" style={{ color: "var(--accent-text)" }}>
                {t("newMessageHeader")} {localizedSecName} ({t("newMessageAutoTransHint")})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={newAutoTranslate}
                  onClick={() => setNewAutoTranslate((v) => !v)}
                  className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                    newAutoTranslate ? "v-ok-box" : "v-warn-box"
                  }`}
                >
                  {newAutoTranslate ? t("autoTranslateToggleOn") : t("autoTranslateToggleOff")}
                </button>
                {newTranslating && (
                  <span className="text-[11px] v-warn-box px-2 py-0.5 rounded flex items-center gap-1">
                    <Languages className="w-3.5 h-3.5 animate-pulse" />
                    <span>{t("translatingNow")}</span>
                  </span>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="new-msg-name" className="block text-[11.5px] v-text-secondary mb-1">
                {t("taskTitleLabel")}
              </label>
              <input
                id="new-msg-name"
                type="text"
                required
                value={newTaskName}
                onChange={(e) => setNewTaskName(e.target.value)}
                placeholder={t("taskTitlePlaceholder")}
                className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
              />
            </div>

            <div className="rounded-xl v-surface border v-border p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
                <div className="flex items-center gap-2 text-[11.5px]">
                  <span className="v-text-muted">{t("msgTimeLabel")}</span>
                  <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                    {newTimes.map((x) => formatTime12HourLoc(x, lang)).join(" · ")}
                  </span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg v-ok-box px-2.5 py-1 text-[11px] font-mono tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {t("remainingLabel")} {newDraftCountdown}
                  </span>
                </div>
              </div>

              {isNewDraftFar && (
                <div className="rounded-lg v-warn-box px-2.5 py-1.5 text-[11px] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("farWarning")}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="block text-[11px] v-text-secondary mb-1.5">
                    {t("pickTimeLabel")}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Time12Picker
                      value={newTimes[0] || "20:00"}
                      lang={lang}
                      onChange={(val) =>
                        setNewTimes((prev) => (prev.length <= 1 ? [val] : [val, ...prev.slice(1)]))
                      }
                    />
                    {!isGollion && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTimes.includes("21:00")) {
                            setNewTimes([...newTimes, "21:00"]);
                          }
                        }}
                        className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] cursor-pointer"
                      >
                        {t("extraTimeBtn")}
                      </button>
                    )}
                  </div>
                  {newTimes.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {newTimes.map((tm, i) => (
                        <span
                          key={`${tm}-${i}`}
                          className="inline-flex items-center gap-1 rounded-md v-surface-2 border v-border px-2 py-0.5 text-[10.5px] font-mono"
                        >
                          {formatTime12HourCompact(tm, lang)}
                          <button
                            type="button"
                            onClick={() => setNewTimes(newTimes.filter((_, idx) => idx !== i))}
                            className="v-text-muted hover:text-rose-400 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {isGollion ? (
                  <div>
                    <label
                      htmlFor="new-gollion-day"
                      className="block text-[11px] v-text-secondary mb-1.5"
                    >
                      {t("cycleDay48Label")}
                    </label>
                    <select
                      id="new-gollion-day"
                      value={newCycleDay}
                      onChange={(e) => setNewCycleDay(Number(e.target.value) === 2 ? 2 : 1)}
                      className="w-full min-h-[38px] v-input rounded-lg px-2.5 text-[12px]"
                    >
                      <option value={1}>{t("cycleDay1")}</option>
                      <option value={2}>{t("cycleDay2")}</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <span className="block text-[11px] v-text-secondary mb-1.5">
                      {t("sendDaysLabel")}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                        const active = newDays.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              setNewDays((prev) =>
                                prev.includes(d)
                                  ? prev.length > 1
                                    ? prev.filter((x) => x !== d)
                                    : prev
                                  : [...prev, d].sort((a, b) => a - b)
                              )
                            }
                            className={`min-h-[32px] px-2 rounded-lg text-[10.5px] font-medium border cursor-pointer transition-colors ${
                              active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                            }`}
                          >
                            {dayShorts[d]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <ColorPickerField
              label={t("cardColorLabel")}
              valueHex={colorNumberToHex(newColor)}
              onChangeHex={(hex) => setNewColor(hexToColorNumber(hex))}
              compact
              lang={lang}
            />

            <div>
              <label htmlFor="new-msg-text" className="block text-[11.5px] v-text-secondary mb-1">
                {t("msgBodyLabel")}
              </label>
              <textarea
                id="new-msg-text"
                rows={4}
                required
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder={t("msgBodyPlaceholder")}
                className="w-full v-input rounded-lg p-2.5 text-[12px] leading-relaxed"
              />
            </div>

            {newTranslations && (
              <div className="rounded-xl v-surface border v-border p-3 space-y-2 text-[11px]">
                <div className="font-semibold flex items-center gap-1.5" style={{ color: "var(--ok-text)" }}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t("trilingualReady")}</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div className="rounded-lg v-surface-2 p-2 border v-border" dir="rtl">
                    <div className="text-[10px] font-semibold mb-1" style={{ color: "var(--accent-text)" }}>
                      العربية (1)
                    </div>
                    <div className="font-bold v-text-primary">{newTranslations.ar.title}</div>
                    <div className="v-text-secondary whitespace-pre-wrap mt-1">{newTranslations.ar.text}</div>
                  </div>
                  <div className="rounded-lg v-surface-2 p-2 border v-border" dir="ltr">
                    <div className="text-[10px] text-sky-400 font-semibold mb-1">English (2)</div>
                    <div className="font-bold v-text-primary">{newTranslations.en.title}</div>
                    <div className="v-text-secondary whitespace-pre-wrap mt-1">{newTranslations.en.text}</div>
                  </div>
                  <div className="rounded-lg v-surface-2 p-2 border v-border" dir="ltr">
                    <div className="text-[10px] text-amber-400 font-semibold mb-1">Русский (3)</div>
                    <div className="font-bold v-text-primary">{newTranslations.ru.title}</div>
                    <div className="v-text-secondary whitespace-pre-wrap mt-1">{newTranslations.ru.text}</div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={creatingMsg}
                onClick={() => setShowAddForm(false)}
                className="min-h-[38px] px-3 rounded-lg v-ghost-btn text-[11.5px] cursor-pointer"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={creatingMsg || !newTaskName.trim() || !newText.trim()}
                className="min-h-[38px] px-4 rounded-lg v-accent-btn disabled:opacity-60 text-[11.5px] font-semibold cursor-pointer"
              >
                {creatingMsg ? t("creatingMsgSubmit") : t("createMsgSubmit")}
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter Bar */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className={`w-3.5 h-3.5 v-text-muted absolute ${
                isRtl ? "right-2.5 sm:right-3" : "left-2.5 sm:left-3"
              } top-1/2 -translate-y-1/2 pointer-events-none`}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchMessagesPlaceholder")}
              aria-label={t("searchMessagesPlaceholder")}
              className={`w-full min-h-[33px] sm:min-h-[38px] v-input rounded-xl ${
                isRtl ? "pr-8 pl-2.5" : "pl-8 pr-2.5"
              } py-1 text-[11px] sm:text-[12.5px]`}
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <div className="flex items-center v-surface-2 border v-border rounded-xl p-0.5 sm:p-1 shrink-0">
              {(
                [
                  { id: "all", label: t("filterAll") },
                  { id: "enabled", label: t("filterEnabled") },
                  { id: "disabled", label: t("filterDisabled") }
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-[26px] sm:min-h-[30px] px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    statusFilter === item.id ? "v-accent-btn" : "v-text-muted hover:opacity-80"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {!isGollion && (
              <div className="flex items-center gap-1 v-surface-2 border v-border rounded-xl px-2 min-h-[32px] sm:min-h-[38px] shrink-0">
                <Filter className="w-3 h-3 sm:w-3.5 sm:h-3.5 v-text-muted" />
                <select
                  aria-label={t("allDays")}
                  value={String(dayFilter)}
                  onChange={(e) =>
                    setDayFilter(e.target.value === "all" ? "all" : Number(e.target.value))
                  }
                  className="bg-transparent text-[10.5px] sm:text-[11.5px] v-text-primary focus:outline-none cursor-pointer"
                >
                  <option value="all" style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}>
                    {t("allDays")}
                  </option>
                  {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                    <option
                      key={d}
                      value={d}
                      style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-primary)" }}
                    >
                      {dayNames[d]}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Messages List */}
        {filteredMessages.length === 0 ? (
          <div className="rounded-xl v-surface-2 border v-border p-5 text-center space-y-2">
            <p className="text-[12px] v-text-muted">{t("noMatchingMessages")}</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setDayFilter("all");
              }}
              className="min-h-[32px] px-3 rounded-lg v-ghost-btn text-[11px] cursor-pointer"
            >
              {t("resetFilters")}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredMessages.map(({ msg, nextDt }) => {
              const isExpanded = expandedId === msg.id;
              const isSelected = (expandedId || selectedId) === msg.id;
              const isDirty = dirtyMessageIds.has(msg.id);
              const gm = isGollion ? (msg as GollionMessage) : null;
              const wm = !isGollion ? (msg as WeeklyMessage) : null;
              const msgHex = colorNumberToHex(msg.color ?? section.color);
              const countdownText = msg.enabled ? formatCountdownAr(nextDt, now, lang) : t("msgDisabled");
              const langTab = activeLangTab[msg.id] || "ar";
              const isTranslating = Boolean(translatingIds[msg.id]);
              const isIndividualTask =
                msg.taskType === "individual" || msg.taskName.includes("الزعيم مجموعة");
              const msgImgs = resolveEffectiveCardImagesClient(msg, section);
              const formattedTimesList = (msg.times || [])
                .map((tm) => formatTime12HourLoc(tm, lang))
                .join(" · ");

              return (
                <article
                  key={msg.id}
                  className={`rounded-xl border transition-colors ${
                    isDirty
                      ? "v-warn-box"
                      : isSelected
                      ? "v-surface-2 border-[var(--accent)]"
                      : "v-surface-2 v-border"
                  }`}
                >
                  <div className="p-2.5 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div
                      className="min-w-0 flex-1 space-y-1 cursor-pointer"
                      onClick={() => setSelectedId(msg.id)}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: msgHex }}
                          aria-hidden="true"
                        />
                        <span
                          className={`text-[12px] sm:text-[13.5px] font-semibold truncate ${
                            msg.enabled ? "v-text-primary" : "v-text-muted line-through"
                          }`}
                        >
                          {getLocalizedMessageTitleClient(msg, lang)}
                        </span>

                        {msg.reviewStatus === "pending_review" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border v-review-pending-blink shrink-0">
                            <span>{t("reviewPendingBadge")}</span>
                          </span>
                        )}
                        {msg.reviewStatus === "reviewed" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold v-review-done-badge shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{t("reviewDoneBadge")}</span>
                          </span>
                        )}

                        {isIndividualTask && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium v-text-muted shrink-0">
                            <UserCheck className="w-3 h-3" />
                            <span>{t("individualTag")}</span>
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-mono tabular-nums shrink-0 ${
                            msg.enabled ? "v-ok-box" : "v-ghost-btn"
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          <span>
                            {t("remainingPrefix")} {countdownText}
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] sm:text-[11px] v-text-muted">
                        <span className="font-mono" style={{ color: "var(--accent-text)" }}>
                          {gm
                            ? `${t("dayWord")} ${gm.cycleDay} · ${gm.times
                                .map((tm) => formatTime12HourCompact(tm, lang))
                                .join(" · ")}`
                            : wm
                            ? `${wm.days.map((d) => dayShorts[d]).join(" · ")} · ${wm.times
                                .map((tm) => formatTime12HourCompact(tm, lang))
                                .join(" · ")}`
                            : ""}
                        </span>
                        {msg.lastSentAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {t("lastSentPrefix")} {formatIsoDateAr(msg.lastSentAt, lang)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {isDirty && canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => onSaveMessage(msg.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{saving ? t("saving") : t("saveEdit")}</span>
                        </button>
                      )}

                      {canEdit && (
                        <>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={msg.enabled}
                            aria-label={getLocalizedMessageTitleClient(msg, lang)}
                            onClick={() =>
                              isGollion
                                ? handleUpdateGollionMsg(
                                    msg.id,
                                    { enabled: !msg.enabled },
                                    { autoSaveImmediate: true }
                                  )
                                : handleUpdateWeeklyMsg(
                                    msg.id,
                                    { enabled: !msg.enabled },
                                    { autoSaveImmediate: true }
                                  )
                            }
                            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                              msg.enabled ? "v-ok-box" : "v-ghost-btn"
                            }`}
                          >
                            {msg.enabled ? t("msgEnabled") : t("msgDisabled")}
                          </button>

                          <button
                            type="button"
                            aria-label={`${t("testShort")} ${getLocalizedMessageTitleClient(msg, lang)}`}
                            disabled={testingSendId === msg.id}
                            onClick={() =>
                              onTestSend({
                                sectionId: section.id,
                                taskId: msg.id,
                                title: section.title || section.name,
                                messageTitle: msg.taskName,
                                text: msg.text,
                                translations: msg.translations,
                                color: msg.color ?? section.color,
                                thumbnail: msg.thumbnail || section.thumbnail || "",
                                image: msg.image || section.image || "",
                                defaultThumbnail: msg.defaultThumbnail || section.defaultThumbnail || "",
                                defaultImage: msg.defaultImage || section.defaultImage || "",
                                footerText: sectionDiscordFooter
                              })
                            }
                            className="min-h-[34px] px-2.5 rounded-lg v-ghost-btn text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Send className="w-3 h-3" />
                            <span className="hidden sm:inline">
                              {testingSendId === msg.id ? "..." : t("testShort")}
                            </span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`${t("edit")} ${getLocalizedMessageTitleClient(msg, lang)}`}
                        onClick={() => {
                          setSelectedId(msg.id);
                          setExpandedId(isExpanded ? null : msg.id);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg v-accent-soft text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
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

                  {isExpanded && (
                    <div className="px-3 pb-3.5 pt-2.5 border-t v-border space-y-3">
                      {msg.reviewStatus === "pending_review" && (
                        <div className="rounded-xl border px-3 py-2 text-[11px] font-semibold space-y-1 v-review-pending-blink">
                          <div>{t("pendingReviewNoticeOnCard")}</div>
                          {msg.pendingEdit && (
                            <div className="text-[10.5px] opacity-90 truncate">
                              {msg.pendingEdit.taskName} — {msg.pendingEdit.text}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`edit-name-${msg.id}`}
                            className="block text-[11px] v-text-secondary mb-1"
                          >
                            {t("taskTitleLabel")}
                          </label>
                          <input
                            id={`edit-name-${msg.id}`}
                            type="text"
                            disabled={!canEdit}
                            value={msg.taskName}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              const patch = {
                                taskName: nextName,
                                needsTranslation: msg.autoTranslate !== false
                              };
                              if (isGollion) handleUpdateGollionMsg(msg.id, patch);
                              else handleUpdateWeeklyMsg(msg.id, patch);
                              triggerAutoTranslateForMessage(
                                msg.id,
                                nextName,
                                msg.text,
                                msg.autoTranslate !== false
                              );
                            }}
                            className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
                          />
                        </div>

                        {!isGollion && allSectionOptions.length > 0 && (
                          <div>
                            <label
                              htmlFor={`edit-sec-${msg.id}`}
                              className="block text-[11px] v-text-secondary mb-1"
                            >
                              {t("targetSectionLabel")}
                            </label>
                            <select
                              id={`edit-sec-${msg.id}`}
                              disabled={!canEdit}
                              value={msg.channel}
                              onChange={(e) =>
                                handleUpdateWeeklyMsg(msg.id, { channel: e.target.value })
                              }
                              className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-60"
                            >
                              {allSectionOptions
                                .filter((s) => s.id !== "gollion" && s.id !== "heart")
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {getLocalizedSectionNameClient(s, lang)}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl v-surface border v-border p-3 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
                          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                            <span className="v-text-muted">{t("msgTimeLabel")}</span>
                            <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                              {formattedTimesList}
                            </span>
                            {gm ? (
                              <span className="text-[11px]" style={{ color: "var(--warn-text)" }}>
                                ({gm.cycleDay === 2 ? t("cycleDay2") : t("cycleDay1")})
                              </span>
                            ) : wm ? (
                              <span className="text-[11px] v-text-muted">
                                ({wm.days.map((d) => dayShorts[d]).join(" · ")})
                              </span>
                            ) : null}
                          </div>

                          <div
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-mono tabular-nums ${
                              msg.enabled ? "v-ok-box" : "v-ghost-btn"
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {t("remainingSendTime")} {countdownText}
                            </span>
                          </div>
                        </div>

                        {gm ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <span className="block text-[11px] v-text-secondary mb-1.5">
                                {t("changeSendTime")}
                              </span>
                              <Time12Picker
                                value={gm.times[0] || "21:00"}
                                disabled={!canEdit}
                                lang={lang}
                                onChange={(val) => handleUpdateGollionMsg(msg.id, { times: [val] })}
                              />
                            </div>

                            <div>
                              <label
                                htmlFor={`edit-gollion-day-${msg.id}`}
                                className="block text-[11px] v-text-secondary mb-1.5"
                              >
                                {t("changeCycleDay")}
                              </label>
                              <select
                                id={`edit-gollion-day-${msg.id}`}
                                disabled={!canEdit}
                                value={gm.cycleDay || 1}
                                onChange={(e) =>
                                  handleUpdateGollionMsg(msg.id, {
                                    cycleDay: Number(e.target.value) === 2 ? 2 : 1
                                  })
                                }
                                className="w-full min-h-[38px] v-input rounded-lg px-2.5 text-[12px] disabled:opacity-60"
                              >
                                <option value={1}>{t("cycleDay1")}</option>
                                <option value={2}>{t("cycleDay2")}</option>
                              </select>
                            </div>
                          </div>
                        ) : wm ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <span className="block text-[11px] v-text-secondary mb-1.5">
                                {t("changeSendTime")}
                              </span>
                              <div className="space-y-2">
                                {wm.times.map((tm, idx) => (
                                  <div key={`${msg.id}-t-${idx}`} className="flex flex-wrap items-center gap-1.5">
                                    <Time12Picker
                                      compact
                                      disabled={!canEdit}
                                      lang={lang}
                                      value={tm}
                                      onChange={(val) => {
                                        const nextTimes = wm.times.map((oldT, i) =>
                                          i === idx ? val : oldT
                                        );
                                        handleUpdateWeeklyMsg(msg.id, {
                                          times: Array.from(new Set(nextTimes)).sort()
                                        });
                                      }}
                                    />
                                    {wm.times.length > 1 && canEdit && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUpdateWeeklyMsg(msg.id, {
                                            times: wm.times.filter((_, i) => i !== idx)
                                          })
                                        }
                                        className="min-h-[32px] px-2 rounded-lg v-err-box text-[11px] cursor-pointer"
                                      >
                                        {t("delete")}
                                      </button>
                                    )}
                                  </div>
                                ))}

                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const candidate = wm.times.includes("12:00") ? "18:00" : "12:00";
                                      if (!wm.times.includes(candidate)) {
                                        handleUpdateWeeklyMsg(msg.id, {
                                          times: [...wm.times, candidate].sort()
                                        });
                                      }
                                    }}
                                    className="min-h-[28px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] cursor-pointer"
                                  >
                                    {t("extraTimeBtn")}
                                  </button>
                                )}
                              </div>
                            </div>

                            <div>
                              <span className="block text-[11px] v-text-secondary mb-1.5">
                                {t("changeSendDays")}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                                  const active = wm.days.includes(d);
                                  return (
                                    <button
                                      key={d}
                                      type="button"
                                      disabled={!canEdit}
                                      onClick={() => {
                                        const nextDays = active
                                          ? wm.days.filter((x) => x !== d)
                                          : [...wm.days, d].sort((a, b) => a - b);
                                        if (nextDays.length > 0) {
                                          handleUpdateWeeklyMsg(msg.id, { days: nextDays });
                                        }
                                      }}
                                      className={`min-h-[32px] px-2 rounded-lg text-[10.5px] font-medium border cursor-pointer disabled:opacity-60 ${
                                        active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                                      }`}
                                    >
                                      {dayShorts[d]}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        ) : null}
                      </div>

                      <ColorPickerField
                        id={`msg-color-${msg.id}`}
                        label={t("cardColorLabel")}
                        valueHex={msgHex}
                        autoMatchedHint={Boolean(autoMatchedMsgColor[msg.id])}
                        compact
                        disabled={!canEdit}
                        lang={lang}
                        onChangeHex={(hex) => {
                          setAutoMatchedMsgColor((prev) => ({ ...prev, [msg.id]: false }));
                          const c = hexToColorNumber(hex);
                          if (isGollion) handleUpdateGollionMsg(msg.id, { color: c });
                          else handleUpdateWeeklyMsg(msg.id, { color: c });
                        }}
                      />

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor={`edit-text-${msg.id}`}
                            className="text-[11px] v-text-secondary"
                          >
                            {t("msgBodyLabel")}
                          </label>
                          {canEdit && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={msg.autoTranslate !== false}
                                onClick={() => {
                                  const nextAuto = msg.autoTranslate === false;
                                  const patch = {
                                    autoTranslate: nextAuto,
                                    needsTranslation: nextAuto
                                  };
                                  if (isGollion) handleUpdateGollionMsg(msg.id, patch);
                                  else handleUpdateWeeklyMsg(msg.id, patch);
                                }}
                                className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                                  msg.autoTranslate !== false ? "v-ok-box" : "v-warn-box"
                                }`}
                              >
                                {msg.autoTranslate !== false
                                  ? t("autoTranslateToggleOn")
                                  : t("autoTranslateToggleOff")}
                              </button>
                              <button
                                type="button"
                                disabled={isTranslating}
                                onClick={() => handleManualTranslateNow(msg.id, msg.taskName, msg.text)}
                                className="min-h-[28px] px-2.5 rounded-lg v-accent-soft text-[10.5px] flex items-center gap-1 cursor-pointer"
                              >
                                <Languages className="w-3.5 h-3.5" />
                                <span>{isTranslating ? t("translatingShort") : t("autoTranslateNow")}</span>
                              </button>
                            </div>
                          )}
                        </div>
                        <textarea
                          id={`edit-text-${msg.id}`}
                          rows={4}
                          disabled={!canEdit}
                          value={msg.text}
                          onChange={(e) => {
                            const nextBody = e.target.value;
                            const patch = {
                              text: nextBody,
                              needsTranslation: msg.autoTranslate !== false
                            };
                            if (isGollion) handleUpdateGollionMsg(msg.id, patch);
                            else handleUpdateWeeklyMsg(msg.id, patch);
                            triggerAutoTranslateForMessage(
                              msg.id,
                              msg.taskName,
                              nextBody,
                              msg.autoTranslate !== false
                            );
                          }}
                          className="w-full v-input rounded-lg p-2.5 text-[12px] leading-relaxed disabled:opacity-60"
                        />
                      </div>

                      <div className="rounded-xl v-surface border v-border p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold v-text-primary">
                            {t("savedVersionsTitle")}
                          </span>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { id: "ar", label: "العربية (1)" },
                                { id: "en", label: "English (2)" },
                                { id: "ru", label: "Русский (3)" }
                              ] as const
                            ).map((tabItem) => (
                              <button
                                key={tabItem.id}
                                type="button"
                                onClick={() =>
                                  setActiveLangTab((prev) => ({ ...prev, [msg.id]: tabItem.id }))
                                }
                                className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-medium cursor-pointer ${
                                  langTab === tabItem.id ? "v-accent-btn" : "v-ghost-btn"
                                }`}
                              >
                                {tabItem.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2" dir={langTab === "ar" ? "rtl" : "ltr"}>
                          <input
                            type="text"
                            disabled={!canEdit}
                            aria-label={`Title (${langTab})`}
                            value={msg.translations?.[langTab]?.title || ""}
                            onChange={(e) => {
                              const nextTr: TrilingualTranslations = {
                                ar: msg.translations?.ar || { title: "", text: "" },
                                en: msg.translations?.en || { title: "", text: "" },
                                ru: msg.translations?.ru || { title: "", text: "" },
                                [langTab]: {
                                  title: e.target.value,
                                  text: msg.translations?.[langTab]?.text || ""
                                }
                              };
                              if (isGollion) handleUpdateGollionMsg(msg.id, { translations: nextTr });
                              else handleUpdateWeeklyMsg(msg.id, { translations: nextTr });
                            }}
                            placeholder="Title"
                            className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px] disabled:opacity-60"
                          />
                          <textarea
                            rows={3}
                            disabled={!canEdit}
                            aria-label={`Text (${langTab})`}
                            value={msg.translations?.[langTab]?.text || ""}
                            onChange={(e) => {
                              const nextTr: TrilingualTranslations = {
                                ar: msg.translations?.ar || { title: "", text: "" },
                                en: msg.translations?.en || { title: "", text: "" },
                                ru: msg.translations?.ru || { title: "", text: "" },
                                [langTab]: {
                                  title: msg.translations?.[langTab]?.title || "",
                                  text: e.target.value
                                }
                              };
                              if (isGollion) handleUpdateGollionMsg(msg.id, { translations: nextTr });
                              else handleUpdateWeeklyMsg(msg.id, { translations: nextTr });
                            }}
                            className="w-full v-input rounded-lg p-2 text-[11.5px] leading-relaxed disabled:opacity-60"
                          />
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <ImageField
                            id={`msg-thumb-${msg.id}`}
                            label={t("thumbLabel")}
                            hint={t("thumbHint")}
                            value={msg.thumbnail || ""}
                            fallbackDefaultValue={msg.defaultThumbnail || section.defaultThumbnail || ""}
                            onChange={(val) => handleMessageImageWithAutoColor(msg, "thumbnail", val)}
                            previewShape="square"
                            readOnly={!canEdit}
                            lang={lang}
                          />
                          <ImageField
                            id={`msg-img-${msg.id}`}
                            label={t("wideImgLabel")}
                            hint={t("wideImgHint")}
                            value={msg.image || ""}
                            fallbackDefaultValue={msg.defaultImage || section.defaultImage || ""}
                            onChange={(val) => handleMessageImageWithAutoColor(msg, "image", val)}
                            previewShape="wide"
                            readOnly={!canEdit}
                            lang={lang}
                          />
                        </div>

                        {isPrimaryAdmin ? (
                          <div className="rounded-xl v-surface border v-border p-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--warn-text)" }}>
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{t("adminDefaultsTitle")}</span>
                              {msg.defaultImagesConfirmed && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const patch = {
                                    defaultThumbnail: msgImgs.thumbnail,
                                    defaultImage: msgImgs.image,
                                    defaultImagesConfirmed: Boolean(msgImgs.thumbnail || msgImgs.image)
                                  };
                                  if (isGollion) {
                                    handleUpdateGollionMsg(msg.id, patch, { autoSaveImmediate: true });
                                  } else {
                                    handleUpdateWeeklyMsg(msg.id, patch, { autoSaveImmediate: true });
                                  }
                                }}
                                className="min-h-[30px] px-2.5 rounded-lg v-warn-box text-[10.5px] font-semibold cursor-pointer"
                              >
                                {t("confirmAdminDefaults")}
                              </button>
                              {(msg.defaultThumbnail || msg.defaultImage) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const patch = {
                                      defaultThumbnail: "",
                                      defaultImage: "",
                                      defaultImagesConfirmed: false
                                    };
                                    if (isGollion) {
                                      handleUpdateGollionMsg(msg.id, patch, { autoSaveImmediate: true });
                                    } else {
                                      handleUpdateWeeklyMsg(msg.id, patch, { autoSaveImmediate: true });
                                    }
                                  }}
                                  className="min-h-[30px] px-2 rounded-lg v-err-box text-[10.5px] cursor-pointer"
                                >
                                  {t("delete")}
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          (msg.defaultThumbnail || msg.defaultImage) && (
                            <div className="text-[10.5px] flex items-center gap-1.5" style={{ color: "var(--warn-text)" }}>
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>{t("adminDefaultsNote")}</span>
                            </div>
                          )
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t v-border">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="min-h-[34px] px-3 rounded-lg v-err-box text-[11px] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t("deleteMsg")}</span>
                          </button>
                        ) : (
                          <span />
                        )}

                        <div className="flex items-center gap-2">
                          {isDirty && canEdit && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => onSaveMessage(msg.id)}
                              className="min-h-[34px] px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{saving ? t("saving") : t("saveEdit")}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedId(null)}
                            className="min-h-[34px] px-3 rounded-lg v-ghost-btn text-[11px] cursor-pointer"
                          >
                            {t("collapseDetails")}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
