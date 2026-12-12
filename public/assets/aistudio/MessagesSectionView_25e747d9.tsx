import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  Plus,
  Search,
  Send,
  Trash2,
  X
} from "lucide-react";
import { AppConfig, GollionMessage, SectionConfig, WeeklyMessage } from "../types";
import {
  DAY_NAMES_AR,
  DAY_SHORT_AR,
  formatOffsetToRiyadh,
  getClientGollionCycle
} from "../utils/clientHelpers";
import { ImageField } from "./ImageField";
import { SectionCardEditor } from "./SectionCardEditor";

interface MessagesSectionViewProps {
  section: SectionConfig;
  config: AppConfig;
  onUpdateSection: (sectionId: string, patch: Partial<SectionConfig>) => void;
  onUpdateConfig: (updater: (prev: AppConfig) => AppConfig) => void;
  onTestSend: (payload: {
    sectionId: string;
    taskId?: string;
    title: string;
    text: string;
    color: number;
    thumbnail: string;
    image: string;
    footerText: string;
  }) => Promise<void>;
  testingSendId: string | null;
}

export const MessagesSectionView: React.FC<MessagesSectionViewProps> = ({
  section,
  config,
  onUpdateSection,
  onUpdateConfig,
  onTestSend,
  testingSendId
}) => {
  const isGollion = section.id === "gollion";

  const sectionMessages = useMemo(() => {
    if (isGollion) {
      return config.gollionMessages.filter((m) => m.channel === "gollion");
    }
    return config.weeklyMessages.filter((m) => m.channel === section.id);
  }, [config.gollionMessages, config.weeklyMessages, isGollion, section.id]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [dayFilter, setDayFilter] = useState<number | "all">("all");
  const [showAddForm, setShowAddForm] = useState(false);

  // New message draft state
  const [newTaskName, setNewTaskName] = useState("");
  const [newText, setNewText] = useState("");
  const [newDays, setNewDays] = useState<number[]>([1]);
  const [newTimes, setNewTimes] = useState<string[]>(["09:00"]);
  const [newOffset, setNewOffset] = useState<number>(60);
  const [newTimeInput, setNewTimeInput] = useState("12:00");

  // Edit time input helper per message
  const [editTimeInput, setEditTimeInput] = useState<Record<string, string>>({});

  const filteredMessages = useMemo(() => {
    return sectionMessages.filter((m) => {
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
        if (!matchName && !matchText) return false;
      }
      return true;
    });
  }, [sectionMessages, statusFilter, dayFilter, isGollion, searchQuery]);

  const activePreviewMessage = useMemo(() => {
    const found = sectionMessages.find((m) => m.id === (expandedId || selectedId));
    return found || sectionMessages[0] || null;
  }, [sectionMessages, expandedId, selectedId]);

  const gollionCycle = useMemo(
    () => getClientGollionCycle(config.gollionStart),
    [config.gollionStart]
  );

  const handleUpdateWeeklyMsg = (id: string, patch: Partial<WeeklyMessage>) => {
    onUpdateConfig((prev) => ({
      ...prev,
      weeklyMessages: prev.weeklyMessages.map((m) => (m.id === id ? { ...m, ...patch } : m))
    }));
  };

  const handleUpdateGollionMsg = (id: string, patch: Partial<GollionMessage>) => {
    onUpdateConfig((prev) => ({
      ...prev,
      gollionMessages: prev.gollionMessages.map((m) => (m.id === id ? { ...m, ...patch } : m))
    }));
  };

  const handleDeleteMessage = (id: string) => {
    if (isGollion) {
      onUpdateConfig((prev) => ({
        ...prev,
        gollionMessages: prev.gollionMessages.filter((m) => m.id !== id)
      }));
    } else {
      onUpdateConfig((prev) => ({
        ...prev,
        weeklyMessages: prev.weeklyMessages.filter((m) => m.id !== id)
      }));
    }
    if (expandedId === id) setExpandedId(null);
    if (selectedId === id) setSelectedId(null);
  };

  const handleCreateMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim() || !newText.trim()) return;

    const newId = `${isGollion ? "g" : "m"}_${Date.now()}`;
    if (isGollion) {
      const msg: GollionMessage = {
        id: newId,
        taskName: newTaskName.trim(),
        enabled: true,
        offset: Math.max(0, Math.min(2879, Number(newOffset) || 0)),
        channel: "gollion",
        thumbnail: "",
        image: "",
        text: newText.trim()
      };
      onUpdateConfig((prev) => ({
        ...prev,
        gollionMessages: [...prev.gollionMessages, msg]
      }));
    } else {
      const msg: WeeklyMessage = {
        id: newId,
        taskName: newTaskName.trim(),
        enabled: true,
        days: newDays.length > 0 ? [...newDays].sort((a, b) => a - b) : [1],
        times: newTimes.length > 0 ? [...newTimes] : ["09:00"],
        channel: section.id,
        thumbnail: "",
        image: "",
        text: newText.trim()
      };
      onUpdateConfig((prev) => ({
        ...prev,
        weeklyMessages: [...prev.weeklyMessages, msg]
      }));
    }

    setNewTaskName("");
    setNewText("");
    setShowAddForm(false);
    setSelectedId(newId);
    setExpandedId(newId);
  };

  const allSectionOptions = Object.values(config.sections);

  return (
    <div className="space-y-4">
      {/* Pinned Top Section Discord Card Studio — Fixed at top, never moves while scrolling/editing */}
      <SectionCardEditor
        section={section}
        previewTitle={section.title || section.name}
        previewText={
          activePreviewMessage?.text ||
          `رسالة تجريبية لقسم ${section.name}. أضف رسالة أو اختر مهمة من القائمة بالأسفل لمعاينتها مباشرة.`
        }
        previewFooter={activePreviewMessage?.taskName || section.name}
        previewThumbnail={activePreviewMessage?.thumbnail || section.thumbnail}
        previewImage={activePreviewMessage?.image || section.image}
        onUpdateSection={(patch) => onUpdateSection(section.id, patch)}
        testingSend={testingSendId === "section-top"}
        onTestSend={() =>
          onTestSend({
            sectionId: section.id,
            taskId: activePreviewMessage?.id,
            title: section.title || section.name,
            text:
              activePreviewMessage?.text ||
              `اختبار بطاقة Discord لقسم ${section.name}`,
            color: section.color,
            thumbnail: activePreviewMessage?.thumbnail || section.thumbnail || "",
            image: activePreviewMessage?.image || section.image || "",
            footerText: activePreviewMessage?.taskName || section.name
          })
        }
      />

      {/* Gollion 48h Cycle Anchor Box */}
      {isGollion && (
        <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] sm:text-[14.5px] font-bold text-slate-100">
                إعداد دورة فخ الغوليون (كل 48 ساعة / 2880 دقيقة)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                تُحسب جميع إزاحات رسائل الغوليون وقرعة قلب التحالف بالدقائق انطلاقاً من وقت بداية الدورة بتوقيت الرياض (GMT+3).
              </p>
            </div>
            {gollionCycle && gollionCycle.started && (
              <div className="text-[11px] font-mono text-amber-300 tabular-nums">
                الدورة الحالية #{gollionCycle.cycleIndex + 1} · الدقيقة {gollionCycle.cycleMinute} / 2880
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label
                htmlFor="gollion-start-iso"
                className="block text-[11.5px] font-medium text-slate-300 mb-1"
              >
                نقطة بداية الدورة (ISO بتوقيت +03:00)
              </label>
              <input
                id="gollion-start-iso"
                type="text"
                dir="ltr"
                value={config.gollionStart}
                onChange={(e) =>
                  onUpdateConfig((prev) => ({ ...prev, gollionStart: e.target.value }))
                }
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="text-[11px] text-slate-400 leading-relaxed">
              مثال: إزاحة <span className="font-mono text-slate-200">0</span> = 06:00 ص ·{" "}
              <span className="font-mono text-slate-200">880</span> = 20:40 م ·{" "}
              <span className="font-mono text-slate-200">900</span> = 21:00 م (البداية).
            </div>
          </div>
        </div>
      )}

      {/* Messages Toolbar & Filters */}
      <div className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              رسائل ومهام {section.name}
            </h3>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              ({filteredMessages.length} من {sectionMessages.length})
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="min-h-[38px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] sm:text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showAddForm ? "إغلاق النموذج" : "إضافة مهمة / رسالة"}</span>
          </button>
        </div>

        {/* Add New Message Form */}
        {showAddForm && (
          <form
            onSubmit={handleCreateMessage}
            className="rounded-xl bg-[#0B0F17] border border-indigo-500/30 p-3.5 space-y-3"
          >
            <div className="text-[12.5px] font-bold text-indigo-300">
              إضافة رسالة جديدة إلى {section.name}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-msg-name" className="block text-[11.5px] text-slate-300 mb-1">
                  اسم المهمة / التنبيه
                </label>
                <input
                  id="new-msg-name"
                  type="text"
                  required
                  value={newTaskName}
                  onChange={(e) => setNewTaskName(e.target.value)}
                  placeholder="مثال: قوة التحدي — ترقية البطل"
                  className="w-full min-h-[38px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {isGollion ? (
                <div>
                  <label htmlFor="new-msg-offset" className="block text-[11.5px] text-slate-300 mb-1">
                    الإزاحة بالدقائق (0 - 2879) ·{" "}
                    <span className="font-mono text-amber-300">
                      {formatOffsetToRiyadh(config.gollionStart, newOffset).label}
                    </span>
                  </label>
                  <input
                    id="new-msg-offset"
                    type="number"
                    min={0}
                    max={2879}
                    value={newOffset}
                    onChange={(e) => setNewOffset(Number(e.target.value))}
                    className="w-full min-h-[38px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              ) : (
                <div>
                  <span className="block text-[11.5px] text-slate-300 mb-1">الأوقات (GMT+3)</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {newTimes.map((t, i) => (
                      <span
                        key={`${t}-${i}`}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-800 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-200"
                      >
                        {t}
                        {newTimes.length > 1 && (
                          <button
                            type="button"
                            aria-label={`حذف الوقت ${t}`}
                            onClick={() => setNewTimes(newTimes.filter((_, idx) => idx !== i))}
                            className="text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                    <input
                      type="time"
                      aria-label="إضافة وقت جديد"
                      value={newTimeInput}
                      onChange={(e) => setNewTimeInput(e.target.value)}
                      className="min-h-[34px] bg-[#121826] border border-slate-700 rounded-lg px-2 text-[11px] font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newTimeInput && !newTimes.includes(newTimeInput)) {
                          setNewTimes([...newTimes, newTimeInput]);
                        }
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                    >
                      + وقت
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!isGollion && (
              <div>
                <span className="block text-[11.5px] text-slate-300 mb-1.5">أيام الإرسال</span>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                    const active = newDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setNewDays((prev) =>
                            prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
                          )
                        }
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                          active
                            ? "bg-indigo-600 border-indigo-500 text-white"
                            : "bg-[#121826] border-slate-700 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {DAY_NAMES_AR[d]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="new-msg-text" className="block text-[11.5px] text-slate-300 mb-1">
                نص الرسالة
              </label>
              <textarea
                id="new-msg-text"
                rows={4}
                required
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="اكتب محتوى رسالة Discord هنا..."
                className="w-full bg-[#121826] border border-slate-700 rounded-lg p-2.5 text-[12px] text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[38px] px-3 rounded-lg bg-slate-800 text-slate-300 text-[11.5px] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                إضافة المهمة
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter Bar */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم المهمة أو نص الرسالة..."
              aria-label="بحث في رسائل القسم"
              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-xl pr-8 pl-3 py-1.5 text-[11.5px] sm:text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded-xl p-1 shrink-0">
              {(
                [
                  { id: "all", label: "الكل" },
                  { id: "enabled", label: "المفعّلة" },
                  { id: "disabled", label: "المتوقفة" }
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    statusFilter === item.id
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {!isGollion && (
              <div className="flex items-center gap-1 bg-[#0B0F17] border border-slate-800 rounded-xl px-2 min-h-[38px] shrink-0">
                <Filter className="w-3.5 h-3.5 text-slate-500" />
                <select
                  aria-label="تصفية حسب اليوم"
                  value={String(dayFilter)}
                  onChange={(e) =>
                    setDayFilter(e.target.value === "all" ? "all" : Number(e.target.value))
                  }
                  className="bg-transparent text-[11.5px] text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[#121826]">
                    كل الأيام
                  </option>
                  {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                    <option key={d} value={d} className="bg-[#121826]">
                      {DAY_NAMES_AR[d]}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Messages List */}
        {filteredMessages.length === 0 ? (
          <div className="rounded-xl bg-[#0B0F17] border border-slate-800/80 p-6 text-center space-y-2">
            <p className="text-[12.5px] text-slate-400">
              لا توجد رسائل مطابقة للبحث أو التصفية في هذا القسم.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setDayFilter("all");
              }}
              className="min-h-[36px] px-3 rounded-lg bg-slate-800 text-slate-200 text-[11.5px] cursor-pointer"
            >
              إعادة ضبط التصفية
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredMessages.map((msg) => {
              const isExpanded = expandedId === msg.id;
              const isSelected = (expandedId || selectedId) === msg.id;
              const gm = isGollion ? (msg as GollionMessage) : null;
              const wm = !isGollion ? (msg as WeeklyMessage) : null;
              const offsetInfo = gm ? formatOffsetToRiyadh(config.gollionStart, gm.offset) : null;

              return (
                <article
                  key={msg.id}
                  className={`rounded-xl border transition-colors ${
                    isSelected
                      ? "bg-[#161E31] border-indigo-500/45"
                      : "bg-[#0E1420] border-slate-800/90 hover:border-slate-700"
                  }`}
                >
                  {/* Collapsed Row Header */}
                  <div className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div
                      className="min-w-0 flex-1 space-y-1"
                      onClick={() => setSelectedId(msg.id)}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[12.5px] sm:text-[13.5px] font-semibold truncate ${
                            msg.enabled ? "text-slate-100" : "text-slate-500 line-through"
                          }`}
                        >
                          {msg.taskName}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] sm:text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-indigo-300">
                          <Clock className="w-3 h-3" />
                          {gm && offsetInfo
                            ? `إزاحة ${gm.offset} د (${offsetInfo.label})`
                            : wm
                            ? `${wm.days.map((d) => DAY_SHORT_AR[d]).join("، ")} · ${wm.times.join("، ")}`
                            : ""}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[260px] sm:max-w-[420px] text-slate-400">
                          {msg.text.split("\n")[0]}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={msg.enabled}
                        aria-label={`تبديل حالة ${msg.taskName}`}
                        onClick={() =>
                          isGollion
                            ? handleUpdateGollionMsg(msg.id, { enabled: !msg.enabled })
                            : handleUpdateWeeklyMsg(msg.id, { enabled: !msg.enabled })
                        }
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                          msg.enabled
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        {msg.enabled ? "مفعّلة" : "متوقفة"}
                      </button>

                      <button
                        type="button"
                        aria-label={`اختبار إرسال ${msg.taskName}`}
                        disabled={testingSendId === msg.id}
                        onClick={() =>
                          onTestSend({
                            sectionId: section.id,
                            taskId: msg.id,
                            title: section.title || section.name,
                            text: msg.text,
                            color: section.color,
                            thumbnail: msg.thumbnail || section.thumbnail || "",
                            image: msg.image || section.image || "",
                            footerText: msg.taskName
                          })
                        }
                        className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Send className="w-3 h-3" />
                        <span className="hidden sm:inline">
                          {testingSendId === msg.id ? "..." : "اختبار"}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`تعديل ${msg.taskName}`}
                        onClick={() => {
                          setSelectedId(msg.id);
                          setExpandedId(isExpanded ? null : msg.id);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <span>{isExpanded ? "إغلاق" : "تعديل"}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded Message Editor */}
                  {isExpanded && (
                    <div className="px-3 pb-3.5 pt-2.5 border-t border-slate-800/80 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`edit-name-${msg.id}`}
                            className="block text-[11px] text-slate-300 mb-1"
                          >
                            عنوان المهمة
                          </label>
                          <input
                            id={`edit-name-${msg.id}`}
                            type="text"
                            value={msg.taskName}
                            onChange={(e) =>
                              isGollion
                                ? handleUpdateGollionMsg(msg.id, { taskName: e.target.value })
                                : handleUpdateWeeklyMsg(msg.id, { taskName: e.target.value })
                            }
                            className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        {!isGollion && (
                          <div>
                            <label
                              htmlFor={`edit-sec-${msg.id}`}
                              className="block text-[11px] text-slate-300 mb-1"
                            >
                              القسم المخصص
                            </label>
                            <select
                              id={`edit-sec-${msg.id}`}
                              value={msg.channel}
                              onChange={(e) =>
                                handleUpdateWeeklyMsg(msg.id, { channel: e.target.value })
                              }
                              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                            >
                              {allSectionOptions
                                .filter((s) => s.id !== "gollion" && s.id !== "heart")
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}

                        {gm && (
                          <div>
                            <label
                              htmlFor={`edit-offset-${msg.id}`}
                              className="block text-[11px] text-slate-300 mb-1"
                            >
                              الإزاحة بالدقائق من بداية الغوليون ·{" "}
                              <span className="text-amber-300 font-mono">{offsetInfo?.label}</span>
                            </label>
                            <input
                              id={`edit-offset-${msg.id}`}
                              type="number"
                              min={0}
                              max={2879}
                              value={gm.offset}
                              onChange={(e) =>
                                handleUpdateGollionMsg(msg.id, {
                                  offset: Math.max(0, Math.min(2879, Number(e.target.value) || 0))
                                })
                              }
                              className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        )}
                      </div>

                      {wm && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <span className="block text-[11px] text-slate-300 mb-1.5">أيام الإرسال</span>
                            <div className="flex flex-wrap gap-1">
                              {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                                const active = wm.days.includes(d);
                                return (
                                  <button
                                    key={d}
                                    type="button"
                                    onClick={() => {
                                      const nextDays = active
                                        ? wm.days.filter((x) => x !== d)
                                        : [...wm.days, d].sort((a, b) => a - b);
                                      if (nextDays.length > 0) {
                                        handleUpdateWeeklyMsg(msg.id, { days: nextDays });
                                      }
                                    }}
                                    className={`min-h-[32px] px-2 rounded-lg text-[10.5px] font-medium border cursor-pointer ${
                                      active
                                        ? "bg-indigo-600 border-indigo-500 text-white"
                                        : "bg-[#0B0F17] border-slate-700 text-slate-400"
                                    }`}
                                  >
                                    {DAY_SHORT_AR[d]}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            <span className="block text-[11px] text-slate-300 mb-1.5">
                              الأوقات بتوقيت الرياض (GMT+3)
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {wm.times.map((t, idx) => (
                                <span
                                  key={`${t}-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0B0F17] border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-200"
                                >
                                  {t}
                                  {wm.times.length > 1 && (
                                    <button
                                      type="button"
                                      aria-label={`إزالة الوقت ${t}`}
                                      onClick={() =>
                                        handleUpdateWeeklyMsg(msg.id, {
                                          times: wm.times.filter((_, i) => i !== idx)
                                        })
                                      }
                                      className="text-slate-400 hover:text-rose-400 cursor-pointer"
                                    >
                                      ×
                                    </button>
                                  )}
                                </span>
                              ))}
                              <input
                                type="time"
                                aria-label={`إضافة وقت لـ ${msg.taskName}`}
                                value={editTimeInput[msg.id] || "12:00"}
                                onChange={(e) =>
                                  setEditTimeInput((prev) => ({
                                    ...prev,
                                    [msg.id]: e.target.value
                                  }))
                                }
                                className="min-h-[32px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2 text-[11px] font-mono text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextT = editTimeInput[msg.id] || "12:00";
                                  if (!wm.times.includes(nextT)) {
                                    handleUpdateWeeklyMsg(msg.id, {
                                      times: [...wm.times, nextT].sort()
                                    });
                                  }
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                              >
                                + وقت
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor={`edit-text-${msg.id}`}
                          className="block text-[11px] text-slate-300 mb-1"
                        >
                          نص الرسالة (يتحدث مباشرة في المعاينة بالأعلى)
                        </label>
                        <textarea
                          id={`edit-text-${msg.id}`}
                          rows={4}
                          value={msg.text}
                          onChange={(e) =>
                            isGollion
                              ? handleUpdateGollionMsg(msg.id, { text: e.target.value })
                              : handleUpdateWeeklyMsg(msg.id, { text: e.target.value })
                          }
                          className="w-full bg-[#0B0F17] border border-slate-700 rounded-lg p-2.5 text-[12px] text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-500"
                        />
                      </div>

                      {/* Optional Per-Message Image Overrides */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <ImageField
                          id={`msg-thumb-${msg.id}`}
                          label="تخصيص Thumbnail للمهمة (اختياري)"
                          hint="يترك فارغاً لاستخدام صورة القسم"
                          value={msg.thumbnail || ""}
                          onChange={(val) =>
                            isGollion
                              ? handleUpdateGollionMsg(msg.id, { thumbnail: val })
                              : handleUpdateWeeklyMsg(msg.id, { thumbnail: val })
                          }
                          previewShape="square"
                        />
                        <ImageField
                          id={`msg-img-${msg.id}`}
                          label="تخصيص Image للمهمة (اختياري)"
                          hint="يترك فارغاً لاستخدام صورة القسم"
                          value={msg.image || ""}
                          onChange={(val) =>
                            isGollion
                              ? handleUpdateGollionMsg(msg.id, { image: val })
                              : handleUpdateWeeklyMsg(msg.id, { image: val })
                          }
                          previewShape="wide"
                        />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف الرسالة</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] cursor-pointer"
                        >
                          طي التفاصيل
                        </button>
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
