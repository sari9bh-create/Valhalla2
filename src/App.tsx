import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Hash,
  Layers,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  X
} from "lucide-react";
import { AccountSettingsView } from "./components/AccountSettingsView";
import { AllianceHeartView } from "./components/AllianceHeartView";
import { ColorPickerField } from "./components/ColorPickerField";
import { DiscordChannelsView } from "./components/DiscordChannelsView";
import { LoginScreen } from "./components/LoginScreen";
import { MessagesSectionView, UpdateConfigOptions } from "./components/MessagesSectionView";
import {
  MemberRankIcon,
  SECTION_ICON_OPTIONS,
  SectionEmblemIcon
} from "./components/RankAndSectionIcons";
import { ScheduleOverviewView } from "./components/ScheduleOverviewView";
import {
  ReviewMessagePayload,
  SaveSectionNamesPayload,
  SectionsManagementView
} from "./components/SectionsManagementView";
import { ThemeLangSwitcher } from "./components/ThemeLangSwitcher";
import { DAY_SHORT_BY_LANG, createTranslator, translateUi } from "./i18n";
import {
  AllianceHeartConfig,
  AppConfig,
  BadgeDisplayConfig,
  ChannelConfig,
  CronPingStatus,
  CronResponse,
  DashboardLang,
  DashboardTheme,
  GollionMessage,
  MemberRankId,
  SectionConfig,
  SectionIconId,
  TrilingualTranslations,
  UserPermissions,
  UserRole,
  WeeklyMessage
} from "./types";
import {
  COLOR_PRESETS,
  colorNumberToHex,
  formatTime12HourCompact,
  getLocalizedChannelNameClient,
  getLocalizedSectionNameClient,
  getLocalizedSectionTitleClient,
  getSectionSupervisorNamesClient,
  hexToColorNumber,
  resolveEffectiveCardImagesClient
} from "./utils/clientHelpers";
import {
  ALLIANCE_LOGO_PATH,
  canCreateSectionClient,
  canDeleteSectionClient,
  canManageSectionClient,
  canReviewSectionsClient,
  getDefaultSectionIcon,
  getMemberPrivilegeMetaClient,
  isPrimaryAdminClient
} from "./utils/permissions";

type MainTab = "sections" | "discord" | "overview" | "account" | "sections_admin";

interface ToastState {
  type: "success" | "error";
  message: string;
}

type PendingNavigationAction =
  | { type: "tab"; tab: MainTab }
  | { type: "section"; sectionId: string }
  | { type: "refresh" }
  | { type: "logout" };

interface UnsavedMessageSummary {
  id: string;
  taskName: string;
  changes: string[];
}

function getInitialLang(): DashboardLang {
  try {
    const saved = localStorage.getItem("valhalla_lang");
    if (saved === "ar" || saved === "en" || saved === "ru") return saved;
  } catch {
    // ignore storage restrictions
  }
  return "ar";
}

function getInitialTheme(): DashboardTheme {
  try {
    const saved = localStorage.getItem("valhalla_theme");
    if (saved === "dark" || saved === "light" || saved === "feminine") return saved;
  } catch {
    // ignore storage restrictions
  }
  return "dark";
}

function describeMessageDiff(
  orig: (WeeklyMessage | GollionMessage) | undefined,
  curr: WeeklyMessage | GollionMessage,
  lang: DashboardLang
): string[] {
  if (!orig) return [translateUi(lang, "edit")];
  const changes: string[] = [];
  if (orig.taskName !== curr.taskName) {
    changes.push(`${curr.taskName}`);
  }
  if (orig.text !== curr.text) {
    changes.push(translateUi(lang, "msgBodyLabel"));
  } else if (JSON.stringify(orig.translations) !== JSON.stringify(curr.translations)) {
    changes.push(translateUi(lang, "savedVersionsTitle"));
  }
  if (JSON.stringify(orig.times) !== JSON.stringify(curr.times)) {
    changes.push(
      `${translateUi(lang, "msgTimeLabel")} ${(curr.times || [])
        .map((tm) => formatTime12HourCompact(tm, lang))
        .join(", ")}`
    );
  }
  if ("days" in orig && "days" in curr) {
    if (JSON.stringify(orig.days) !== JSON.stringify(curr.days)) {
      changes.push(
        `${translateUi(lang, "sendDaysLabel")}: ${curr.days
          .map((d) => DAY_SHORT_BY_LANG[lang]?.[d] || "")
          .join(", ")}`
      );
    }
  }
  if ("cycleDay" in orig && "cycleDay" in curr && orig.cycleDay !== curr.cycleDay) {
    changes.push(`${translateUi(lang, "cycleDay48Label")}: ${curr.cycleDay}`);
  }
  if ((orig.color ?? null) !== (curr.color ?? null)) {
    changes.push(`${translateUi(lang, "cardColorLabel")}: ${colorNumberToHex(curr.color)}`);
  }
  if (orig.thumbnail !== curr.thumbnail || orig.image !== curr.image) {
    changes.push(translateUi(lang, "thumbLabel"));
  }
  if (orig.channel !== curr.channel) {
    changes.push(translateUi(lang, "targetSectionLabel"));
  }
  if (changes.length === 0) {
    changes.push(translateUi(lang, "edit"));
  }
  return changes;
}

export default function App() {
  const [lang, setLang] = useState<DashboardLang>(getInitialLang);
  const [theme, setTheme] = useState<DashboardTheme>(getInitialTheme);
  const t = useMemo(() => createTranslator(lang), [lang]);

  useEffect(() => {
    try {
      localStorage.setItem("valhalla_lang", lang);
    } catch {
      // ignore
    }
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = translateUi(lang, "appName");
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem("valhalla_theme", theme);
    } catch {
      // ignore
    }
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const [token, setToken] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [savedConfig, setSavedConfig] = useState<AppConfig | null>(null);
  const [storageMode, setStorageMode] = useState<string>("local");
  const [dirtyMessageIds, setDirtyMessageIds] = useState<Set<string>>(() => new Set());

  const configRef = useRef<AppConfig | null>(null);
  const savedConfigRef = useRef<AppConfig | null>(null);
  const dirtyIdsRef = useRef<Set<string>>(new Set());
  const autoSaveTimerRef = useRef<number | null>(null);
  const mutationVersionRef = useRef<number>(0);
  const isSavingRef = useRef<boolean>(false);
  const activeSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const queuedSaveRef = useRef<{
    silentSuccess?: boolean;
    successMessage?: string;
    preserveDirtyMessages?: boolean;
  } | null>(null);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    savedConfigRef.current = savedConfig;
  }, [savedConfig]);

  useEffect(() => {
    dirtyIdsRef.current = dirtyMessageIds;
  }, [dirtyMessageIds]);

  const [checkingSession, setCheckingSession] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [drawingHeart, setDrawingHeart] = useState(false);
  const [testingEmptyAlert, setTestingEmptyAlert] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [lastCronResult, setLastCronResult] = useState<CronResponse | null>(null);
  const [cronPing, setCronPing] = useState<CronPingStatus | null>(null);
  const [cronSecretEnabled, setCronSecretEnabled] = useState<boolean>(false);
  const [testingSendId, setTestingSendId] = useState<string | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);

  const [mainTab, setMainTab] = useState<MainTab>("sections");
  const [activeSectionId, setActiveSectionId] = useState<string>("arcadia");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingNav, setPendingNav] = useState<PendingNavigationAction | null>(null);
  const [savingSectionReviewId, setSavingSectionReviewId] = useState<string | null>(null);
  const [reviewingMsgId, setReviewingMsgId] = useState<string | null>(null);
  const [polledReviewSummary, setPolledReviewSummary] = useState<{
    pendingReviewCount: number;
    unreadAlertsCount: number;
  } | null>(null);
  const lastUnreadNotifiedRef = useRef<number>(0);

  // Add New Section Modal
  const [showNewSectionModal, setShowNewSectionModal] = useState(false);
  const [newSecName, setNewSecName] = useState("");
  const [newSecTitle, setNewSecTitle] = useState("");
  const [newSecColor, setNewSecColor] = useState(COLOR_PRESETS[0]);
  const [newSecIcon, setNewSecIcon] = useState<SectionIconId>("sparkles");
  const [creatingSection, setCreatingSection] = useState(false);

  // Delete Section Confirmation Modal
  const [deleteSectionTarget, setDeleteSectionTarget] = useState<SectionConfig | null>(null);
  const [deletingSection, setDeletingSection] = useState(false);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, type === "error" ? 7500 : 4500);
  };

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyIdsRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/config?sessionCheck=1", {
          method: "GET",
          credentials: "include"
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.ok && data?.authenticated !== false && data?.config && data?.token) {
          setToken(data.token);
          setConfig(data.config);
          setSavedConfig(data.config);
          setStorageMode(data.storageMode || "local");
          setCronPing(data.cronPing || null);
          setCronSecretEnabled(Boolean(data.cronSecretEnabled));
          setDirtyMessageIds(new Set());
        }
      } catch {
        // Not logged in yet
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const authHeaders = () => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  const handleLogin = async (identifier: string, password: string, rememberMe: boolean) => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", identifier, password, rememberMe })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLoginError(data.error || "فشل تسجيل الدخول.");
        return;
      }
      setToken(data.token);
      setConfig(data.config);
      setSavedConfig(data.config);
      setStorageMode(data.storageMode || "local");
      setCronPing(data.cronPing || null);
      setCronSecretEnabled(Boolean(data.cronSecretEnabled));
      setDirtyMessageIds(new Set());
      setMainTab("sections");
    } catch {
      setLoginError("تعذر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setLoginLoading(false);
    }
  };

  const executeLogout = async () => {
    try {
      await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "logout" })
      });
    } catch {
      // Ignore network errors on logout
    }
    setToken(null);
    setConfig(null);
    setSavedConfig(null);
    setDirtyMessageIds(new Set());
    setLoginError(null);
    setLastCronResult(null);
    setCronPing(null);
    setCronSecretEnabled(false);
    setPolledReviewSummary(null);
    lastUnreadNotifiedRef.current = 0;
  };

  const persistConfig = async (
    targetConfig: AppConfig,
    {
      silentSuccess = false,
      successMessage = "تم حفظ التغييرات في قاعدة البيانات بنجاح.",
      preserveDirtyMessages = false
    }: {
      silentSuccess?: boolean;
      successMessage?: string;
      preserveDirtyMessages?: boolean;
    } = {}
  ): Promise<boolean> => {
    if (!token) return false;

    if (isSavingRef.current) {
      queuedSaveRef.current = {
        silentSuccess: queuedSaveRef.current
          ? queuedSaveRef.current.silentSuccess && silentSuccess
          : silentSuccess,
        successMessage,
        preserveDirtyMessages:
          queuedSaveRef.current !== null
            ? queuedSaveRef.current.preserveDirtyMessages && preserveDirtyMessages
            : preserveDirtyMessages
      };
      return true;
    }

    isSavingRef.current = true;
    setSaving(true);
    const capturedVersion = mutationVersionRef.current;

    const runSave = async (): Promise<boolean> => {
      try {
        let payloadToSave = targetConfig;
        const currentDirtyIds = dirtyIdsRef.current;
        const baseSaved = savedConfigRef.current;

        if (preserveDirtyMessages && currentDirtyIds.size > 0 && baseSaved) {
          const savedWeeklyById = new Map(baseSaved.weeklyMessages.map((m) => [m.id, m]));
          const savedGollionById = new Map(baseSaved.gollionMessages.map((m) => [m.id, m]));
          payloadToSave = {
            ...targetConfig,
            weeklyMessages: targetConfig.weeklyMessages.map((m) =>
              currentDirtyIds.has(m.id) ? savedWeeklyById.get(m.id) || m : m
            ),
            gollionMessages: targetConfig.gollionMessages.map((m) =>
              currentDirtyIds.has(m.id) ? savedGollionById.get(m.id) || m : m
            )
          };
        }

        const res = await fetch("/api/config", {
          method: "POST",
          credentials: "include",
          headers: authHeaders(),
          body: JSON.stringify({ action: "save_config", config: payloadToSave })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showToast("error", data.error || t("toastSaveError"));
          return false;
        }

        setSavedConfig(data.config);
        setStorageMode(data.storageMode || storageMode);
        setPolledReviewSummary(null);

        const hasNewerLocalEdits = mutationVersionRef.current !== capturedVersion;

        if (!hasNewerLocalEdits) {
          if (preserveDirtyMessages && currentDirtyIds.size > 0) {
            const curLocal = configRef.current;
            if (curLocal) {
              const localWeeklyById = new Map(curLocal.weeklyMessages.map((m) => [m.id, m]));
              const localGollionById = new Map(curLocal.gollionMessages.map((m) => [m.id, m]));
              const nextMerged = {
                ...data.config,
                weeklyMessages: (data.config.weeklyMessages as WeeklyMessage[]).map((m) =>
                  currentDirtyIds.has(m.id) ? localWeeklyById.get(m.id) || m : m
                ),
                gollionMessages: (data.config.gollionMessages as GollionMessage[]).map((m) =>
                  currentDirtyIds.has(m.id) ? localGollionById.get(m.id) || m : m
                )
              };
              configRef.current = nextMerged;
              setConfig(nextMerged);
            }
          } else {
            configRef.current = data.config;
            setConfig(data.config);
            setDirtyMessageIds(new Set());
          }
        }

        if (Number(data.reviewSubmittedCount || 0) > 0) {
          showToast("success", t("reviewSubmittedToast"));
        } else if (!silentSuccess) {
          showToast("success", successMessage);
        }
        return true;
      } catch {
        showToast("error", t("toastDbConnError"));
        return false;
      } finally {
        isSavingRef.current = false;
        activeSavePromiseRef.current = null;
        setSaving(false);

        const nextQueued = queuedSaveRef.current;
        queuedSaveRef.current = null;
        if (nextQueued && configRef.current) {
          void persistConfig(configRef.current, nextQueued);
        }
      }
    };

    const p = runSave();
    activeSavePromiseRef.current = p;
    return p;
  };

  const flushPendingSave = async () => {
    while (
      autoSaveTimerRef.current ||
      activeSavePromiseRef.current ||
      queuedSaveRef.current
    ) {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
        if (configRef.current && !isSavingRef.current) {
          await persistConfig(configRef.current, {
            silentSuccess: true,
            preserveDirtyMessages: true
          });
        } else if (configRef.current && isSavingRef.current) {
          queuedSaveRef.current = {
            silentSuccess: true,
            preserveDirtyMessages: true
          };
        }
      }
      if (activeSavePromiseRef.current) {
        await activeSavePromiseRef.current;
      }
      await Promise.resolve();
    }
  };

  const scheduleAutoSave = (immediate = false) => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const delay = immediate ? 120 : 650;
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (configRef.current) {
        void persistConfig(configRef.current, {
          silentSuccess: true,
          preserveDirtyMessages: true
        });
      }
    }, delay);
  };

  const updateConfigLocal = (
    updater: (prev: AppConfig) => AppConfig,
    options: UpdateConfigOptions = {}
  ) => {
    mutationVersionRef.current += 1;
    setConfig((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      configRef.current = next;
      return next;
    });

    if (options.dirtyMessageId) {
      const msgId = options.dirtyMessageId;
      setDirtyMessageIds((prev) => {
        const nextSet = new Set(prev);
        nextSet.add(msgId);
        dirtyIdsRef.current = nextSet;
        return nextSet;
      });
    } else if (options.autoSaveImmediate) {
      scheduleAutoSave(true);
    } else {
      scheduleAutoSave(false);
    }
  };

  const updateConfigAndSave = async (
    updater: (prev: AppConfig) => AppConfig,
    successMessage = "تم حفظ التغييرات في قاعدة البيانات بنجاح."
  ): Promise<boolean> => {
    const base = configRef.current;
    if (!base) return false;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    while (activeSavePromiseRef.current) {
      await activeSavePromiseRef.current;
    }
    const latestBase = configRef.current || base;
    const next = updater(latestBase);
    mutationVersionRef.current += 1;
    configRef.current = next;
    setConfig(next);
    return persistConfig(next, {
      silentSuccess: false,
      successMessage,
      preserveDirtyMessages: true
    });
  };

  const handleSaveMessage = async (msgId: string) => {
    const cur = configRef.current;
    if (!cur) return;
    const ok = await persistConfig(cur, {
      silentSuccess: false,
      successMessage: "تم حفظ تعديلات الرسالة بنجاح.",
      preserveDirtyMessages: false
    });
    if (ok) {
      setDirtyMessageIds((prev) => {
        const nextSet = new Set(prev);
        nextSet.delete(msgId);
        return nextSet;
      });
    }
  };

  const handleSaveAllDirtyMessages = async () => {
    if (!configRef.current) return false;
    return persistConfig(configRef.current, {
      silentSuccess: false,
      successMessage: "تم حفظ جميع التعديلات في قاعدة البيانات بنجاح.",
      preserveDirtyMessages: false
    });
  };

  const executeRefreshFromServer = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/config", {
        method: "GET",
        credentials: "include",
        headers: authHeaders()
      });
      const data = await res.json();
      if (res.ok && data?.ok && data?.config) {
        setConfig(data.config);
        setSavedConfig(data.config);
        setCronPing(data.cronPing || null);
        setCronSecretEnabled(Boolean(data.cronSecretEnabled));
        setDirtyMessageIds(new Set());
        showToast("success", t("toastRefreshOk"));
      }
    } catch {
      showToast("error", t("toastRefreshErr"));
    } finally {
      setRefreshing(false);
    }
  };

  const runNavAction = async (action: PendingNavigationAction) => {
    if (action.type === "tab") {
      setMainTab(action.tab);
    } else if (action.type === "section") {
      setActiveSectionId(action.sectionId);
    } else if (action.type === "refresh") {
      await executeRefreshFromServer();
    } else if (action.type === "logout") {
      await executeLogout();
    }
  };

  const guardedNavigate = (action: PendingNavigationAction) => {
    if (dirtyIdsRef.current.size > 0) {
      setPendingNav(action);
      return;
    }
    void runNavAction(action);
  };

  const unsavedMessageSummaries = useMemo<UnsavedMessageSummary[]>(() => {
    if (!config || dirtyMessageIds.size === 0) return [];
    const origAll = new Map<string, WeeklyMessage | GollionMessage>([
      ...(savedConfig?.weeklyMessages || []).map((m) => [m.id, m] as const),
      ...(savedConfig?.gollionMessages || []).map((m) => [m.id, m] as const)
    ]);
    const curAll = [...config.weeklyMessages, ...config.gollionMessages];
    const list: UnsavedMessageSummary[] = [];

    for (const m of curAll) {
      if (!dirtyMessageIds.has(m.id)) continue;
      list.push({
        id: m.id,
        taskName: m.taskName,
        changes: describeMessageDiff(origAll.get(m.id), m, lang)
      });
    }
    return list;
  }, [config, savedConfig, dirtyMessageIds, lang]);

  const handleTranslate = async (payload: {
    title: string;
    text: string;
    sectionId?: string;
    sourceLang?: "ar" | "en" | "ru";
    silent?: boolean;
  }): Promise<{ sourceLang: "ar" | "en" | "ru"; translations: TrilingualTranslations } | null> => {
    if (!token) return null;
    try {
      const { silent, ...bodyPayload } = payload;
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "translate", ...bodyPayload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.translations) {
        if (!silent) {
          showToast("error", data.error || t("toastAutoTransErr"));
        }
        return null;
      }
      return {
        sourceLang: data.sourceLang,
        translations: data.translations
      };
    } catch {
      if (!payload.silent) {
        showToast("error", t("toastAutoTransConnErr"));
      }
      return null;
    }
  };

  const handleUpdateSection = (sectionId: string, patch: Partial<SectionConfig>) => {
    const isInstant =
      patch.enabled !== undefined ||
      patch.color !== undefined ||
      patch.icon !== undefined ||
      patch.translationApiKey !== undefined ||
      patch.thumbnail !== undefined ||
      patch.image !== undefined ||
      patch.defaultImagesConfirmed !== undefined ||
      patch.defaultThumbnail !== undefined ||
      patch.defaultImage !== undefined;

    updateConfigLocal(
      (prev) => {
        const nextSections = {
          ...prev.sections,
          [sectionId]: {
            ...prev.sections[sectionId],
            ...patch
          }
        };

        if (patch.color === undefined) {
          return {
            ...prev,
            sections: nextSections
          };
        }

        const nextColor = patch.color;
        return {
          ...prev,
          sections: nextSections,
          weeklyMessages: prev.weeklyMessages.map((m) =>
            m.channel === sectionId ? { ...m, color: nextColor } : m
          ),
          gollionMessages: prev.gollionMessages.map((m) =>
            m.channel === sectionId || (sectionId === "gollion" && !m.channel)
              ? { ...m, color: nextColor }
              : m
          )
        };
      },
      { autoSaveImmediate: isInstant }
    );
  };

  const handleUpdateHeart = (patch: Partial<AllianceHeartConfig>) => {
    const isInstant =
      patch.winTemplate === undefined &&
      patch.translations === undefined &&
      patch.emptyAlertTitle === undefined &&
      patch.emptyAlertTemplate === undefined &&
      patch.emptyAlertTranslations === undefined;
    updateConfigLocal(
      (prev) => ({
        ...prev,
        allianceHeart: {
          ...prev.allianceHeart,
          ...patch
        }
      }),
      { autoSaveImmediate: isInstant }
    );
  };

  const handleUpdateChannels = (nextChannels: ChannelConfig[]) => {
    updateConfigLocal(
      (prev) => ({
        ...prev,
        channels: nextChannels
      }),
      { autoSaveImmediate: true }
    );
  };

  const handleTestSend = async (payload: {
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
  }) => {
    if (!token || !config) return;
    const key = payload.taskId || "section-top";
    setTestingSendId(key);
    try {
      await flushPendingSave();
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "test_send", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastTestSendErr"));
        return;
      }
      showToast("success", t("toastTestSendOk"));
    } catch {
      showToast("error", t("toastTestSendConnErr"));
    } finally {
      setTestingSendId(null);
    }
  };

  const handleTestChannel = async (ch: ChannelConfig) => {
    if (!token || !config) return;
    setTestingChannelId(ch.id);
    const localizedChName = getLocalizedChannelNameClient(ch, lang);
    try {
      const sec = ch.sectionId ? config.sections[ch.sectionId] : undefined;
      const imgs = sec ? resolveEffectiveCardImagesClient(sec) : { thumbnail: "", image: "" };
      const localizedSecName = sec ? getLocalizedSectionNameClient(sec, lang) : "";
      const localizedSecTitle = sec ? getLocalizedSectionTitleClient(sec, lang) : "";
      const sectionDesc = sec
        ? `${t("channelLinkedDescPrefix")} ${localizedSecName}`
        : t("channelStandaloneTestDesc");
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({
          action: "test_send",
          sectionId: ch.sectionId || "",
          webhookUrl: ch.webhook,
          title: localizedSecTitle || localizedChName,
          text: `✅ ${t("channelTestTitlePrefix")} «${localizedChName}»\n${sectionDesc}`,
          color: sec?.color ?? 0x5865f2,
          thumbnail: imgs.thumbnail,
          image: imgs.image
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || `${t("toastChannelTestErr")} ${localizedChName}`);
        return;
      }
      showToast("success", `${t("toastChannelTestOk")} «${localizedChName}»`);
    } catch {
      showToast("error", t("toastChannelTestConnErr"));
    } finally {
      setTestingChannelId(null);
    }
  };

  const handleTestHeartEmptyAlert = async () => {
    if (!token || !config) return;
    setTestingEmptyAlert(true);
    try {
      await flushPendingSave();
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "test_heart_empty_alert" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastEmptyAlertErr"));
        return;
      }
      showToast("success", `${t("toastEmptyAlertSent")} «${data.channelName || ""}»`);
    } catch {
      showToast("error", t("toastEmptyAlertConnErr"));
    } finally {
      setTestingEmptyAlert(false);
    }
  };

  const handleManualHeartDraw = async (sendToDiscord: boolean) => {
    if (!token || !config) return;
    setDrawingHeart(true);
    try {
      await flushPendingSave();
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "draw_heart", sendToDiscord })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastHeartDrawErr"));
        return;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      const emptySuffix = data.emptyAlertSent
        ? ` · ${t("toastEmptyAlertSent")}`
        : data.emptyAlertError
        ? ` · ${data.emptyAlertError}`
        : "";
      if (sendToDiscord && data.discordError) {
        showToast("error", `${data.winner.name}: ${data.discordError}`);
      } else {
        showToast(
          "success",
          sendToDiscord
            ? `🎉 ${t("toastHeartDrawOkSent")} «${data.winner.name}»${emptySuffix}`
            : `🎉 ${t("toastHeartDrawOkOnly")} «${data.winner.name}»`
        );
      }
    } catch {
      showToast("error", t("toastHeartDrawErr"));
    } finally {
      setDrawingHeart(false);
    }
  };

  const handleRunCron = async (): Promise<CronResponse | null> => {
    if (!token || !config) return null;
    setRunningCron(true);
    try {
      await flushPendingSave();
      const res = await fetch("/api/cron", {
        method: "POST",
        credentials: "include",
        headers: authHeaders()
      });
      const data: CronResponse = await res.json();
      setLastCronResult(data);
      if (data.cronPing !== undefined) {
        setCronPing(data.cronPing);
      }
      if (data.config) {
        setConfig(data.config);
        setSavedConfig(data.config);
        setDirtyMessageIds(new Set());
      }
      if (data.errorCount > 0) {
        showToast("error", `${t("toastCronErrCount")} ${data.errorCount}`);
      } else if (data.sentCount > 0) {
        showToast("success", `${t("toastCronSentCount")} ${data.sentCount}`);
      } else {
        showToast("success", t("toastCronIdleOk"));
      }
      return data;
    } catch {
      showToast("error", t("toastCronFail"));
      return null;
    } finally {
      setRunningCron(false);
    }
  };

  const handleUpdateProfile = async (payload: {
    currentPassword: string;
    newName: string;
    newTitle?: string;
    newTitleColor?: string;
    newNameColor?: string;
    newAvatar: string;
    newRank?: MemberRankId;
    newUsername: string;
    newEmail: string;
    newPassword: string;
  }) => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "update_profile", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastProfileErr"));
        return false;
      }
      setToken(data.token);
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("toastProfileOk"));
      return true;
    } catch {
      showToast("error", t("toastProfileErr"));
      return false;
    }
  };

  const handleCreateUser = async (payload: {
    name: string;
    title?: string;
    titleColor?: string;
    avatar: string;
    nameColor?: string;
    badgeDisplay?: BadgeDisplayConfig;
    rank?: MemberRankId;
    role?: UserRole;
    username: string;
    email: string;
    password: string;
    assignedSections?: string[];
    permissions?: UserPermissions;
  }) => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "create_user", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastUserCreateErr"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", `${t("toastUserCreated")} «${payload.name}»`);
      return true;
    } catch {
      showToast("error", t("toastUserCreateErr"));
      return false;
    }
  };

  const handleUpdateUser = async (payload: {
    userId: string;
    name?: string;
    title?: string;
    titleColor?: string;
    avatar?: string;
    nameColor?: string;
    badgeDisplay?: BadgeDisplayConfig;
    rank?: MemberRankId;
    role?: UserRole;
    username?: string;
    email?: string;
    enabled?: boolean;
    password?: string;
    assignedSections?: string[];
    permissions?: UserPermissions;
  }) => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "update_user", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastUserUpdateErr"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("toastUserUpdated"));
      return true;
    } catch {
      showToast("error", t("toastUserUpdateErr"));
      return false;
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "delete_user", userId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastUserDeleteErr"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("toastUserDeleted"));
      return true;
    } catch {
      showToast("error", t("toastUserDeleteErr"));
      return false;
    }
  };

  const handleUpdateGlobalTranslationKey = async (apiKey: string) => {
    return updateConfigAndSave(
      (prev) => ({
        ...prev,
        siteTranslationApiKey: apiKey.trim()
      }),
      t("toastGlobalKeySaved")
    );
  };

  const handleSaveSiteSnapshot = async () => {
    if (!token) return false;
    try {
      await flushPendingSave();
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "save_site_snapshot" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastSaveError"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("toastSnapshotSaved"));
      return true;
    } catch {
      showToast("error", t("toastSaveError"));
      return false;
    }
  };

  const handleRestoreSiteSnapshot = async () => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "restore_site_snapshot" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastSaveError"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      setDirtyMessageIds(new Set());
      showToast("success", t("toastSnapshotRestored"));
      return true;
    } catch {
      showToast("error", t("toastSaveError"));
      return false;
    }
  };

  const handleClearAuditLog = async () => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "clear_audit_log" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastSaveError"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("toastAuditCleared"));
      return true;
    } catch {
      showToast("error", t("toastSaveError"));
      return false;
    }
  };

  const handleResetDefaults = async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "reset_defaults" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastSaveError"));
        return;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      setDirtyMessageIds(new Set());
      showToast("success", t("toastResetDefaultsOk"));
    } catch {
      showToast("error", t("toastSaveError"));
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSecName.trim() || !config || !canCreateSectionClient(config.currentUser)) return;
    setCreatingSection(true);
    const id = `sec_${Date.now()}`;
    const isAdminUser = isPrimaryAdminClient(config.currentUser);
    const newSec: SectionConfig = {
      id,
      name: newSecName.trim(),
      title: newSecTitle.trim() || newSecName.trim(),
      color: hexToColorNumber(newSecColor),
      icon: newSecIcon,
      enabled: true,
      thumbnail: "",
      image: "",
      defaultThumbnail: "",
      defaultImage: "",
      defaultImagesConfirmed: false,
      createdBy: isAdminUser ? "admin" : config.currentUser?.id || "member",
      translationApiKey: ""
    };
    const ok = await updateConfigAndSave(
      (prev) => ({
        ...prev,
        sections: { ...prev.sections, [id]: newSec }
      }),
      `${t("toastSectionCreated")} «${newSec.name}»`
    );
    setCreatingSection(false);
    if (ok) {
      setNewSecName("");
      setNewSecTitle("");
      setNewSecIcon("sparkles");
      setShowNewSectionModal(false);
      setMainTab("sections");
      setActiveSectionId(id);
    }
  };

  const handleConfirmDeleteSection = async () => {
    if (!deleteSectionTarget || !config) return;
    const verdict = canDeleteSectionClient(config.currentUser, deleteSectionTarget, config, lang);
    if (!verdict.allowed) {
      showToast("error", verdict.reason || t("toastSaveError"));
      setDeleteSectionTarget(null);
      return;
    }

    const delId = deleteSectionTarget.id;
    const delName = getLocalizedSectionNameClient(deleteSectionTarget, lang);
    setDeletingSection(true);

    const ok = await updateConfigAndSave((prev) => {
      const nextSections = { ...prev.sections };
      delete nextSections[delId];
      return {
        ...prev,
        sections: nextSections,
        weeklyMessages: (prev.weeklyMessages || []).filter((m) => m.channel !== delId),
        gollionMessages: (prev.gollionMessages || []).filter((m) => m.channel !== delId),
        channels: (prev.channels || []).filter((ch) => ch.sectionId !== delId)
      };
    }, `${t("toastSectionDeleted")} «${delName}»`);

    setDeletingSection(false);
    setDeleteSectionTarget(null);

    if (ok && activeSectionId === delId && configRef.current) {
      const remaining = Object.keys(configRef.current.sections || {});
      setActiveSectionId(remaining[0] || "arcadia");
    }
  };

  const handleSaveSectionNames = async (payload: SaveSectionNamesPayload): Promise<boolean> => {
    if (!token) return false;
    setSavingSectionReviewId(payload.sectionId);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "sections_hub_save_section", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastSectionNamesErr"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", t("saveSectionNamesBtn"));
      return true;
    } catch {
      showToast("error", t("toastSectionNamesErr"));
      return false;
    } finally {
      setSavingSectionReviewId(null);
    }
  };

  const handleReviewMessage = async (payload: ReviewMessagePayload): Promise<boolean> => {
    if (!token) return false;
    setReviewingMsgId(payload.itemId);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "review_message", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || t("toastReviewErr"));
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      setPolledReviewSummary(null);
      if (payload.decision === "approve" || payload.decision === "save_reviewed") {
        showToast("success", t("reviewDoneBadge"));
      } else if (payload.decision === "reject") {
        showToast("success", t("reviewRejectedBadge"));
      }
      return true;
    } catch {
      showToast("error", t("toastReviewErr"));
      return false;
    } finally {
      setReviewingMsgId(null);
    }
  };

  const handleDismissReviewAlerts = async (alertId?: string): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "dismiss_review_alerts", alertId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return false;
      setConfig(data.config);
      setSavedConfig(data.config);
      setPolledReviewSummary(null);
      return true;
    } catch {
      return false;
    }
  };

  const handleUpdateReviewAlertChannel = (channelId: string) => {
    updateConfigLocal(
      (prev) => ({
        ...prev,
        reviewAlertChannelId: channelId
      }),
      { autoSaveImmediate: true }
    );
  };

  const isPrimaryAdmin = isPrimaryAdminClient(config?.currentUser);
  const canCreateSection = canCreateSectionClient(config?.currentUser);
  const canReviewSections = canReviewSectionsClient(config?.currentUser);

  useEffect(() => {
    if (!token || !canReviewSections) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch("/api/config?reviewSummary=1", {
          method: "GET",
          credentials: "include",
          headers: authHeaders()
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.ok || !data.canReview) return;
        const nextPending = Number(data.pendingReviewCount || 0);
        const nextUnread = Number(data.unreadAlertsCount || 0);
        setPolledReviewSummary({
          pendingReviewCount: nextPending,
          unreadAlertsCount: nextUnread
        });
        if (nextUnread > lastUnreadNotifiedRef.current) {
          lastUnreadNotifiedRef.current = nextUnread;
          showToast("error", t("reviewAlertBannerTitle"));
        } else if (nextUnread === 0) {
          lastUnreadNotifiedRef.current = 0;
        }
      } catch {
        // ignore transient polling errors
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 25000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, canReviewSections]);

  const pendingReviewCount = useMemo(() => {
    if (!config) return 0;
    let count = 0;
    for (const m of config.weeklyMessages || []) {
      if (m.reviewStatus === "pending_review") count += 1;
    }
    for (const m of config.gollionMessages || []) {
      if (m.reviewStatus === "pending_review") count += 1;
    }
    if (config.allianceHeart?.winReviewStatus === "pending_review") count += 1;
    if (config.allianceHeart?.emptyAlertReviewStatus === "pending_review") count += 1;
    return count;
  }, [config]);

  const unreadReviewAlertsCount = useMemo(() => {
    if (!config || !Array.isArray(config.reviewAlerts)) return 0;
    return config.reviewAlerts.filter((a) => a && a.status === "unread").length;
  }, [config]);

  const displayPendingCount = Math.max(
    pendingReviewCount,
    polledReviewSummary?.pendingReviewCount ?? 0
  );
  const displayUnreadAlertsCount = Math.max(
    unreadReviewAlertsCount,
    polledReviewSummary?.unreadAlertsCount ?? 0
  );
  const currentPrivilege = useMemo(
    () => getMemberPrivilegeMetaClient(config?.currentUser),
    [config?.currentUser]
  );

  const sectionsList = useMemo(
    () => (config ? Object.values(config.sections) : []),
    [config]
  );

  const activeSection = useMemo(() => {
    if (!config) return null;
    return config.sections[activeSectionId] || sectionsList[0] || null;
  }, [config, activeSectionId, sectionsList]);

  const supervisorsBySection = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (!config) return map;
    for (const sec of Object.values(config.sections || {})) {
      map[sec.id] = getSectionSupervisorNamesClient(config, sec.id);
    }
    return map;
  }, [config]);

  if (checkingSession) {
    return (
      <div className="min-h-screen v-canvas flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div
            className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin mx-auto"
            style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }}
          />
          <p className="text-[12.5px] v-text-muted">{t("checkingSession")}</p>
        </div>
      </div>
    );
  }

  if (!token || !config) {
    return (
      <LoginScreen
        lang={lang}
        theme={theme}
        onChangeLang={setLang}
        onChangeTheme={setTheme}
        onLogin={handleLogin}
        error={loginError}
        loading={loginLoading}
      />
    );
  }

  return (
    <div className="min-h-screen v-canvas pb-16 lg:pb-8">
      {/* Compact Top Bar: [Alliance Logo + Brand] — [4 Nav Tabs] — [Primary Save/AutoSaved + Refresh + Logout] */}
      <header className="sticky top-0 z-30 h-12 sm:h-14 v-header backdrop-blur-md border-b v-border px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0 flex items-center gap-2">
          <img
            src={ALLIANCE_LOGO_PATH}
            alt="VLH Logo"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg object-cover border v-border shrink-0"
          />
          <span className="font-display text-[13.5px] sm:text-[16px] font-bold v-text-primary whitespace-nowrap shrink-0 sm:truncate">
            <span className="sm:hidden">Valhalla</span>
            <span className="hidden sm:inline">{t("appName")}</span>
          </span>
          {config.currentUser && (
            <span
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border v-surface-2 v-border shrink-0"
              style={{ color: currentPrivilege.colorHex }}
            >
              <MemberRankIcon rank={currentPrivilege.rank} className="w-3 h-3 shrink-0" />
              <span>{config.currentUser.name || config.currentUser.username}</span>
            </span>
          )}
        </div>

        <nav className="hidden lg:flex items-center gap-5 text-[13px] font-medium">
          {(
            [
              { id: "sections", label: t("tabSections") },
              { id: "discord", label: t("tabDiscord") },
              { id: "overview", label: t("tabOverview") },
              { id: "account", label: t("tabAccount") },
              { id: "sections_admin", label: t("tabSectionsAdmin") }
            ] as const
          ).map((item) => {
            const active = mainTab === item.id;
            const showAlertBadge =
              item.id === "sections_admin" && canReviewSections && displayPendingCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`desktop-tab-${item.id}`}
                onClick={() => guardedNavigate({ type: "tab", tab: item.id })}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? "v-text-primary font-bold"
                    : "border-transparent v-text-muted hover:v-text-primary"
                }`}
                style={active ? { borderColor: "var(--accent)" } : undefined}
              >
                <span>{item.label}</span>
                {showAlertBadge && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none border v-review-pending-blink">
                    {displayPendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {dirtyMessageIds.size > 0 ? (
            <button
              type="button"
              onClick={handleSaveAllDirtyMessages}
              disabled={saving}
              className="min-h-[30px] sm:min-h-[36px] px-2 sm:px-3.5 rounded-lg sm:rounded-xl text-[10.5px] sm:text-[12px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer v-accent-btn transition-colors"
            >
              <Save className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>
                {saving
                  ? t("saving")
                  : `${t("saveDirtyBtn")} (${dirtyMessageIds.size})`}
              </span>
            </button>
          ) : (
            <span className="min-h-[30px] sm:min-h-[36px] px-2 sm:px-3 rounded-lg sm:rounded-xl text-[10.5px] sm:text-[11.5px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 v-ok-box">
              <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>{saving ? t("saving") : t("autoSaved")}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => guardedNavigate({ type: "refresh" })}
            disabled={refreshing}
            aria-label={t("refresh")}
            title={t("refresh")}
            className="min-h-[30px] min-w-[30px] sm:min-h-[36px] sm:min-w-[36px] px-1.5 sm:px-2.5 rounded-lg sm:rounded-xl v-ghost-btn flex items-center justify-center cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => guardedNavigate({ type: "logout" })}
            aria-label={t("logout")}
            title={t("logout")}
            className="min-h-[30px] min-w-[30px] sm:min-h-[36px] sm:min-w-[36px] px-1.5 sm:px-2.5 rounded-lg sm:rounded-xl v-ghost-btn hover:text-rose-500 flex items-center justify-center cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </header>

      {/* Integrated Borderless Controls Strip (Languages right / Mode color swatches left) */}
      <div className="border-b v-border">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 py-1.5 space-y-1">
          <ThemeLangSwitcher
            lang={lang}
            theme={theme}
            onChangeLang={setLang}
            onChangeTheme={setTheme}
            compact
          />
          {!canCreateSection && (
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold v-warn-box px-2 py-0.5 rounded-md w-fit">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{t("zeroPermBadge")}</span>
            </div>
          )}
        </div>
      </div>

      {/* Toast Banner */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-14 left-2.5 right-2.5 sm:top-16 sm:bottom-auto sm:left-5 sm:right-auto sm:max-w-md z-50 rounded-xl border px-3 py-2 shadow-xl flex items-start gap-2 text-[11.5px] sm:text-[12px]"
          style={{
            backgroundColor: toast.type === "success" ? "var(--toast-ok-bg)" : "var(--toast-err-bg)",
            borderColor: toast.type === "success" ? "var(--ok-border)" : "var(--err-border)",
            color: toast.type === "success" ? "var(--ok-text)" : "var(--err-text)"
          }}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug font-medium">{toast.message}</span>
          <button
            type="button"
            aria-label={t("close")}
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-2.5 sm:px-6 pt-2.5 sm:pt-4">
        {canReviewSections &&
          mainTab !== "sections_admin" &&
          (displayPendingCount > 0 || displayUnreadAlertsCount > 0) && (
            <div
              data-testid="global-review-alert-banner"
              className="mb-3 rounded-2xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 v-review-pending-blink"
            >
              <div className="flex items-center gap-2 text-[12px] font-bold">
                <BellRing className="w-4 h-4 shrink-0" />
                <span>
                  {t("reviewAlertBannerTitle")} ({displayPendingCount || displayUnreadAlertsCount})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      dirtyIdsRef.current.size === 0 &&
                      polledReviewSummary &&
                      polledReviewSummary.pendingReviewCount > pendingReviewCount
                    ) {
                      await executeRefreshFromServer();
                    }
                    guardedNavigate({ type: "tab", tab: "sections_admin" });
                  }}
                  className="min-h-[30px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  {t("goToReviewNow")}
                </button>
                {displayUnreadAlertsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleDismissReviewAlerts()}
                    className="min-h-[30px] px-2.5 rounded-lg v-surface border v-border text-[10.5px] font-semibold v-text-primary cursor-pointer"
                  >
                    {t("dismissAlertsBtn")}
                  </button>
                )}
              </div>
            </div>
          )}
        {mainTab === "sections" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
            {/* Desktop Sidebar for Sections */}
            <aside className="hidden lg:block lg:col-span-3 v-surface border v-border rounded-2xl p-3 space-y-2 sticky top-18">
              <div className="flex items-center justify-between px-1.5 pb-1.5 border-b v-border">
                <span className="text-[12.5px] font-bold v-text-primary">
                  {t("sectionsListTitle")} ({sectionsList.length})
                </span>
                {canCreateSection && (
                  <button
                    type="button"
                    onClick={() => setShowNewSectionModal(true)}
                    className="text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:opacity-80"
                    style={{ color: "var(--accent-text)" }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("newSectionBtn")}</span>
                  </button>
                )}
              </div>

              <div className="space-y-1">
                {sectionsList.map((sec) => {
                  const isActive = activeSection?.id === sec.id;
                  const hex = colorNumberToHex(sec.color);
                  const canEditSec = canManageSectionClient(config.currentUser, sec, sec.id);
                  const deleteVerdict = canDeleteSectionClient(config.currentUser, sec, config, lang);
                  const secIcon = getDefaultSectionIcon(sec);
                  return (
                    <div key={sec.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => guardedNavigate({ type: "section", sectionId: sec.id })}
                        className={`flex-1 min-w-0 rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-[12px] transition-colors cursor-pointer ${
                          isActive
                            ? "v-accent-soft font-semibold"
                            : "border border-transparent v-text-secondary hover:bg-black/5 dark:hover:bg-white/5"
                        }`}
                        style={{
                          borderInlineStartWidth: "3px",
                          borderInlineStartColor: hex
                        }}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${hex}22`, color: hex }}
                            aria-hidden="true"
                          >
                            <SectionEmblemIcon icon={secIcon} className="w-3.5 h-3.5" />
                          </span>
                          <span className="truncate">{getLocalizedSectionNameClient(sec, lang)}</span>
                          {!canEditSec && (
                            <Lock className="w-3 h-3 v-text-muted shrink-0" aria-hidden="true" />
                          )}
                        </span>
                        <span
                          className="text-[10px] shrink-0 font-medium"
                          style={{ color: sec.enabled ? "var(--ok-text)" : "var(--text-muted)" }}
                        >
                          {sec.enabled ? t("enabled") : t("disabled")}
                        </span>
                      </button>

                      {deleteVerdict.allowed && (
                        <button
                          type="button"
                          aria-label={`${t("deleteSection")}: ${getLocalizedSectionNameClient(sec, lang)}`}
                          title={t("deleteSection")}
                          onClick={() => setDeleteSectionTarget(sec)}
                          className="min-h-[34px] min-w-[30px] rounded-lg v-err-box flex items-center justify-center cursor-pointer hover:opacity-85 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Compact Mobile Horizontal Scrollable Section Selector */}
            <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
              {sectionsList.map((sec) => {
                const isActive = activeSection?.id === sec.id;
                const hex = colorNumberToHex(sec.color);
                const canEditSec = canManageSectionClient(config.currentUser, sec, sec.id);
                const secIcon = getDefaultSectionIcon(sec);
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => guardedNavigate({ type: "section", sectionId: sec.id })}
                    className={`min-h-[31px] px-2.5 rounded-lg border text-[10.5px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isActive ? "v-accent-btn font-semibold" : "v-surface v-border v-text-secondary"
                    }`}
                    style={
                      !isActive
                        ? { borderInlineStartWidth: "3px", borderInlineStartColor: hex }
                        : undefined
                    }
                  >
                    <SectionEmblemIcon
                      icon={secIcon}
                      className="w-3 h-3 shrink-0"
                      style={{ color: isActive ? "#ffffff" : hex }}
                    />
                    <span>{getLocalizedSectionNameClient(sec, lang)}</span>
                    {!canEditSec && <Lock className="w-2.5 h-2.5 opacity-75 shrink-0" />}
                  </button>
                );
              })}

              {canCreateSection && (
                <button
                  type="button"
                  onClick={() => setShowNewSectionModal(true)}
                  className="min-h-[31px] px-2.5 rounded-lg v-surface border border-dashed v-border text-[10.5px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  style={{ color: "var(--accent-text)" }}
                >
                  <Plus className="w-3 h-3" />
                  <span>{t("newSectionBtn")}</span>
                </button>
              )}
            </div>

            {/* Active Section Workspace */}
            <main className="lg:col-span-9 min-w-0">
              {activeSection && activeSection.id === "heart" ? (
                <AllianceHeartView
                  section={activeSection}
                  config={config}
                  lang={lang}
                  supervisorsNames={supervisorsBySection[activeSection.id] || []}
                  onRequestDeleteSection={() => setDeleteSectionTarget(activeSection)}
                  onUpdateSection={handleUpdateSection}
                  onUpdateHeart={handleUpdateHeart}
                  onTranslate={handleTranslate}
                  onManualDraw={handleManualHeartDraw}
                  onTestSend={handleTestSend}
                  onTestEmptyAlert={handleTestHeartEmptyAlert}
                  drawing={drawingHeart}
                  testingSend={testingSendId === "section-top"}
                  testingEmptyAlert={testingEmptyAlert}
                />
              ) : activeSection ? (
                <MessagesSectionView
                  section={activeSection}
                  config={config}
                  lang={lang}
                  supervisorsNames={supervisorsBySection[activeSection.id] || []}
                  onRequestDeleteSection={() => setDeleteSectionTarget(activeSection)}
                  dirtyMessageIds={dirtyMessageIds}
                  saving={saving}
                  onSaveMessage={handleSaveMessage}
                  onUpdateSection={handleUpdateSection}
                  onUpdateConfig={updateConfigLocal}
                  onCreateAndSave={updateConfigAndSave}
                  onTranslate={handleTranslate}
                  onTestSend={handleTestSend}
                  testingSendId={testingSendId}
                />
              ) : null}
            </main>
          </div>
        )}

        {mainTab === "discord" && (
          <main>
            <DiscordChannelsView
              config={config}
              lang={lang}
              onUpdateChannels={handleUpdateChannels}
              onTestChannel={handleTestChannel}
              testingChannelId={testingChannelId}
            />
          </main>
        )}

        {mainTab === "overview" && (
          <main>
            <ScheduleOverviewView
              config={config}
              lang={lang}
              storageMode={storageMode}
              onRunCron={handleRunCron}
              runningCron={runningCron}
              lastCronResult={lastCronResult}
              cronPing={cronPing}
              cronSecretEnabled={cronSecretEnabled}
              onRefreshStatus={executeRefreshFromServer}
              refreshing={refreshing}
              onSelectSection={(secId) => {
                setActiveSectionId(secId);
                setMainTab("sections");
              }}
            />
          </main>
        )}

        {mainTab === "account" && (
          <main>
            <AccountSettingsView
              key={config.currentUser?.id || "anon"}
              config={config}
              lang={lang}
              onUpdateProfile={handleUpdateProfile}
              onCreateUser={handleCreateUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onUpdateGlobalTranslationKey={handleUpdateGlobalTranslationKey}
              onSaveSiteSnapshot={handleSaveSiteSnapshot}
              onRestoreSiteSnapshot={handleRestoreSiteSnapshot}
              onClearAuditLog={handleClearAuditLog}
              onResetDefaults={handleResetDefaults}
            />
          </main>
        )}
        {mainTab === "sections_admin" && (
          <main>
            <SectionsManagementView
              config={config}
              lang={lang}
              savingSectionId={savingSectionReviewId}
              reviewingId={reviewingMsgId}
              onSaveSectionNames={handleSaveSectionNames}
              onReviewMessage={handleReviewMessage}
              onDismissReviewAlerts={handleDismissReviewAlerts}
              onUpdateReviewAlertChannel={handleUpdateReviewAlertChannel}
            />
          </main>
        )}
      </div>

      {/* Mobile Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-12 v-header backdrop-blur-md border-t v-border grid grid-cols-5 items-center"
      >
        {(
          [
            { id: "sections", label: t("mobileSections"), icon: Layers },
            { id: "discord", label: t("mobileDiscord"), icon: Hash },
            { id: "overview", label: t("mobileOverview"), icon: CalendarClock },
            { id: "account", label: t("mobileAccount"), icon: Settings },
            { id: "sections_admin", label: t("mobileSectionsAdmin"), icon: ClipboardCheck }
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mainTab === item.id;
          const showAlertBadge =
            item.id === "sections_admin" && canReviewSections && displayPendingCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`mobile-tab-${item.id}`}
              onClick={() => guardedNavigate({ type: "tab", tab: item.id })}
              className={`relative h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? "font-bold" : "v-text-muted hover:v-text-primary"
              }`}
              style={active ? { color: "var(--accent-text)" } : undefined}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="text-[9px] font-medium leading-none truncate max-w-full px-0.5">
                {item.label}
              </span>
              {showAlertBadge && (
                <span className="absolute top-0.5 right-2 min-w-[14px] h-[14px] px-1 rounded-full text-[8.5px] font-bold flex items-center justify-center border v-review-pending-blink">
                  {displayPendingCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Unsaved Message Changes Confirmation Modal */}
      {pendingNav && unsavedMessageSummaries.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-modal-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg v-surface border v-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl v-warn-box flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="unsaved-modal-title" className="text-[14.5px] font-bold v-text-primary">
                    {t("unsavedTitle")}
                  </h2>
                  <p className="text-[11.5px] v-text-muted mt-0.5">{t("unsavedDesc")}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label={t("cancel")}
                onClick={() => setPendingNav(null)}
                className="v-text-muted hover:v-text-primary cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl v-surface-2 border v-border p-3">
              {unsavedMessageSummaries.map((item) => (
                <div key={item.id} className="rounded-lg v-surface border v-border p-2.5 space-y-1">
                  <div className="text-[12px] font-bold" style={{ color: "var(--accent-text)" }}>
                    {item.taskName}
                  </div>
                  <ul className="list-disc list-inside text-[11px] v-text-secondary space-y-0.5">
                    {item.changes.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingNav(null)}
                className="min-h-[38px] px-3 rounded-lg v-ghost-btn text-[11.5px] cursor-pointer"
              >
                {t("stayToEdit")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = pendingNav;
                  setPendingNav(null);
                  if (savedConfigRef.current) {
                    setConfig(savedConfigRef.current);
                    configRef.current = savedConfigRef.current;
                  }
                  setDirtyMessageIds(new Set());
                  dirtyIdsRef.current = new Set();
                  if (action) {
                    await runNavAction(action);
                  }
                }}
                className="min-h-[38px] px-3.5 rounded-lg v-err-box text-[11.5px] font-semibold cursor-pointer"
              >
                {t("discardChanges")}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  const action = pendingNav;
                  const ok = await handleSaveAllDirtyMessages();
                  if (ok) {
                    setPendingNav(null);
                    if (action && action.type !== "refresh") {
                      await runNavAction(action);
                    }
                  }
                }}
                className="min-h-[38px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? t("saving") : t("confirmAndSave")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add New Section Modal */}
      {showNewSectionModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-section-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md v-surface border v-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="new-section-title" className="text-[14.5px] font-bold v-text-primary">
                {t("addSectionModalTitle")}
              </h2>
              <button
                type="button"
                aria-label={t("close")}
                onClick={() => setShowNewSectionModal(false)}
                className="v-text-muted hover:v-text-primary cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSection} className="space-y-3">
              <div>
                <label htmlFor="modal-sec-name" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("sectionNameLabel")}
                </label>
                <input
                  id="modal-sec-name"
                  type="text"
                  required
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  placeholder={t("sectionNamePlaceholder")}
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                />
              </div>

              <div>
                <label htmlFor="modal-sec-title" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("sectionTitleLabel")}
                </label>
                <input
                  id="modal-sec-title"
                  type="text"
                  value={newSecTitle}
                  onChange={(e) => setNewSecTitle(e.target.value)}
                  placeholder={t("sectionTitlePlaceholder")}
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                />
              </div>

              <ColorPickerField
                label={t("cardColorLabel")}
                valueHex={newSecColor}
                onChangeHex={setNewSecColor}
                compact
                lang={lang}
              />

              <div>
                <span className="block text-[11px] v-text-secondary mb-1.5">
                  {t("sectionIconLabel")}
                </span>
                <div className="max-h-[120px] overflow-y-auto p-1.5 rounded-xl border v-border v-surface-2 flex flex-wrap gap-1.5">
                  {SECTION_ICON_OPTIONS.map((ic) => {
                    const active = newSecIcon === ic;
                    return (
                      <button
                        key={ic}
                        type="button"
                        title={ic}
                        aria-label={ic}
                        onClick={() => setNewSecIcon(ic)}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                          active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                        }`}
                      >
                        <SectionEmblemIcon icon={ic} className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewSectionModal(false)}
                  className="min-h-[36px] px-3 rounded-lg v-ghost-btn text-[11px] cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  disabled={creatingSection}
                  className="min-h-[36px] px-4 rounded-lg v-accent-btn text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {creatingSection ? t("saving") : t("createSectionBtn")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Section Confirmation Modal */}
      {deleteSectionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-section-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md v-surface border v-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl v-err-box flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="delete-section-title" className="text-[14.5px] font-bold v-text-primary">
                    {t("deleteSectionConfirmTitle")} — {getLocalizedSectionNameClient(deleteSectionTarget, lang)}
                  </h2>
                  <p className="text-[11.5px] v-text-muted mt-0.5">
                    {t("deleteSectionConfirmDesc")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={t("close")}
                onClick={() => setDeleteSectionTarget(null)}
                className="v-text-muted hover:v-text-primary cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteSectionTarget(null)}
                className="min-h-[38px] px-3.5 rounded-lg v-ghost-btn text-[11.5px] cursor-pointer"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={deletingSection}
                onClick={handleConfirmDeleteSection}
                className="min-h-[38px] px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingSection ? t("saving") : t("confirmDelete")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
