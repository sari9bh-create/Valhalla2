import React, { useState, useEffect } from "react";
import { ImageOff } from "lucide-react";
import { createTranslator } from "../i18n";
import { DashboardLang } from "../types";
import { colorNumberToHex, getRiyadhNowParts } from "../utils/clientHelpers";

interface DiscordEmbedPreviewProps {
  title: string;
  description: string;
  color: number;
  thumbnail?: string;
  image?: string;
  footerText?: string;
  lang?: DashboardLang;
}

export const DiscordEmbedPreview: React.FC<DiscordEmbedPreviewProps> = ({
  title,
  description,
  color,
  thumbnail,
  image,
  footerText,
  lang = "ar"
}) => {
  const t = createTranslator(lang);
  const [thumbError, setThumbError] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setThumbError(false);
  }, [thumbnail]);

  useEffect(() => {
    setImgError(false);
  }, [image]);

  const accentHex = colorNumberToHex(color);
  const riyadhNow = getRiyadhNowParts(new Date(), lang);
  const isRtl = lang === "ar";

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      className="rounded-xl bg-[#313338] border border-[#3F4147] p-3 text-start overflow-hidden"
      aria-label={t("discordPreviewAria")}
    >
      {/* Discord Bot Header */}
      <div className="flex items-center gap-2 mb-2">
        <div className="w-7 h-7 rounded-full bg-[#5865F2] flex items-center justify-center text-white text-[11px] font-bold shrink-0">
          V
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[12px] font-semibold text-white truncate">{t("appName")}</span>
          <span className="rounded bg-[#5865F2] px-1 py-0.5 text-[9px] font-semibold text-white leading-none shrink-0">
            APP
          </span>
          <span className="text-[10px] text-[#949BA4] font-mono tabular-nums shrink-0">
            {t("discordTodayLabel")} {riyadhNow.time12Short}
          </span>
        </div>
      </div>

      {/* Discord Embed Container */}
      <div
        className={`rounded bg-[#2B2D31] p-3 ${isRtl ? "border-r-4" : "border-l-4"}`}
        style={isRtl ? { borderRightColor: accentHex } : { borderLeftColor: accentHex }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            {title && (
              <div className="text-[12.5px] sm:text-[13.5px] font-bold text-white break-words">
                {title}
              </div>
            )}
            <div
              className="text-[11px] sm:text-[11.5px] text-[#DBDEE1] whitespace-pre-wrap leading-relaxed break-words max-h-60 overflow-y-auto pl-1"
              style={{ unicodeBidi: "plaintext" }}
            >
              {description || t("discordEmptyDescPlaceholder")}
            </div>
          </div>

          {thumbnail && !thumbError && (
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-md overflow-hidden bg-[#1E1F22] shrink-0 border border-white/10">
              <img
                src={thumbnail}
                alt={t("discordThumbAlt")}
                referrerPolicy="no-referrer"
                onError={() => setThumbError(true)}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {thumbnail && thumbError && (
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-md bg-[#1E1F22] shrink-0 border border-rose-500/30 flex flex-col items-center justify-center text-rose-300 p-1 text-center">
              <ImageOff className="w-4 h-4 mb-0.5" />
              <span className="text-[9px]">{t("discordBrokenImg")}</span>
            </div>
          )}
        </div>

        {image && !imgError && (
          <div className="mt-2.5 rounded-md overflow-hidden bg-[#1E1F22] border border-white/10 max-h-44">
            <img
              src={image}
              alt={t("discordBannerAlt")}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full max-h-44 object-cover"
            />
          </div>
        )}

        {image && imgError && (
          <div className="mt-2.5 rounded-md bg-[#1E1F22] border border-rose-500/30 py-4 px-3 flex items-center justify-center gap-2 text-rose-300 text-[11px]">
            <ImageOff className="w-4 h-4" />
            <span>{t("discordLoadImgErr")}</span>
          </div>
        )}

        {footerText && (
          <div className="mt-2 pt-1.5 border-t border-white/5 text-[10px] text-[#949BA4] truncate">
            {footerText}
          </div>
        )}
      </div>
    </div>
  );
};

