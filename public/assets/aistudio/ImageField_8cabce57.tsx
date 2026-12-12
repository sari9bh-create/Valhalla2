import React, { useRef, useState } from "react";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { readAndCompressImageFile } from "../utils/clientHelpers";

interface ImageFieldProps {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (nextVal: string) => void;
  previewShape?: "square" | "wide";
}

export const ImageField: React.FC<ImageFieldProps> = ({
  id,
  label,
  hint,
  value,
  onChange,
  previewShape = "square"
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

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
          readOnly={value.startsWith("data:image/")}
          value={value.startsWith("data:image/") ? "صورة مرفوعة جاهزة" : value}
          onChange={(e) => {
            if (!value.startsWith("data:image/")) {
              onChange(e.target.value);
            }
          }}
          placeholder="https://... أو ارفع ملفاً"
          className="flex-1 min-w-0 min-h-[36px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1 text-[11.5px] text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
        />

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
            title="مسح الصورة"
            aria-label={`مسح ${label}`}
            className="min-h-[38px] min-w-[38px] rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {uploadError && (
        <p className="text-[10.5px] text-rose-400">{uploadError}</p>
      )}

      {value && (
        <div className="flex items-center gap-2 pt-0.5">
          <div
            className={`rounded-md overflow-hidden bg-[#0B0F17] border border-slate-800 shrink-0 ${
              previewShape === "square" ? "w-10 h-10" : "w-20 h-10"
            }`}
          >
            <img
              src={value}
              alt={label}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-[10.5px] text-slate-400 truncate flex items-center gap-1">
            <ImagePlus className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>جاهزة للإرسال والمشاركة عبر جميع رسائل القسم</span>
          </span>
        </div>
      )}
    </div>
  );
};
