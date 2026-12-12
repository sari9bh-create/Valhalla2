import React, { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Hash, Plus, Save, Send, Trash2 } from "lucide-react";
import { AppConfig, ChannelConfig } from "../types";

interface ChannelDraft {
  name: string;
  webhook: string;
  sectionId: string;
  taskId: string;
}

interface DiscordChannelsViewProps {
  config: AppConfig;
  onUpdateChannels: (nextChannels: ChannelConfig[]) => void;
  onTestChannel: (ch: ChannelConfig) => Promise<void>;
  testingChannelId: string | null;
}

export const DiscordChannelsView: React.FC<DiscordChannelsViewProps> = ({
  config,
  onUpdateChannels,
  onTestChannel,
  testingChannelId
}) => {
  const [name, setName] = useState("");
  const [webhook, setWebhook] = useState("");
  const [sectionId, setSectionId] = useState("arcadia");
  const [taskId, setTaskId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<Record<string, ChannelDraft>>({});
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  const sectionsList = useMemo(() => Object.values(config.sections), [config.sections]);

  const getTasksForSection = (secId: string) => {
    if (secId === "gollion") {
      return config.gollionMessages.map((m) => ({ id: m.id, name: m.taskName }));
    }
    return config.weeklyMessages
      .filter((m) => m.channel === secId)
      .map((m) => ({ id: m.id, name: m.taskName }));
  };

  const validateWebhookInput = (raw: string): string | null => {
    const clean = raw.trim();
    if (!clean) return "يرجى إدخال رابط الـ Webhook.";
    try {
      const u = new URL(clean);
      const allowed = new Set([
        "discord.com",
        "discordapp.com",
        "canary.discord.com",
        "ptb.discord.com"
      ]);
      if (u.protocol !== "https:" || !allowed.has(u.hostname.toLowerCase())) {
        return "يجب أن يكون الرابط رابط Discord Webhook رسمياً يبدأ بـ https://discord.com/api/webhooks/";
      }
      if (!u.pathname.startsWith("/api/webhooks/") || u.pathname.split("/").filter(Boolean).length < 4) {
        return "رابط الـ Webhook غير مكتمل؛ انسخ الرابط كاملاً من Discord.";
      }
      return null;
    } catch {
      return "صيغة رابط الـ Webhook غير صالحة.";
    }
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError("يرجى إدخال اسم القناة.");
      return;
    }
    const webhookErr = validateWebhookInput(webhook);
    if (webhookErr) {
      setFormError(webhookErr);
      return;
    }

    const newChannel: ChannelConfig = {
      id: `ch_${Date.now()}`,
      name: name.trim(),
      webhook: webhook.trim(),
      sectionId,
      taskId,
      enabled: true
    };
    onUpdateChannels([newChannel, ...config.channels]);
    setName("");
    setWebhook("");
    setTaskId("");
  };

  const handleUpdateOne = (id: string, patch: Partial<ChannelConfig>) => {
    onUpdateChannels(
      config.channels.map((ch) => (ch.id === id ? { ...ch, ...patch } : ch))
    );
  };

  const openEditorForChannel = (ch: ChannelConfig) => {
    if (expandedId === ch.id) {
      setExpandedId(null);
      return;
    }
    setEditDrafts((prev) => ({
      ...prev,
      [ch.id]: {
        name: ch.name,
        webhook: ch.webhook,
        sectionId: ch.sectionId,
        taskId: ch.taskId || ""
      }
    }));
    setEditErrors((prev) => {
      const copy = { ...prev };
      delete copy[ch.id];
      return copy;
    });
    setExpandedId(ch.id);
  };

  const updateDraftField = (id: string, patch: Partial<ChannelDraft>) => {
    setEditDrafts((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, ...patch } };
    });
    setEditErrors((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleSaveChannelDraft = (ch: ChannelConfig) => {
    const draft = editDrafts[ch.id];
    if (!draft) return;
    const cleanName = draft.name.trim();
    const cleanWebhook = draft.webhook.trim();
    if (!cleanName) {
      setEditErrors((prev) => ({ ...prev, [ch.id]: "يرجى إدخال اسم القناة." }));
      return;
    }
    const webhookErr = validateWebhookInput(cleanWebhook);
    if (webhookErr) {
      setEditErrors((prev) => ({ ...prev, [ch.id]: webhookErr }));
      return;
    }

    handleUpdateOne(ch.id, {
      name: cleanName,
      webhook: cleanWebhook,
      sectionId: draft.sectionId,
      taskId: draft.taskId
    });
    setEditDrafts((prev) => ({
      ...prev,
      [ch.id]: { ...draft, name: cleanName, webhook: cleanWebhook }
    }));
    setSavedNoticeId(ch.id);
    window.setTimeout(() => {
      setSavedNoticeId((cur) => (cur === ch.id ? null : cur));
    }, 3000);
  };

  const handleDeleteOne = (id: string) => {
    onUpdateChannels(config.channels.filter((ch) => ch.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  return (
    <div className="space-y-4">
      {/* Add New Discord Channel Card */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3.5">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-800/80">
          <Plus className="w-4 h-4 text-indigo-400" />
          <div>
            <h2 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              إضافة قناة Discord جديدة
            </h2>
            <p className="text-[10.5px] sm:text-[11px] text-slate-400">
              اربط أي قناة عبر رابط الـ Webhook ووجّه إليها رسائل فعالية كاملة أو مهمة محددة تلقائياً.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddChannel} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-ch-name" className="block text-[11.5px] text-slate-300 mb-1">
                اسم القناة
              </label>
              <input
                id="new-ch-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: قناة تنبيهات الغزو الأركادي"
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="new-ch-webhook" className="block text-[11.5px] text-slate-300 mb-1">
                رابط Discord Webhook
              </label>
              <input
                id="new-ch-webhook"
                type="url"
                dir="ltr"
                required
                value={webhook}
                onChange={(e) => setWebhook(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-ch-sec" className="block text-[11.5px] text-slate-300 mb-1">
                الفعالية / القسم المخصص
              </label>
              <select
                id="new-ch-sec"
                value={sectionId}
                onChange={(e) => {
                  setSectionId(e.target.value);
                  setTaskId("");
                }}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {sectionsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="new-ch-task" className="block text-[11.5px] text-slate-300 mb-1">
                تخصيص لمهمة محددة (اختياري)
              </label>
              <select
                id="new-ch-task"
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                <option value="">جميع رسائل القسم المحدد</option>
                {getTasksForSection(sectionId).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {formError && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-300">
              {formError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة القناة</span>
            </button>
          </div>
        </form>
      </section>

      {/* Channels List */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Hash className="w-4 h-4 text-indigo-400" />
            <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              القنوات المربوطة ({config.channels.length})
            </h3>
          </div>
        </div>

        {config.channels.length === 0 ? (
          <div className="rounded-xl bg-[#0B0F17] border border-slate-800 p-6 text-center text-[12px] text-slate-400">
            لا توجد قنوات مضافة حالياً. أضف قناة Discord من النموذج أعلاه.
          </div>
        ) : (
          <div className="space-y-2.5">
            {config.channels.map((ch) => {
              const isExpanded = expandedId === ch.id;
              const draft = editDrafts[ch.id];
              const effectiveSectionId = draft ? draft.sectionId : ch.sectionId;
              const sec = config.sections[ch.sectionId];
              const sectionTasks = getTasksForSection(effectiveSectionId);
              const specificTask = ch.taskId
                ? getTasksForSection(ch.sectionId).find((t) => t.id === ch.taskId)?.name
                : null;
              const hasDraftChanges = Boolean(
                draft &&
                  (draft.name.trim() !== ch.name ||
                    draft.webhook.trim() !== ch.webhook ||
                    draft.sectionId !== ch.sectionId ||
                    (draft.taskId || "") !== (ch.taskId || ""))
              );
              const draftErr = editErrors[ch.id];

              return (
                <article
                  key={ch.id}
                  className={`rounded-xl bg-[#0E1420] border p-3 sm:p-3.5 space-y-3 ${
                    hasDraftChanges ? "border-amber-500/50" : "border-slate-800/90"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[12.5px] sm:text-[13.5px] font-semibold truncate ${
                            ch.enabled ? "text-slate-100" : "text-slate-500 line-through"
                          }`}
                        >
                          # {ch.name}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] sm:text-[11px] text-slate-400">
                        <span className="text-indigo-300">{sec?.name || ch.sectionId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{specificTask ? `مهمة: ${specificTask}` : "كل رسائل القسم"}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono truncate max-w-[190px] sm:max-w-[300px]" dir="ltr">
                          {ch.webhook}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={ch.enabled}
                        aria-label={`تبديل حالة قناة ${ch.name}`}
                        onClick={() => handleUpdateOne(ch.id, { enabled: !ch.enabled })}
                        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
                          ch.enabled
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        {ch.enabled ? "مفعّلة" : "متوقفة"}
                      </button>

                      <button
                        type="button"
                        disabled={testingChannelId === ch.id}
                        onClick={() =>
                          onTestChannel(
                            draft
                              ? {
                                  ...ch,
                                  name: draft.name.trim() || ch.name,
                                  webhook: draft.webhook.trim(),
                                  sectionId: draft.sectionId,
                                  taskId: draft.taskId
                                }
                              : ch
                          )
                        }
                        aria-label={`اختبار إرسال إلى قناة ${ch.name}`}
                        className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>{testingChannelId === ch.id ? "..." : "اختبار"}</span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`تعديل قناة ${ch.name}`}
                        onClick={() => openEditorForChannel(ch)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-[11px] flex items-center gap-1 cursor-pointer"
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

                  {isExpanded && draft && (
                    <div className="pt-2.5 border-t border-slate-800/80 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`ch-name-${ch.id}`}
                            className="block text-[11px] text-slate-300 mb-1"
                          >
                            اسم القناة
                          </label>
                          <input
                            id={`ch-name-${ch.id}`}
                            type="text"
                            value={draft.name}
                            onChange={(e) => updateDraftField(ch.id, { name: e.target.value })}
                            className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`ch-webhook-${ch.id}`}
                            className="block text-[11px] text-slate-300 mb-1"
                          >
                            رابط Webhook
                          </label>
                          <input
                            id={`ch-webhook-${ch.id}`}
                            type="url"
                            dir="ltr"
                            value={draft.webhook}
                            onChange={(e) => updateDraftField(ch.id, { webhook: e.target.value })}
                            className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`ch-sec-${ch.id}`}
                            className="block text-[11px] text-slate-300 mb-1"
                          >
                            الحدث / القسم المخصص
                          </label>
                          <select
                            id={`ch-sec-${ch.id}`}
                            value={draft.sectionId}
                            onChange={(e) =>
                              updateDraftField(ch.id, { sectionId: e.target.value, taskId: "" })
                            }
                            className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                          >
                            {sectionsList.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor={`ch-task-${ch.id}`}
                            className="block text-[11px] text-slate-300 mb-1"
                          >
                            مهمة محددة (اختياري)
                          </label>
                          <select
                            id={`ch-task-${ch.id}`}
                            value={draft.taskId}
                            onChange={(e) => updateDraftField(ch.id, { taskId: e.target.value })}
                            className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                          >
                            <option value="">جميع رسائل القسم</option>
                            {sectionTasks.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {draftErr && (
                        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-300">
                          {draftErr}
                        </div>
                      )}

                      {savedNoticeId === ch.id && !hasDraftChanges && (
                        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 text-[11px] text-emerald-300 flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5" />
                          <span>تم حفظ رابط القناة وتحديثاتها في قاعدة البيانات.</span>
                        </div>
                      )}

                      <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(ch.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف القناة</span>
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveChannelDraft(ch)}
                            className={`min-h-[34px] px-3.5 rounded-lg text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                              hasDraftChanges
                                ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                                : "bg-indigo-600 hover:bg-indigo-500 text-white"
                            }`}
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>حفظ القناة</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setExpandedId(null)}
                            className="min-h-[34px] px-3 rounded-lg bg-slate-800 text-slate-200 text-[11px] cursor-pointer"
                          >
                            إغلاق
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
      </section>
    </div>
  );
};
