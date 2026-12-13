import React, { useEffect, useRef, useState } from "react";
import { Palette, X } from "lucide-react";
import { DashboardLang } from "../types";
import { COLOR_PRESETS } from "../utils/clientHelpers";

interface ColorPickerFieldProps {
  id?: string;
  label: string;
  valueHex: string;
  onChangeHex: (hex: string) => void;
  compact?: boolean;
  autoMatchedHint?: boolean;
  disabled?: boolean;
  lang?: DashboardLang;
}

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) =>
    Math.round(255 * (lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  const toHex = (v: number) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0").toUpperCase();
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

export const ColorPickerField: React.FC<ColorPickerFieldProps> = ({
  id,
  label,
  valueHex,
  onChangeHex,
  compact = false,
  autoMatchedHint = false,
  disabled = false,
  lang = "ar"
}) => {
  const [wheelOpen, setWheelOpen] = useState(false);
  const [lightness, setLightness] = useState(55);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const normalizedHex = /^#[0-9A-Fa-f]{6}$/.test(valueHex) ? valueHex.toUpperCase() : "#5865F2";

  const wheelLabel = lang === "en" ? "Color Wheel" : lang === "ru" ? "Палитра" : "دائرة الألوان";
  const matchedLabel =
    lang === "en" ? "Matched to image" : lang === "ru" ? "В тон фото" : "متناسق مع الصورة";
  const pickFromWheel =
    lang === "en" ? "Pick a color" : lang === "ru" ? "Выберите цвет" : "اختر لوناً من الدائرة";
  const lightnessLabel = lang === "en" ? "Lightness" : lang === "ru" ? "Яркость" : "السطوع (الإضاءة)";

  useEffect(() => {
    if (!wheelOpen || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = canvas.width;
    const radius = size / 2;
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;
        if (dist > radius) {
          data[idx + 3] = 0;
          continue;
        }
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
        const sat = Math.min(100, (dist / radius) * 100);
        const hex = hslToHex(angle, sat, lightness);
        data[idx] = parseInt(hex.slice(1, 3), 16);
        data[idx + 1] = parseInt(hex.slice(3, 5), 16);
        data[idx + 2] = parseInt(hex.slice(5, 7), 16);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, [wheelOpen, lightness]);

  const pickColorAtClientPos = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || disabled) return;
    const rect = canvas.getBoundingClientRect();
    const radius = rect.width / 2;
    const dx = clientX - rect.left - radius;
    const dy = clientY - rect.top - radius;
    const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
    const sat = Math.min(100, (dist / radius) * 100);
    onChangeHex(hslToHex(angle, sat, lightness));
  };

  return (
    <div className="space-y-1.5 relative">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-[11px] font-medium v-text-secondary flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 v-text-muted" />
          <span>{label}</span>
          {autoMatchedHint && (
            <span className="text-[10px] v-ok-box rounded px-1.5 py-0.5">{matchedLabel}</span>
          )}
        </label>
        <span className="text-[11px] font-mono v-text-muted tabular-nums" dir="ltr">
          {normalizedHex}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setWheelOpen((v) => !v)}
          aria-expanded={wheelOpen}
          title={wheelLabel}
          className="h-7 px-2 rounded-lg v-ghost-btn disabled:opacity-50 text-[10.5px] flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <span
            className="w-4 h-4 rounded-full border border-white/40 shrink-0"
            style={{
              background:
                "conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)"
            }}
          />
          <span>{wheelLabel}</span>
        </button>

        <input
          id={id}
          type="color"
          disabled={disabled}
          aria-label={label}
          value={normalizedHex}
          onChange={(e) => onChangeHex(e.target.value.toUpperCase())}
          className="w-7 h-7 rounded-lg v-input cursor-pointer disabled:opacity-50 p-0.5 shrink-0"
        />

        {(compact ? COLOR_PRESETS.slice(0, 16) : COLOR_PRESETS).map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            aria-label={`Select color ${preset}`}
            onClick={() => onChangeHex(preset)}
            className={`w-5 h-5 rounded-md border transition-transform cursor-pointer disabled:opacity-50 ${
              normalizedHex === preset
                ? "border-[var(--text-primary)] scale-115 ring-1 ring-[var(--accent)]"
                : "border-black/20 hover:scale-105"
            }`}
            style={{ backgroundColor: preset }}
          />
        ))}
      </div>

      {wheelOpen && !disabled && (
        <div className="mt-2 rounded-xl v-surface border v-border p-3 shadow-2xl space-y-2.5 max-w-[240px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold v-text-primary">{pickFromWheel}</span>
            <button
              type="button"
              aria-label="Close color wheel"
              onClick={() => setWheelOpen(false)}
              className="v-text-muted hover:opacity-80 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              width={168}
              height={168}
              onPointerDown={(e) => {
                draggingRef.current = true;
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                pickColorAtClientPos(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (draggingRef.current) {
                  pickColorAtClientPos(e.clientX, e.clientY);
                }
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              className="rounded-full cursor-crosshair touch-none border v-border"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] v-text-muted">
              <span>{lightnessLabel}</span>
              <span>{lightness}%</span>
            </div>
            <input
              type="range"
              min={25}
              max={80}
              value={lightness}
              onChange={(e) => setLightness(Number(e.target.value))}
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span
              className="w-6 h-6 rounded-md border v-border shrink-0"
              style={{ backgroundColor: normalizedHex }}
            />
            <input
              type="text"
              dir="ltr"
              value={normalizedHex}
              onChange={(e) => {
                const v = e.target.value.trim();
                if (/^#[0-9A-Fa-f]{6}$/.test(v)) onChangeHex(v.toUpperCase());
              }}
              className="flex-1 min-w-0 h-7 v-input rounded px-2 text-[11px] font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );
};
