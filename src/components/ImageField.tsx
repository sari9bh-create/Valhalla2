import React, { useRef, useState } from "react";
import { ImagePlus, ShieldCheck, Trash2, Upload } from "lucide-react";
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
}

export const ImageField: React.FC<ImageFieldProps> = ({
  id,
  label,
  hint,
  value,
  fallbackDefaultValue = "",
  onChange,
  previewShape = "square",
  deleteLabel = "حذف الصورة",
  readOnly = false
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const effectiveDisplay = value || fallbackDefaultValue;
  const usingAdminFallback = !value && Boolean(fallbackDefaultValue);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const dataUrl = await readAndCompressImageFile(file, previewShape === "square" ? 360 : 800);
      onChange(dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "فشل رفع الصورة.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[11.5px] sm:text-[12px] font-medium text-slate-200">
          {label}
        </label>
        <span className="text-[10.5px] text-slate-400">{hint}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="text"
          dir="ltr"
          readOnly={readOnly || value.startsWith("data:image/")}
          value={value.startsWith("data:image/") ? "صورة مرفوعة جاهزة" : value}
          onChange={(e) => {
            if (!readOnly && !value.startsWith("data:image/")) {
              onChange(e.target.value);
            }
          }}
          placeholder={usingAdminFallback ? "تُستخدم الصورة الأساسية المعتمدة من الـ Admin" : "https://... أو ارفع ملفاً"}
          className="flex-1 min-w-0 min-h-[36px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
        />

        {!readOnly && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
              aria-label={`رفع ${label}`}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title="رفع صورة من الجهاز"
              aria-label={`رفع ملف ${label}`}
              className="min-h-[38px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{uploading ? "جارٍ الرفع..." : "رفع"}</span>
            </button>

            {value && (
              <button
                type="button"
                onClick={() => onChange("")}
                title={fallbackDefaultValue ? "حذف الصورة والعودة للصورة الأساسية" : deleteLabel}
                aria-label={`${deleteLabel} ${label}`}
                className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-colors"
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
            className={`rounded-md overflow-hidden bg-[#0B0F17] border border-slate-800 shrink-0 ${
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
            <span className="text-[10.5px] text-amber-300 truncate flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>صورة الـ Admin الأساسية المعتمدة (تظهر تلقائياً عند الحذف)</span>
            </span>
          ) : (
            <span className="text-[10.5px] text-slate-400 truncate flex items-center gap-1">
              <ImagePlus className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>
                {fallbackDefaultValue
                  ? "صورة معدّلة نشطة (عند حذفها ستعود صورة الـ Admin الأساسية)"
                  : "جاهزة للإرسال إلى Discord"}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
