import React, { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Hash, Lock, Plus, Save, Send, Trash2 } from "lucide-react";
import { createTranslator } from "../i18n";
import { AppConfig, ChannelConfig, DashboardLang } from "../types";
import {
  colorNumberToHex,
  getLocalizedChannelNameClient,
  getLocalizedMessageTitleClient,
  getLocalizedSectionNameClient
} from "../utils/clientHelpers";
import {
  canManageSectionClient,
  getDefaultSectionIcon,
  hasFullAccessClient,
  isSiteAdminClient
} from "../utils/permissions";
import { SectionEmblemIcon } from "./RankAndSectionIcons";

interface ChannelDraft {
  name: string;
  webhook: string;
  sectionId: string;
  taskId: string;
}

interface DiscordChannelsViewProps {
  config: AppConfig;
  lang: DashboardLang;
  onUpdateChannels: (nextChannels: ChannelConfig[]) => void;
  onTestChannel: (ch: ChannelConfig) => Promise<void>;
  testingChannelId: string | null;
}

export const DiscordChannelsView: React.FC<DiscordChannelsViewProps> = ({
  config,
  lang,
  onUpdateChannels,
  onTestChannel,
  testingChannelId
}) => {
  const t = createTranslator(lang);
  const allSectionsList = useMemo(() => Object.values(config.sections), [config.sections]);
  const manageableSections = useMemo(
    () =>
      allSectionsList.filter((s) => canManageSectionClient(config.currentUser, s, s.id)),
    [allSectionsList, config.currentUser]
  );

  const canAddAnyChannel =
    isSiteAdminClient(config.currentUser) ||
    hasFullAccessClient(config.currentUser) ||
    manageableSections.length > 0;

  const [name, setName] = useState("");
  const [webhook, setWebhook] = useState("");
  const [sectionId, setSectionId] = useState(() => manageableSections[0]?.id || "");
  const [taskId, setTaskId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<Record<string, ChannelDraft>>({});
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  const effectiveAddSectionId =
    sectionId === ""
      ? ""
      : manageableSections.find((s) => s.id === sectionId)?.id || "";

  const getTasksForSection = (secId: string) => {
    if (!secId) return [];
    if (secId === "gollion") {
      return config.gollionMessages.map((m) => ({
        id: m.id,
        name: getLocalizedMessageTitleClient(m, lang)
      }));
    }
    return config.weeklyMessages
      .filter((m) => m.channel === secId)
      .map((m) => ({ id: m.id, name: getLocalizedMessageTitleClient(m, lang) }));
  };

  const validateWebhookInput = (raw: string): string | null => {
    const clean = raw.trim();
    if (!clean) return t("webhookUrlReqErr");
    try {
      const u = new URL(clean);
      const allowed = new Set([
        "discord.com",
        "discordapp.com",
        "canary.discord.com",
        "ptb.discord.com"
      ]);
      if (u.protocol !== "https:" || !allowed.has(u.hostname.toLowerCase())) {
        return t("webhookUrlOfficialErr");
      }
      if (!u.pathname.startsWith("/api/webhooks/") || u.pathname.split("/").filter(Boolean).length < 4) {
        return t("webhookUrlIncompleteErr");
      }
      return null;
    } catch {
      return t("webhookUrlFormatErr");
    }
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!canAddAnyChannel) {
      setFormError(t("readOnlySectionBanner"));
      return;
    }
    if (!name.trim()) {
      setFormError(t("channelNameReqErr"));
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
      sectionId: effectiveAddSectionId,
      taskId: effectiveAddSectionId ? taskId : "",
      enabled: true,
      createdBy: config.currentUser?.id || ""
    };
    onUpdateChannels([newChannel, ...config.channels]);
    setName("");
    setWebhook("");
    setTaskId("");
  };

  const handleUpdateOne = (id: string, patch: Partial<ChannelConfig>) => {
    onUpdateChannels(config.channels.map((ch) => (ch.id === id ? { ...ch, ...patch } : ch)));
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
        sectionId: ch.sectionId || "",
        taskId: ch.sectionId ? ch.taskId || "" : ""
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
      setEditErrors((prev) => ({ ...prev, [ch.id]: t("channelNameReqErr") }));
      return;
    }
    const webhookErr = validateWebhookInput(cleanWebhook);
    if (webhookErr) {
      setEditErrors((prev) => ({ ...prev, [ch.id]: webhookErr }));
      return;
    }

    const cleanSectionId = draft.sectionId || "";
    const cleanTaskId = cleanSectionId ? draft.taskId : "";

    handleUpdateOne(ch.id, {
      name: cleanName,
      webhook: cleanWebhook,
      sectionId: cleanSectionId,
      taskId: cleanTaskId
    });
    setEditDrafts((prev) => ({
      ...prev,
      [ch.id]: {
        ...draft,
        name: cleanName,
        webhook: cleanWebhook,
        sectionId: cleanSectionId,
        taskId: cleanTaskId
      }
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

  const isManagerOfStandalone = (ch: ChannelConfig) =>
    isSiteAdminClient(config.currentUser) ||
    hasFullAccessClient(config.currentUser) ||
    (Boolean(ch.createdBy) && ch.createdBy === config.currentUser?.id);

  return (
    <div className="space-y-3 sm:space-y-4">
      <section className="v-surface border v-border rounded-2xl p-2.5 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 pb-2 border-b v-border">
          <Plus className="w-4 h-4" style={{ color: "var(--accent-text)" }} />
          <div>
            <h2 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
              {t("addDiscordChannel")}
            </h2>
            <p className="text-[10px] sm:text-[11px] v-text-muted">{t("addDiscordChannelDesc")}</p>
          </div>
        </div>

        {!canAddAnyChannel ? (
          <div className="rounded-xl v-warn-box px-3 py-2.5 flex items-center gap-2 text-[12px]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{t("zeroPermBadge")}</span>
          </div>
        ) : (
          <form onSubmit={handleAddChannel} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-ch-name" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("channelNameLabel")}
                </label>
                <input
                  id="new-ch-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                />
              </div>

              <div>
                <label htmlFor="new-ch-webhook" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("webhookLabel")}
                </label>
                <input
                  id="new-ch-webhook"
                  type="url"
                  dir="ltr"
                  required
                  value={webhook}
                  onChange={(e) => setWebhook(e.target.value)}
                  placeholder="https://discord.com/api/webhooks/..."
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-ch-sec" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("targetSectionOptionalLabel")}
                </label>
                <select
                  id="new-ch-sec"
                  value={effectiveAddSectionId}
                  onChange={(e) => {
                    setSectionId(e.target.value);
                    setTaskId("");
                  }}
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                >
                  <option value="">{t("noSectionStandalone")}</option>
                  {manageableSections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {getLocalizedSectionNameClient(s, lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-ch-task" className="block text-[11.5px] v-text-secondary mb-1">
                  {t("targetTaskLabel")}
                </label>
                <select
                  id="new-ch-task"
                  disabled={!effectiveAddSectionId}
                  value={effectiveAddSectionId ? taskId : ""}
                  onChange={(e) => setTaskId(e.target.value)}
                  className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-55"
                >
                  <option value="">
                    {effectiveAddSectionId ? t("allSectionTasks") : t("noSectionBadge")}
                  </option>
                  {getTasksForSection(effectiveAddSectionId).map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {effectiveAddSectionId === "" && (
              <div className="rounded-xl v-surface-2 border v-border px-3 py-2 text-[11px] v-text-secondary">
                {t("standaloneChannelNotice")}
              </div>
            )}

            {formError && (
              <div className="rounded-lg v-err-box px-3 py-2 text-[11.5px]">{formError}</div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl v-accent-btn text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{t("addChannelBtn")}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="v-surface border v-border rounded-2xl p-2.5 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Hash className="w-4 h-4" style={{ color: "var(--accent-text)" }} />
            <h3 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
              {t("linkedChannelsTitle")} ({config.channels.length})
            </h3>
          </div>
        </div>

        {config.channels.length === 0 ? (
          <div className="rounded-xl v-surface-2 border v-border p-5 text-center text-[11.5px] v-text-muted">
            {t("noChannelsYet")}
          </div>
        ) : (
          <div className="space-y-2">
            {config.channels.map((ch) => {
              const hasSection = Boolean(ch.sectionId);
              const sec = hasSection ? config.sections[ch.sectionId] : undefined;
              const secHex = sec ? colorNumberToHex(sec.color) : "#94A3B8";
              const secIcon = sec ? getDefaultSectionIcon(sec) : "bell";
              const canManageCh = hasSection
                ? canManageSectionClient(config.currentUser, sec, ch.sectionId)
                : isManagerOfStandalone(ch);
              const isExpanded = expandedId === ch.id;
              const draft = editDrafts[ch.id];
              const effectiveSectionId = draft ? draft.sectionId : ch.sectionId;
              const sectionTasks = getTasksForSection(effectiveSectionId);
              const specificTask =
                hasSection && ch.taskId
                  ? getTasksForSection(ch.sectionId).find((tk) => tk.id === ch.taskId)?.name
                  : null;
              const hasDraftChanges = Boolean(
                draft &&
                  (draft.name.trim() !== ch.name ||
                    draft.webhook.trim() !== ch.webhook ||
                    (draft.sectionId || "") !== (ch.sectionId || "") ||
                    (draft.taskId || "") !== (ch.taskId || ""))
              );
              const draftErr = editErrors[ch.id];

              return (
                <article
                  key={ch.id}
                  className={`rounded-xl v-surface-2 border p-2.5 sm:p-3.5 space-y-2.5 ${
                    hasDraftChanges ? "border-amber-500/50" : "v-border"
                  }`}
                  style={{ borderInlineStartWidth: "3px", borderInlineStartColor: secHex }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${secHex}22`, color: secHex }}
                        >
                          <SectionEmblemIcon icon={secIcon} className="w-3 h-3" />
                        </span>
                        <span
                          className={`text-[12px] sm:text-[13.5px] font-semibold truncate ${
                            ch.enabled ? "v-text-primary" : "v-text-muted line-through"
                          }`}
                        >
                          # {getLocalizedChannelNameClient(ch, lang)}
                        </span>
                        {!canManageCh && <Lock className="w-3.5 h-3.5 v-text-muted shrink-0" />}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] v-text-muted">
                        <span style={{ color: secHex, fontWeight: 600 }}>
                          {sec ? getLocalizedSectionNameClient(sec, lang) : hasSection ? ch.sectionId : t("noSectionBadge")}
                        </span>
                        {hasSection && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{specificTask ? specificTask : t("allTasksShort")}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono truncate max-w-[175px] sm:max-w-[300px]" dir="ltr">
                          {ch.webhook}
                        </span>
                      </div>
                    </div>

                    {canManageCh && (
                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={ch.enabled}
                          aria-label={getLocalizedChannelNameClient(ch, lang)}
                          onClick={() => handleUpdateOne(ch.id, { enabled: !ch.enabled })}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                            ch.enabled ? "v-ok-box" : "v-ghost-btn"
                          }`}
                        >
                          {ch.enabled ? t("msgEnabled") : t("msgDisabled")}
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
                                    taskId: draft.sectionId ? draft.taskId : ""
                                  }
                                : ch
                            )
                          }
                          aria-label={`${t("testShort")} ${getLocalizedChannelNameClient(ch, lang)}`}
                          className="min-h-[34px] px-2.5 rounded-lg v-ghost-btn text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>{testingChannelId === ch.id ? "..." : t("testShort")}</span>
                        </button>

                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-label={`${t("edit")} ${getLocalizedChannelNameClient(ch, lang)}`}
                          onClick={() => openEditorForChannel(ch)}
                          className="min-h-[34px] px-2.5 rounded-lg v-accent-soft text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <span>{isExpanded ? t("close") : t("edit")}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {isExpanded && draft && canManageCh && (
                    <div className="pt-2.5 border-t v-border space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor={`ch-name-${ch.id}`} className="block text-[11px] v-text-secondary mb-1">
                            {t("channelNameLabel")}
                          </label>
                          <input
                            id={`ch-name-${ch.id}`}
                            type="text"
                            value={draft.name}
                            onChange={(e) => updateDraftField(ch.id, { name: e.target.value })}
                            className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                          />
                        </div>

                        <div>
                          <label htmlFor={`ch-webhook-${ch.id}`} className="block text-[11px] v-text-secondary mb-1">
                            {t("webhookLabel")}
                          </label>
                          <input
                            id={`ch-webhook-${ch.id}`}
                            type="url"
                            dir="ltr"
                            value={draft.webhook}
                            onChange={(e) => updateDraftField(ch.id, { webhook: e.target.value })}
                            className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] font-mono"
                          />
                        </div>

                        <div>
                          <label htmlFor={`ch-sec-${ch.id}`} className="block text-[11px] v-text-secondary mb-1">
                            {t("targetSectionOptionalLabel")}
                          </label>
                          <select
                            id={`ch-sec-${ch.id}`}
                            value={draft.sectionId}
                            onChange={(e) =>
                              updateDraftField(ch.id, { sectionId: e.target.value, taskId: "" })
                            }
                            className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
                          >
                            <option value="">{t("noSectionStandalone")}</option>
                            {manageableSections.map((s) => (
                              <option key={s.id} value={s.id}>
                                {getLocalizedSectionNameClient(s, lang)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor={`ch-task-${ch.id}`} className="block text-[11px] v-text-secondary mb-1">
                            {t("targetTaskLabel")}
                          </label>
                          <select
                            id={`ch-task-${ch.id}`}
                            disabled={!draft.sectionId}
                            value={draft.sectionId ? draft.taskId : ""}
                            onChange={(e) => updateDraftField(ch.id, { taskId: e.target.value })}
                            className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px] disabled:opacity-55"
                          >
                            <option value="">
                              {draft.sectionId ? t("allSectionTasks") : t("noSectionBadge")}
                            </option>
                            {sectionTasks.map((tk) => (
                              <option key={tk.id} value={tk.id}>
                                {tk.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {draftErr && (
                        <div className="rounded-lg v-err-box px-3 py-2 text-[11.5px]">{draftErr}</div>
                      )}

                      {savedNoticeId === ch.id && !hasDraftChanges && (
                        <div className="rounded-lg v-ok-box px-3 py-1.5 text-[11px] flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5" />
                          <span>{t("autoSaved")}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(ch.id)}
                          className="min-h-[34px] px-3 rounded-lg v-err-box text-[11px] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t("deleteChannel")}</span>
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveChannelDraft(ch)}
                            className={`min-h-[34px] px-3.5 rounded-lg text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                              hasDraftChanges
                                ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                                : "v-accent-btn"
                            }`}
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{t("saveChannel")}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setExpandedId(null)}
                            className="min-h-[34px] px-3 rounded-lg v-ghost-btn text-[11px] cursor-pointer"
                          >
                            {t("close")}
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
