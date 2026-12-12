import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Hash,
  Layers,
  LogOut,
  Plus,
  Save,
  Settings,
  X,
  AlertCircle
} from "lucide-react";
import { AccountSettingsView } from "./components/AccountSettingsView";
import { AllianceHeartView } from "./components/AllianceHeartView";
import { DiscordChannelsView } from "./components/DiscordChannelsView";
import { LoginScreen } from "./components/LoginScreen";
import { MessagesSectionView } from "./components/MessagesSectionView";
import { ScheduleOverviewView } from "./components/ScheduleOverviewView";
import {
  AllianceHeartConfig,
  AppConfig,
  ChannelConfig,
  CronResponse,
  SectionConfig
} from "./types";
import { COLOR_PRESETS, colorNumberToHex, hexToColorNumber } from "./utils/clientHelpers";

type MainTab = "sections" | "discord" | "overview" | "account";

interface ToastState {
  type: "success" | "error";
  message: string;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [storageMode, setStorageMode] = useState<string>("local");
  const [dirty, setDirty] = useState(false);

  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [drawingHeart, setDrawingHeart] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [lastCronResult, setLastCronResult] = useState<CronResponse | null>(null);
  const [testingSendId, setTestingSendId] = useState<string | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);

  const [mainTab, setMainTab] = useState<MainTab>("sections");
  const [activeSectionId, setActiveSectionId] = useState<string>("arcadia");
  const [toast, setToast] = useState<ToastState | null>(null);

  // Add New Section Modal
  const [showNewSectionModal, setShowNewSectionModal] = useState(false);
  const [newSecName, setNewSecName] = useState("");
  const [newSecTitle, setNewSecTitle] = useState("");
  const [newSecColor, setNewSecColor] = useState(COLOR_PRESETS[0]);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const handleLogin = async (username: string, password: string) => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", username, password })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLoginError(data.error || "فشل تسجيل الدخول.");
        return;
      }
      setToken(data.token);
      setConfig(data.config);
      setStorageMode(data.storageMode || "local");
      setDirty(false);
    } catch {
      setLoginError("تعذر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setConfig(null);
    setDirty(false);
    setLoginError(null);
  };

  const updateConfigLocal = (updater: (prev: AppConfig) => AppConfig) => {
    setConfig((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
    setDirty(true);
  };

  const persistConfig = async (targetConfig: AppConfig, silentSuccess = false) => {
    if (!token) return false;
    setSaving(true);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: "save_config", config: targetConfig })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "تعذر حفظ الإعدادات.");
        return false;
      }
      setConfig(data.config);
      setStorageMode(data.storageMode || storageMode);
      setDirty(false);
      if (!silentSuccess) {
        showToast("success", "تم حفظ جميع التغييرات في قاعدة البيانات بنجاح.");
      }
      return true;
    } catch {
      showToast("error", "حدث خطأ أثناء الاتصال بقاعدة البيانات.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = async () => {
    if (!config) return;
    await persistConfig(config);
  };

  const handleUpdateSection = (sectionId: string, patch: Partial<SectionConfig>) => {
    updateConfigLocal((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [sectionId]: {
          ...prev.sections[sectionId],
          ...patch
        }
      }
    }));
  };

  const handleUpdateHeart = (patch: Partial<AllianceHeartConfig>) => {
    updateConfigLocal((prev) => ({
      ...prev,
      allianceHeart: {
        ...prev.allianceHeart,
        ...patch
      }
    }));
  };

  const handleUpdateChannels = (nextChannels: ChannelConfig[]) => {
    updateConfigLocal((prev) => ({
      ...prev,
      channels: nextChannels
    }));
  };

  const handleTestSend = async (payload: {
    sectionId: string;
    taskId?: string;
    title: string;
    text: string;
    color: number;
    thumbnail: string;
    image: string;
    footerText: string;
  }) => {
    if (!token || !config) return;
    const key = payload.taskId || "section-top";
    setTestingSendId(key);
    try {
      if (dirty) {
        await persistConfig(config, true);
      }
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: "test_send", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "فشل إرسال الرسالة التجريبية إلى Discord.");
        return;
      }
      showToast("success", "تم إرسال بطاقة Discord التجريبية بنجاح.");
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
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          action: "test_send",
          webhookUrl: ch.webhook,
          title: sec?.title || ch.name,
          text: `✅ اختبار اتصال قناة «${ch.name}»\nتم ربط هذه القناة بنجاح بحدث: ${sec?.name || ch.sectionId}`,
          color: sec?.color ?? 0x5865f2,
          thumbnail: sec?.thumbnail || "",
          image: sec?.image || "",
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
      if (dirty) {
        const savedOk = await persistConfig(config, true);
        if (!savedOk) return;
      }
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: "draw_heart", sendToDiscord })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "تعذر تنفيذ السحب.");
        return;
      }
      setConfig(data.config);
      setDirty(false);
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
      if (dirty) {
        await persistConfig(config, true);
      }
      const res = await fetch("/api/cron", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      const data: CronResponse = await res.json();
      setLastCronResult(data);
      if (data.config) {
        setConfig(data.config);
        setDirty(false);
      }
      if (data.errorCount > 0) {
        showToast("error", `اكتمل الفحص مع ${data.errorCount} أخطاء في إرسال Discord.`);
      } else if (data.sentCount > 0) {
        showToast("success", `تم إرسال ${data.sentCount} تنبيهات مستحقة بنجاح.`);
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

  const handleUpdateCredentials = async (payload: {
    currentPassword: string;
    newUsername: string;
    newPassword: string;
  }) => {
    if (!token) return false;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: "update_credentials", ...payload })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "فشل تحديث بيانات الدخول.");
        return false;
      }
      setToken(data.token);
      setConfig(data.config);
      showToast("success", "تم تحديث اسم المستخدم وكلمة المرور بنجاح.");
      return true;
    } catch {
      showToast("error", "تعذر الاتصال بالخادم لتحديث بيانات الدخول.");
      return false;
    }
  };

  const handleResetDefaults = async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: "reset_defaults" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast("error", data.error || "فشل استعادة الإعدادات الافتراضية.");
        return;
      }
      setConfig(data.config);
      setDirty(false);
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
      image: ""
    };
    updateConfigLocal((prev) => ({
      ...prev,
      sections: { ...prev.sections, [id]: newSec }
    }));
    setNewSecName("");
    setNewSecTitle("");
    setShowNewSectionModal(false);
    setMainTab("sections");
    setActiveSectionId(id);
    showToast("success", `تمت إضافة قسم «${newSec.name}». اضغط حفظ التغييرات لتثبيته في القاعدة.`);
  };

  const sectionsList = useMemo(
    () => (config ? Object.values(config.sections) : []),
    [config]
  );

  const activeSection = useMemo(() => {
    if (!config) return null;
    return config.sections[activeSectionId] || sectionsList[0] || null;
  }, [config, activeSectionId, sectionsList]);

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
      {/* Compact Top Bar (<= 56px) */}
      <header className="sticky top-0 z-30 h-14 bg-[#0B0F17]/90 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="text-[15px] sm:text-[17px] font-bold text-white whitespace-nowrap truncate">
            إدارة تنبيهات التحالف
          </span>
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
              onClick={() => setMainTab(item.id)}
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
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className={`min-h-[36px] px-3 sm:px-4 rounded-xl text-[11.5px] sm:text-[12.5px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              dirty
                ? "bg-indigo-600 hover:bg-indigo-500 text-white"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {saving ? "جارٍ الحفظ..." : dirty ? "حفظ التغييرات *" : "محفوظ"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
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
                      onClick={() => setActiveSectionId(sec.id)}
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
                    onClick={() => setActiveSectionId(sec.id)}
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
                  onUpdateSection={handleUpdateSection}
                  onUpdateHeart={handleUpdateHeart}
                  onManualDraw={handleManualHeartDraw}
                  onTestSend={handleTestSend}
                  drawing={drawingHeart}
                  testingSend={testingSendId === "section-top"}
                />
              ) : activeSection ? (
                <MessagesSectionView
                  section={activeSection}
                  config={config}
                  onUpdateSection={handleUpdateSection}
                  onUpdateConfig={updateConfigLocal}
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
              config={config}
              onUpdateCredentials={handleUpdateCredentials}
              onResetDefaults={handleResetDefaults}
            />
          </main>
        )}
      </div>

      {/* Mobile Bottom Thumb Navigation Bar (56px, total sticky <= 15% viewport) */}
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
              onClick={() => setMainTab(item.id)}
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

              <div>
                <span className="block text-[11.5px] text-slate-300 mb-1.5">لون البطاقة</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="لون القسم الجديد"
                    value={newSecColor}
                    onChange={(e) => setNewSecColor(e.target.value)}
                    className="w-10 h-9 rounded-lg bg-[#0B0F17] border border-slate-700 p-0.5 cursor-pointer"
                  />
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`اختيار لون ${c}`}
                      onClick={() => setNewSecColor(c)}
                      className={`w-6 h-6 rounded-md border cursor-pointer ${
                        newSecColor === c ? "border-white scale-110" : "border-white/20"
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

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
