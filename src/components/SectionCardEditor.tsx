import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users
} from "lucide-react";
import { createTranslator } from "../i18n";
import { DashboardLang, SectionConfig } from "../types";
import {
  colorNumberToHex,
  extractDominantHexFromImage,
  getLocalizedSectionNameClient,
  getLocalizedSectionTitleClient,
  hexToColorNumber
} from "../utils/clientHelpers";
import { getDefaultSectionIcon } from "../utils/permissions";
import { ColorPickerField } from "./ColorPickerField";
import { DiscordEmbedPreview } from "./DiscordEmbedPreview";
import { ImageField } from "./ImageField";
import { SECTION_ICON_OPTIONS, SectionEmblemIcon } from "./RankAndSectionIcons";

interface SectionCardEditorProps {
  section: SectionConfig;
  lang: DashboardLang;
  isPrimaryAdmin: boolean;
  canEdit: boolean;
  hasGlobalTranslationKey?: boolean;
  supervisorsNames?: string[];
  deleteVerdict: { allowed: boolean; reason: string | null };
  onRequestDeleteSection?: () => void;
  previewTitle?: string;
  previewText: string;
  previewColor?: number;
  previewFooter?: string;
  previewThumbnail?: string;
  previewImage?: string;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onTestSend: () => Promise<void>;
  testingSend: boolean;
}

export const SectionCardEditor: React.FC<SectionCardEditorProps> = ({
  section,
  lang,
  isPrimaryAdmin,
  canEdit,
  hasGlobalTranslationKey = false,
  supervisorsNames = [],
  deleteVerdict,
  onRequestDeleteSection,
  previewTitle,
  previewText,
  previewColor,
  previewFooter,
  previewThumbnail,
  previewImage,
  onUpdateSection,
  onTestSend,
  testingSend
}) => {
  const t = createTranslator(lang);
  const [collapsed, setCollapsed] = useState(false);
  const [showAdminDefaults, setShowAdminDefaults] = useState(false);
  const [showSectionApiKey, setShowSectionApiKey] = useState(false);
  const [draftApiKey, setDraftApiKey] = useState(section.translationApiKey || "");
  const [autoMatchedColor, setAutoMatchedColor] = useState(false);
  const hexColor = colorNumberToHex(previewColor ?? section.color);

  useEffect(() => {
    setDraftApiKey(section.translationApiKey || "");
  }, [section.id, section.translationApiKey]);

  const handleImageWithAutoColor = async (field: "thumbnail" | "image", nextVal: string) => {
    if (!canEdit) return;
    const patch: Partial<SectionConfig> = { [field]: nextVal };
    const effectiveImg =
      nextVal || (field === "thumbnail" ? section.defaultThumbnail : section.defaultImage) || "";
    if (effectiveImg) {
      const extracted = await extractDominantHexFromImage(effectiveImg);
      if (extracted) {
        patch.color = hexToColorNumber(extracted);
        setAutoMatchedColor(true);
      }
    }
    onUpdateSection(patch);
  };

  const handleConfirmAdminDefaults = () => {
    if (!isPrimaryAdmin) return;
    onUpdateSection({
      defaultThumbnail: section.thumbnail || section.defaultThumbnail || "",
      defaultImage: section.image || section.defaultImage || "",
      defaultImagesConfirmed: true
    });
  };

  const secIcon = getDefaultSectionIcon(section);
  const localizedSecName = getLocalizedSectionNameClient(section, lang);
  const localizedSecTitle = getLocalizedSectionTitleClient(section, lang);
  const defaultFooter = ["valhalla", ...supervisorsNames].join(" • ");

  return (
    <section
      aria-label={`${t("sectionStudioTitle")} — ${localizedSecName}`}
      className="v-surface border v-border rounded-2xl p-2.5 sm:p-4 lg:sticky lg:top-16 lg:z-20 shadow-lg space-y-2.5"
      style={{ borderInlineStartWidth: "4px", borderInlineStartColor: hexColor }}
    >
      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${hexColor}22`, color: hexColor }}
            aria-hidden="true"
          >
            <SectionEmblemIcon icon={secIcon} className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[12.5px] sm:text-[14.5px] font-bold v-text-primary truncate">
              {t("sectionStudioTitle")} — {localizedSecName}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] sm:text-[10.5px] v-text-muted">
              <span className="truncate">{t("sectionStudioHint")}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3 shrink-0" />
                <span>
                  {t("supervisorsLabel")}{" "}
                  {supervisorsNames.length > 0 ? supervisorsNames.join("، ") : t("noSupervisorsAssigned")}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={section.enabled}
            disabled={!canEdit}
            onClick={() => canEdit && onUpdateSection({ enabled: !section.enabled })}
            className={`min-h-[30px] sm:min-h-[34px] px-2 sm:px-3 rounded-lg text-[10.5px] sm:text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              section.enabled ? "v-ok-box" : "v-ghost-btn"
            }`}
          >
            {section.enabled ? t("sectionEnabledToggle") : t("sectionDisabledToggle")}
          </button>

          {onRequestDeleteSection && (
            <button
              type="button"
              disabled={!deleteVerdict.allowed}
              title={deleteVerdict.reason || t("deleteSection")}
              aria-label={t("deleteSection")}
              onClick={() => deleteVerdict.allowed && onRequestDeleteSection()}
              className={`min-h-[30px] sm:min-h-[34px] px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors ${
                deleteVerdict.allowed
                  ? "v-err-box cursor-pointer hover:opacity-90"
                  : "v-ghost-btn opacity-45 cursor-not-allowed"
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("deleteSection")}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? t("show") : t("collapse")}
            className="min-h-[30px] min-w-[30px] sm:min-h-[34px] sm:min-w-[34px] px-2 rounded-lg v-ghost-btn flex items-center gap-1 text-[10.5px] sm:text-[11px] cursor-pointer"
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            <span className="hidden sm:inline">{collapsed ? t("show") : t("collapse")}</span>
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="rounded-xl v-warn-box px-3 py-2 flex items-center gap-2 text-[11.5px]">
          <Lock className="w-4 h-4 shrink-0" />
          <span>{t("readOnlySectionBanner")}</span>
        </div>
      )}

      {!collapsed && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 pt-1 items-start">
          {/* Controls Column */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor={`sec-name-${section.id}`}
                  className="block text-[11px] font-medium v-text-secondary mb-1"
                >
                  {t("sectionListNameLabel")}
                </label>
                <input
                  id={`sec-name-${section.id}`}
                  type="text"
                  disabled={!canEdit}
                  value={section.name}
                  onChange={(e) => onUpdateSection({ name: e.target.value })}
                  className="w-full min-h-[36px] v-input rounded-lg px-2.5 py-1 text-[12px] disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor={`sec-title-${section.id}`}
                  className="block text-[11px] font-medium v-text-secondary mb-1"
                >
                  {t("sectionDiscordTitleLabel")}
                </label>
                <input
                  id={`sec-title-${section.id}`}
                  type="text"
                  disabled={!canEdit}
                  value={section.title}
                  onChange={(e) => onUpdateSection({ title: e.target.value })}
                  className="w-full min-h-[36px] v-input rounded-lg px-2.5 py-1 text-[12px] disabled:opacity-60"
                />
              </div>
            </div>

            <ColorPickerField
              id={`sec-color-${section.id}`}
              label={t("cardAccentColorLabel")}
              valueHex={colorNumberToHex(section.color)}
              autoMatchedHint={autoMatchedColor}
              disabled={!canEdit}
              lang={lang}
              compact
              onChangeHex={(hex) => {
                setAutoMatchedColor(false);
                onUpdateSection({ color: hexToColorNumber(hex) });
              }}
            />

            {canEdit && (
              <div>
                <span className="block text-[10.5px] font-medium v-text-secondary mb-1">
                  {t("sectionIconLabel")}
                </span>
                <div className="max-h-[112px] overflow-y-auto p-1.5 rounded-xl border v-border v-surface-2 flex flex-wrap gap-1">
                  {SECTION_ICON_OPTIONS.map((ic) => {
                    const active = secIcon === ic;
                    return (
                      <button
                        key={ic}
                        type="button"
                        title={ic}
                        aria-label={ic}
                        onClick={() => onUpdateSection({ icon: ic })}
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                          active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                        }`}
                      >
                        <SectionEmblemIcon icon={ic} className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 pt-0.5">
              <ImageField
                id={`sec-thumb-${section.id}`}
                label={t("thumbLabel")}
                hint={t("thumbHint")}
                value={section.thumbnail || ""}
                fallbackDefaultValue={section.defaultThumbnail || ""}
                onChange={(val) => handleImageWithAutoColor("thumbnail", val)}
                previewShape="square"
                readOnly={!canEdit}
                lang={lang}
              />
              <ImageField
                id={`sec-img-${section.id}`}
                label={t("wideImgLabel")}
                hint={t("wideImgHint")}
                value={section.image || ""}
                fallbackDefaultValue={section.defaultImage || ""}
                onChange={(val) => handleImageWithAutoColor("image", val)}
                previewShape="wide"
                readOnly={!canEdit}
                lang={lang}
              />
            </div>

            {/* Per-Section Supervisor Translation API Key (falls back to Admin's global key) */}
            {canEdit && (
              <div className="rounded-xl v-surface-2 border v-border p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`sec-api-key-${section.id}`}
                    className="text-[11px] font-semibold v-text-primary flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" style={{ color: "var(--accent-text)" }} />
                    <span>{t("sectionApiKeyTitle")}</span>
                  </label>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${
                      section.translationApiKey?.trim()
                        ? "v-ok-box"
                        : hasGlobalTranslationKey
                        ? "v-accent-soft"
                        : "v-warn-box"
                    }`}
                  >
                    {section.translationApiKey?.trim()
                      ? t("sectionApiKeyHintActive")
                      : hasGlobalTranslationKey
                      ? t("sectionApiStatusGlobal")
                      : t("sectionApiStatusMissing")}
                  </span>
                </div>

                <div className="relative">
                  <input
                    id={`sec-api-key-${section.id}`}
                    type={showSectionApiKey ? "text" : "password"}
                    dir="ltr"
                    value={draftApiKey}
                    onChange={(e) => setDraftApiKey(e.target.value)}
                    placeholder={t("sectionApiKeyPlaceholder")}
                    className="w-full min-h-[34px] v-input rounded-lg pl-8 pr-2.5 py-1 text-[11.5px] font-mono"
                  />
                  <button
                    type="button"
                    aria-label={showSectionApiKey ? t("hide") : t("show")}
                    onClick={() => setShowSectionApiKey((s) => !s)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 v-text-muted hover:opacity-80 cursor-pointer"
                  >
                    {showSectionApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!draftApiKey.trim()}
                    onClick={() => onUpdateSection({ translationApiKey: draftApiKey.trim() })}
                    className="min-h-[30px] px-2.5 rounded-lg v-accent-btn disabled:opacity-45 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t("sectionApiActivateBtn")}</span>
                  </button>

                  {(section.translationApiKey?.trim() || draftApiKey.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftApiKey("");
                        onUpdateSection({ translationApiKey: "" });
                      }}
                      className="min-h-[30px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] font-medium cursor-pointer"
                    >
                      {t("sectionApiUseGlobalBtn")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Primary Admin Confirmed Default Images Controls */}
            {isPrimaryAdmin ? (
              <div className="rounded-xl v-surface-2 border v-border p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--warn-text)" }}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t("adminDefaultsTitle")}</span>
                    {section.defaultImagesConfirmed && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleConfirmAdminDefaults}
                      className="min-h-[28px] px-2.5 rounded-lg v-warn-box text-[10.5px] font-semibold cursor-pointer"
                    >
                      {t("confirmAdminDefaults")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAdminDefaults((v) => !v)}
                      className="min-h-[28px] px-2 rounded-lg v-ghost-btn text-[10.5px] cursor-pointer"
                    >
                      {showAdminDefaults ? t("hide") : t("editDefaults")}
                    </button>
                  </div>
                </div>

                {showAdminDefaults && (
                  <div className="grid grid-cols-1 gap-2 pt-1 border-t v-border">
                    <ImageField
                      id={`sec-def-thumb-${section.id}`}
                      label={t("defaultThumbAdmin")}
                      hint={t("defaultFallbackHint")}
                      value={section.defaultThumbnail || ""}
                      onChange={(val) =>
                        onUpdateSection({
                          defaultThumbnail: val,
                          defaultImagesConfirmed: Boolean(val || section.defaultImage)
                        })
                      }
                      previewShape="square"
                      lang={lang}
                    />
                    <ImageField
                      id={`sec-def-img-${section.id}`}
                      label={t("defaultBannerAdmin")}
                      hint={t("defaultFallbackHint")}
                      value={section.defaultImage || ""}
                      onChange={(val) =>
                        onUpdateSection({
                          defaultImage: val,
                          defaultImagesConfirmed: Boolean(section.defaultThumbnail || val)
                        })
                      }
                      previewShape="wide"
                      lang={lang}
                    />
                  </div>
                )}
              </div>
            ) : (
              (section.defaultThumbnail || section.defaultImage) && (
                <div className="rounded-xl v-surface-2 border v-border px-3 py-2 flex items-center gap-2 text-[10.5px]" style={{ color: "var(--warn-text)" }}>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("adminDefaultsNote")}</span>
                </div>
              )
            )}
          </div>

          {/* Live Preview Column (Authentic Discord Dark Embed Surface) */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold v-text-secondary flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--accent-text)" }} />
                <span>{t("livePreviewTitle")}</span>
              </span>

              <button
                type="button"
                onClick={onTestSend}
                disabled={testingSend || !canEdit}
                className="min-h-[34px] px-3 rounded-lg v-accent-btn disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingSend ? t("sending") : t("testSendDiscord")}</span>
              </button>
            </div>

            <DiscordEmbedPreview
              lang={lang}
              title={previewTitle || localizedSecTitle}
              description={previewText}
              color={previewColor ?? section.color}
              thumbnail={previewThumbnail || section.thumbnail || section.defaultThumbnail}
              image={previewImage || section.image || section.defaultImage}
              footerText={previewFooter || defaultFooter}
            />
          </div>
        </div>
      )}
    </section>
  );
};
