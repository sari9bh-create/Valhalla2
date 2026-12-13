import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Hash,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Shield,
  User,
  X
} from "lucide-react";
import { AccountSettingsView } from "./components/AccountSettingsView";
import { AllianceHeartView } from "./components/AllianceHeartView";
import { ColorPickerField } from "./components/ColorPickerField";
import { DiscordChannelsView } from "./components/DiscordChannelsView";
import { LoginScreen } from "./components/LoginScreen";
import { MessagesSectionView, UpdateConfigOptions } from "./components/MessagesSectionView";
import { ScheduleOverviewView } from "./components/ScheduleOverviewView";
import {
  AllianceHeartConfig,
  AppConfig,
  ChannelConfig,
  CronPingStatus,
  CronResponse,
  GollionMessage,
  SectionConfig,
  TrilingualTranslations,
  WeeklyMessage
} from "./types";
import {
  COLOR_PRESETS,
  DAY_SHORT_AR,
  colorNumberToHex,
  formatTime12HourCompact,
  hexToColorNumber,
  resolveEffectiveCardImagesClient
} from "./utils/clientHelpers";

type MainTab = "sections" | "discord" | "overview" | "account";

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

function describeMessageDiff(
  orig: (WeeklyMessage | GollionMessage) | undefined,
  curr: WeeklyMessage | GollionMessage
): string[] {
  if (!orig) return ["تعديل بيانات الرسالة"];
  const changes: string[] = [];
  if (orig.taskName !== curr.taskName) {
    changes.push(`العنوان: «${curr.taskName}»`);
  }
  if (orig.text !== curr.text) {
    changes.push("تعديل نص الرسالة");
  } else if (JSON.stringify(orig.translations) !== JSON.stringify(curr.translations)) {
    changes.push("تعديل الترجمات");
  }
  if (JSON.stringify(orig.times) !== JSON.stringify(curr.times)) {
    changes.push(`وقت الإرسال: ${(curr.times || []).map(formatTime12HourCompact).join("، ")}`);
  }
  if ("days" in orig && "days" in curr) {
    if (JSON.stringify(orig.days) !== JSON.stringify(curr.days)) {
      changes.push(`الأيام: ${curr.days.map((d) => DAY_SHORT_AR[d]).join("، ")}`);
    }
  }
  if ("cycleDay" in orig && "cycleDay" in curr && orig.cycleDay !== curr.cycleDay) {
    changes.push(`يوم الدورة: اليوم ${curr.cycleDay}`);
  }
  if ((orig.color ?? null) !== (curr.color ?? null)) {
    changes.push(`لون البطاقة: ${colorNumberToHex(curr.color)}`);
  }
  if (orig.thumbnail !== curr.thumbnail || orig.image !== curr.image) {
    changes.push("تغيير صورة البطاقة");
  }
  if (orig.channel !== curr.channel) {
    changes.push("تغيير القسم المخصص");
  }
  if (changes.length === 0) {
    changes.push("تعديل إعدادات الرسالة");
  }
  return changes;
}

export default function App() {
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

  // Add New Section Modal
  const [showNewSectionModal, setShowNewSectionModal] = useState(false);
  const [newSecName, setNewSecName] = useState("");
  const [newSecTitle, setNewSecTitle] = useState("");
  const [newSecColor, setNewSecColor] = useState(COLOR_PRESETS[0]);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, type === "error" ? 7500 : 4500);
  };

  // Warn browser on page reload/close if there are unsaved message edits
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

  // Restore saved HttpOnly cookie session ("حفظ بياناتي") on startup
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
        silentSuccess: queuedSaveRef.current ? queuedSaveRef.current.silentSuccess && silentSuccess : silentSuccess,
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

      // If auto-saving a non-message setting while some messages have unconfirmed edits,
      // keep those unconfirmed message edits local until user clicks Save or confirms!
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
        showToast("error", data.error || "تعذر حفظ الإعدادات.");
        return false;
      }

      setSavedConfig(data.config);
      setStorageMode(data.storageMode || storageMode);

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

      if (!silentSuccess) {
        showToast("success", successMessage);
      }
      return true;
    } catch {
      showToast("error", "حدث خطأ أثناء الاتصال بقاعدة البيانات.");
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
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
      if (configRef.current) {
        await persistConfig(configRef.current, {
          silentSuccess: true,
          preserveDirtyMessages: true
        });
      }
    }
    while (activeSavePromiseRef.current) {
      await activeSavePromiseRef.current;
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
    // Save all current edits cleanly (and specifically mark this message saved)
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
        showToast("success", "تم تحديث البيانات من قاعدة البيانات.");
      }
    } catch {
      showToast("error", "تعذر تحديث البيانات من الخادم.");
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
        changes: describeMessageDiff(origAll.get(m.id), m)
      });
    }
    return list;
  }, [config, savedConfig, dirtyMessageIds]);

  const handleTranslate = async (payload: {
    title: string;
    text: string;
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
          showToast("error", data.error || "تعذر ترجمة الرسالة تلقائياً.");
        }
        return null;
      }
      return {
        sourceLang: data.sourceLang,
        translations: data.translations
      };
    } catch {
      if (!payload.silent) {
        showToast("error", "تعذر الاتصال بخدمة الترجمة التلقائية.");
      }
      return null;
    }
  };

  const handleUpdateSection = (sectionId: string, patch: Partial<SectionConfig>) => {
    const isInstant =
      patch.enabled !== undefined ||
      patch.color !== undefined ||
      patch.thumbnail !== undefined ||
      patch.image !== undefined ||
      patch.defaultImagesConfirmed !== undefined ||
      patch.defaultThumbnail !== undefined ||
      patch.defaultImage !== undefined;

    updateConfigLocal(
      (prev) => ({
        ...prev,
        sections: {
          ...prev.sections,
          [sectionId]: {
            ...prev.sections[sectionId],
            ...patch
          }
        }
      }),
      { autoSaveImmediate: isInstant }
    );
  };

  const handleUpdateHeart = (patch: Partial<AllianceHeartConfig>) => {
    const isInstant = patch.winTemplate === undefined && patch.translations === undefined;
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
        showToast("error", data.error || "فشل إرسال الرسالة التجريبية إلى Discord.");
        return;
      }
      showToast("success", "تم إرسال بطاقة Discord ثلاثية اللغات التجريبية بنجاح.");
    } catch {
      showToast("error", "تعذر تنفيذ الإرسال التجريبي.");
    } finally {
      setTestingSendId(null);
    }
  };

  const handleTestChannel = async (ch: ChannelConfig) => {
    if (!token || !config) return;
    setTestingChannelId(ch.id);
    try {
      const sec = config.sections[ch.sectionId];
      const imgs = sec ? resolveEffectiveCardImagesClient(sec) : { thumbnail: "", image: "" };
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({
          action: "test_send",
          webhookUrl: ch.webhook,
          title: sec?.title || ch.name,
          text: `✅ اختبار اتصال قناة «${ch.name}»\nتم ربط هذه القناة بنجاح بحدث: ${sec?.name || ch.sectionId}`,
          color: sec?.color ?? 0x5865f2,
          thumbnail: imgs.thumbnail,
          image: imgs.image,
          footerText: `اختبار قناة: ${ch.name}`
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || `فشل إرسال الاختبار لقناة ${ch.name}.`);
        return;
      }
      showToast("success", `تم الإرسال بنجاح إلى قناة «${ch.name}».`);
    } catch {
      showToast("error", "تعذر الاتصال بالخادم لاختبار القناة.");
    } finally {
      setTestingChannelId(null);
    }
  };

  const handleManualHeartDraw = async (sendToDiscord: boolean) => {
    if (!token || !config) return;
    setDrawingHeart(true);
    try {
      await persistConfig(config, { silentSuccess: true, preserveDirtyMessages: true });
      const res = await fetch("/api/config", {
        method: "POST",
        credentials: "include",
        headers: authHeaders(),
        body: JSON.stringify({ action: "draw_heart", sendToDiscord })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "تعذر تنفيذ السحب.");
        return;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      if (sendToDiscord && data.discordError) {
        showToast(
          "error",
          `تم اختيار الفائز (${data.winner.name}) وحذفه من القائمة، لكن تعذر الإرسال لـ Discord: ${data.discordError}`
        );
      } else {
        showToast(
          "success",
          sendToDiscord
            ? `🎉 مبروك! تم سحب الفائز «${data.winner.name}» وإرساله إلى Discord.`
            : `🎉 تم سحب الفائز «${data.winner.name}» وحذفه من القائمة.`
        );
      }
    } catch {
      showToast("error", "حدث خطأ أثناء تنفيذ السحب.");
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
        showToast("error", `اكتمل الفحص مع ${data.errorCount} أخطاء في إرسال Discord.`);
      } else if (data.sentCount > 0) {
        showToast("success", `تم إرسال ${data.sentCount} تنبيهات مستحقة ونقلها إلى أسفل الجدول.`);
      } else {
        showToast("success", "تم فحص المجدول — لا توجد مهام مستحقة في هذه الدقيقة.");
      }
      return data;
    } catch {
      showToast("error", "تعذر تشغيل المجدول.");
      return null;
    } finally {
      setRunningCron(false);
    }
  };

  const handleUpdateProfile = async (payload: {
    currentPassword: string;
    newName: string;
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
        showToast("error", data.error || "فشل تحديث بيانات الحساب.");
        return false;
      }
      setToken(data.token);
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", "تم تحديث بيانات حسابك الشخصي بنجاح.");
      return true;
    } catch {
      showToast("error", "تعذر الاتصال بالخادم لتحديث بيانات الحساب.");
      return false;
    }
  };

  const handleCreateUser = async (payload: {
    name: string;
    username: string;
    email: string;
    password: string;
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
        showToast("error", data.error || "تعذر إنشاء حساب العضو.");
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", `تم إنشاء حساب «${payload.name}» بنجاح. يمكنك نسخ بياناته وإرسالها له.`);
      return true;
    } catch {
      showToast("error", "تعذر الاتصال بالخادم أثناء إنشاء الحساب.");
      return false;
    }
  };

  const handleUpdateUser = async (payload: {
    userId: string;
    name?: string;
    username?: string;
    email?: string;
    enabled?: boolean;
    password?: string;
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
        showToast("error", data.error || "تعذر تحديث حساب العضو.");
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", "تم تحديث بيانات العضو بنجاح.");
      return true;
    } catch {
      showToast("error", "تعذر الاتصال بالخادم أثناء تحديث بيانات العضو.");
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
        showToast("error", data.error || "تعذر حذف العضو.");
        return false;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      showToast("success", "تم حذف حساب العضو.");
      return true;
    } catch {
      showToast("error", "تعذر الاتصال بالخادم لحذف العضو.");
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
        showToast("error", data.error || "فشل استعادة الإعدادات الافتراضية.");
        return;
      }
      setConfig(data.config);
      setSavedConfig(data.config);
      setDirtyMessageIds(new Set());
      showToast("success", "تمت استعادة الإعدادات الافتراضية بنجاح.");
    } catch {
      showToast("error", "تعذر استعادة الإعدادات الافتراضية.");
    }
  };

  const handleCreateSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSecName.trim() || !config) return;
    const id = `sec_${Date.now()}`;
    const newSec: SectionConfig = {
      id,
      name: newSecName.trim(),
      title: newSecTitle.trim() || newSecName.trim(),
      color: hexToColorNumber(newSecColor),
      enabled: true,
      thumbnail: "",
      image: "",
      defaultThumbnail: "",
      defaultImage: "",
      defaultImagesConfirmed: false
    };
    updateConfigLocal(
      (prev) => ({
        ...prev,
        sections: { ...prev.sections, [id]: newSec }
      }),
      { autoSaveImmediate: true }
    );
    setNewSecName("");
    setNewSecTitle("");
    setShowNewSectionModal(false);
    setMainTab("sections");
    setActiveSectionId(id);
    showToast("success", `تمت إضافة قسم «${newSec.name}» وحفظه تلقائياً.`);
  };

  const isAdmin = config?.currentUser?.role === "admin";

  const sectionsList = useMemo(
    () => (config ? Object.values(config.sections) : []),
    [config]
  );

  const activeSection = useMemo(() => {
    if (!config) return null;
    return config.sections[activeSectionId] || sectionsList[0] || null;
  }, [config, activeSectionId, sectionsList]);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-200 flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin mx-auto" />
          <p className="text-[12.5px] text-slate-400">جارٍ التحقق من الجلسة المحفوظة...</p>
        </div>
      </div>
    );
  }

  if (!token || !config) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        error={loginError}
        loading={loginLoading}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 pb-20 lg:pb-8">
      {/* Compact Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[#0B0F17]/90 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="text-[15px] sm:text-[17px] font-bold text-white whitespace-nowrap truncate">
            إدارة تنبيهات Valhalla
          </span>
          {config.currentUser && (
            <span
              className={`hidden sm:inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-md border shrink-0 ${
                isAdmin
                  ? "bg-amber-500/15 border-amber-500/30 text-amber-200"
                  : "bg-slate-800 border-slate-700 text-slate-300"
              }`}
            >
              {isAdmin ? <Shield className="w-3 h-3" /> : <User className="w-3 h-3" />}
              <span>{config.currentUser.name || config.currentUser.username}</span>
            </span>
          )}
        </div>

        <nav className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-slate-300">
          {(
            [
              { id: "sections", label: "الأقسام والرسائل" },
              { id: "discord", label: "قنوات ديسكورد" },
              { id: "overview", label: "الجدول والمجدول" },
              { id: "account", label: "الحساب والإعدادات" }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => guardedNavigate({ type: "tab", tab: item.id })}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                mainTab === item.id
                  ? "border-indigo-500 text-white font-semibold"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {dirtyMessageIds.size > 0 ? (
            <button
              type="button"
              onClick={handleSaveAllDirtyMessages}
              disabled={saving}
              className="min-h-[36px] px-3 sm:px-4 rounded-xl text-[11.5px] sm:text-[12.5px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving ? "جارٍ الحفظ..." : `حفظ تعديلات الرسائل (${dirtyMessageIds.size})`}
              </span>
            </button>
          ) : (
            <span className="min-h-[36px] px-3 rounded-xl text-[11.5px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-slate-900/90 text-emerald-300 border border-slate-800">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? "جارٍ الحفظ..." : "محفوظ تلقائياً"}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => guardedNavigate({ type: "refresh" })}
            disabled={refreshing}
            aria-label="تحديث البيانات"
            title="تحديث البيانات"
            className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl bg-[#121826] hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => guardedNavigate({ type: "logout" })}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl bg-[#121826] hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Toast Banner */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-16 left-3 right-3 sm:bottom-5 sm:left-5 sm:right-auto sm:max-w-md z-50 rounded-xl border px-3.5 py-2.5 shadow-xl flex items-start gap-2 text-[12px] ${
            toast.type === "success"
              ? "bg-[#0F241D] border-emerald-500/40 text-emerald-200"
              : "bg-[#261217] border-rose-500/40 text-rose-200"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            aria-label="إغلاق التنبيه"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-3.5 sm:pt-5">
        {mainTab === "sections" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Desktop Sidebar for Sections */}
            <aside className="hidden lg:block lg:col-span-3 bg-[#121826] border border-slate-800 rounded-2xl p-3 space-y-2 sticky top-18">
              <div className="flex items-center justify-between px-1.5 pb-1.5 border-b border-slate-800/80">
                <span className="text-[12.5px] font-bold text-slate-200">
                  أقسام الفعاليات ({sectionsList.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewSectionModal(true)}
                  className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>قسم جديد</span>
                </button>
              </div>

              <div className="space-y-1">
                {sectionsList.map((sec) => {
                  const isActive = activeSection?.id === sec.id;
                  const hex = colorNumberToHex(sec.color);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => guardedNavigate({ type: "section", sectionId: sec.id })}
                      className={`w-full text-right rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-[12.5px] transition-colors cursor-pointer ${
                        isActive
                          ? "bg-indigo-600/20 border border-indigo-500/40 text-white font-semibold"
                          : "border border-transparent text-slate-300 hover:bg-slate-800/60"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: hex }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{sec.name}</span>
                      </span>
                      <span
                        className={`text-[10.5px] shrink-0 ${
                          sec.enabled ? "text-emerald-400" : "text-slate-500"
                        }`}
                      >
                        {sec.enabled ? "مفعّل" : "متوقف"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Mobile Horizontal Scrollable Section Selector */}
            <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
              {sectionsList.map((sec) => {
                const isActive = activeSection?.id === sec.id;
                const hex = colorNumberToHex(sec.color);
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => guardedNavigate({ type: "section", sectionId: sec.id })}
                    className={`min-h-[38px] px-3 rounded-xl border text-[11.5px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isActive
                        ? "bg-indigo-600 border-indigo-500 text-white font-semibold"
                        : "bg-[#121826] border-slate-800 text-slate-300"
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: hex }}
                      aria-hidden="true"
                    />
                    <span>{sec.name}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowNewSectionModal(true)}
                className="min-h-[38px] px-3 rounded-xl bg-[#121826] border border-dashed border-slate-700 text-indigo-300 text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>قسم جديد</span>
              </button>
            </div>

            {/* Active Section Workspace */}
            <main className="lg:col-span-9 min-w-0">
              {activeSection && activeSection.id === "heart" ? (
                <AllianceHeartView
                  section={activeSection}
                  config={config}
                  isAdmin={isAdmin}
                  onUpdateSection={handleUpdateSection}
                  onUpdateHeart={handleUpdateHeart}
                  onTranslate={handleTranslate}
                  onManualDraw={handleManualHeartDraw}
                  onTestSend={handleTestSend}
                  drawing={drawingHeart}
                  testingSend={testingSendId === "section-top"}
                />
              ) : activeSection ? (
                <MessagesSectionView
                  section={activeSection}
                  config={config}
                  isAdmin={isAdmin}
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
              isAdmin={isAdmin}
              onUpdateProfile={handleUpdateProfile}
              onCreateUser={handleCreateUser}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onResetDefaults={handleResetDefaults}
            />
          </main>
        )}
      </div>

      {/* Mobile Bottom Thumb Navigation Bar */}
      <nav
        aria-label="التنقل الرئيسي للجوال"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#0B0F17]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-4 items-center"
      >
        {(
          [
            { id: "sections", label: "الأقسام", icon: Layers },
            { id: "discord", label: "ديسكورد", icon: Hash },
            { id: "overview", label: "الجدول", icon: CalendarClock },
            { id: "account", label: "الحساب", icon: Settings }
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mainTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => guardedNavigate({ type: "tab", tab: item.id })}
              className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? "text-indigo-400" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10.5px] font-medium leading-none">{item.label}</span>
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
          <div className="w-full max-w-lg bg-[#121826] border border-amber-500/40 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="unsaved-modal-title" className="text-[14.5px] font-bold text-slate-100">
                    تأكيد التغييرات غير المحفوظة
                  </h2>
                  <p className="text-[11.5px] text-slate-400 mt-0.5">
                    لديك تعديلات على الرسائل التالية لم يتم حفظها بعد. هل تريد حفظها قبل المتابعة؟
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إلغاء والبقاء"
                onClick={() => setPendingNav(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl bg-[#0B0F17] border border-slate-800 p-3">
              {unsavedMessageSummaries.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg bg-[#121826] border border-slate-800 p-2.5 space-y-1"
                >
                  <div className="text-[12px] font-bold text-amber-200">{item.taskName}</div>
                  <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-0.5">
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
                className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11.5px] cursor-pointer"
              >
                البقاء للتعديل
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
                className="min-h-[38px] px-3.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-[11.5px] font-semibold cursor-pointer"
              >
                عدم الحفظ (تجاهل)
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
                <span>{saving ? "جارٍ الحفظ..." : "تأكيد وحفظ التغييرات"}</span>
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
          <div className="w-full max-w-md bg-[#121826] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="new-section-title" className="text-[14.5px] font-bold text-slate-100">
                إضافة قسم فعاليات جديد
              </h2>
              <button
                type="button"
                aria-label="إغلاق نافذة القسم الجديد"
                onClick={() => setShowNewSectionModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSection} className="space-y-3">
              <div>
                <label htmlFor="modal-sec-name" className="block text-[11.5px] text-slate-300 mb-1">
                  اسم القسم
                </label>
                <input
                  id="modal-sec-name"
                  type="text"
                  required
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  placeholder="مثال: حرب التحالفات"
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="modal-sec-title" className="block text-[11.5px] text-slate-300 mb-1">
                  عنوان بطاقة Discord (اختياري)
                </label>
                <input
                  id="modal-sec-title"
                  type="text"
                  value={newSecTitle}
                  onChange={(e) => setNewSecTitle(e.target.value)}
                  placeholder="مثال: ⚔️ حرب التحالفات"
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <ColorPickerField
                label="لون البطاقة"
                valueHex={newSecColor}
                onChangeHex={setNewSecColor}
                compact
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewSectionModal(false)}
                  className="min-h-[38px] px-3 rounded-lg bg-slate-800 text-slate-300 text-[11.5px] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  إنشاء القسم
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
