import React, { useRef, useState } from "react";
import { ImagePlus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { DashboardLang } from "../types";
import { readAndCompressImageFile } from "../utils/clientHelpers";

interface ImageFieldProps {
  id: string;
  label: string;
  hint: string;
  value: string;
  fallbackDefaultValue?: string;
  onChange: (nextVal: string) => void;
  previewShape?: "square" | "wide";
  deleteLabel?: string;
  readOnly?: boolean;
  lang?: DashboardLang;
}

export const ImageField: React.FC<ImageFieldProps> = ({
  id,
  label,
  hint,
  value,
  fallbackDefaultValue = "",
  onChange,
  previewShape = "square",
  deleteLabel,
  readOnly = false,
  lang = "ar"
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const effectiveDisplay = value || fallbackDefaultValue;
  const usingAdminFallback = !value && Boolean(fallbackDefaultValue);

  const labels = {
    uploadedReady:
      lang === "en" ? "Uploaded image ready" : lang === "ru" ? "Фото загружено" : "صورة مرفوعة جاهزة",
    adminFallbackPlaceholder:
      lang === "en"
        ? "Using Admin default image"
        : lang === "ru"
        ? "Базовое фото Админа"
        : "تُستخدم الصورة الأساسية المعتمدة من الـ Admin",
    urlPlaceholder:
      lang === "en" ? "https://... or upload" : lang === "ru" ? "https://... или файл" : "https://... أو ارفع ملفاً",
    uploadBtn: lang === "en" ? "Upload" : lang === "ru" ? "Загрузить" : "رفع",
    uploadingBtn: lang === "en" ? "..." : "...",
    deleteDef: deleteLabel || (lang === "en" ? "Remove" : lang === "ru" ? "Удалить" : "حذف الصورة"),
    adminFallbackCaption:
      lang === "en"
        ? "Admin default image (auto-restored when cleared)"
        : lang === "ru"
        ? "Базовое фото Админа (вернётся при удалении)"
        : "صورة الـ Admin الأساسية المعتمدة (تظهر تلقائياً عند الحذف)",
    customActiveCaption:
      lang === "en"
        ? "Custom image active (deleting restores Admin default)"
        : lang === "ru"
        ? "Своё фото активно (при удалении вернётся фото Админа)"
        : "صورة معدّلة نشطة (عند حذفها ستعود صورة الـ Admin الأساسية)",
    readyCaption:
      lang === "en"
        ? "Ready for Discord"
        : lang === "ru"
        ? "Готово для Discord"
        : "جاهزة للإرسال إلى Discord"
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || readOnly) return;
    setUploadError(null);
    setUploading(true);
    try {
      const dataUrl = await readAndCompressImageFile(file, previewShape === "square" ? 360 : 800);
      onChange(dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[11.5px] sm:text-[12px] font-medium v-text-secondary">
          {label}
        </label>
        <span className="text-[10.5px] v-text-muted">{hint}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="text"
          dir="ltr"
          disabled={readOnly}
          readOnly={readOnly || value.startsWith("data:image/")}
          value={value.startsWith("data:image/") ? labels.uploadedReady : value}
          onChange={(e) => {
            if (!readOnly && !value.startsWith("data:image/")) {
              onChange(e.target.value);
            }
          }}
          placeholder={usingAdminFallback ? labels.adminFallbackPlaceholder : labels.urlPlaceholder}
          className="flex-1 min-w-0 min-h-[36px] v-input rounded-lg px-2.5 py-1 text-[11.5px] disabled:opacity-60"
        />

        {!readOnly && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
              aria-label={`${labels.uploadBtn} ${label}`}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              aria-label={`${labels.uploadBtn} ${label}`}
              className="min-h-[38px] px-2.5 rounded-lg v-ghost-btn text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{uploading ? labels.uploadingBtn : labels.uploadBtn}</span>
            </button>

            {value && (
              <button
                type="button"
                onClick={() => onChange("")}
                aria-label={`${labels.deleteDef} ${label}`}
                className="min-h-[38px] min-w-[38px] px-2 rounded-lg v-err-box flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}
      </div>

      {uploadError && <p className="text-[10.5px] text-rose-400">{uploadError}</p>}

      {effectiveDisplay && (
        <div className="flex items-center gap-2 pt-0.5">
          <div
            className={`rounded-md overflow-hidden v-surface-2 border v-border shrink-0 ${
              previewShape === "square" ? "w-10 h-10" : "w-20 h-10"
            }`}
          >
            <img
              src={effectiveDisplay}
              alt={label}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          {usingAdminFallback ? (
            <span className="text-[10.5px] truncate flex items-center gap-1" style={{ color: "var(--warn-text)" }}>
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>{labels.adminFallbackCaption}</span>
            </span>
          ) : (
            <span className="text-[10.5px] v-text-muted truncate flex items-center gap-1">
              <ImagePlus className="w-3 h-3 text-emerald-500 shrink-0" />
              <span>{fallbackDefaultValue ? labels.customActiveCaption : labels.readyCaption}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
