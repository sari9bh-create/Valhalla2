import React, { useEffect, useRef, useState } from "react";
import { Palette, X } from "lucide-react";
import { COLOR_PRESETS } from "../utils/clientHelpers";

interface ColorPickerFieldProps {
  id?: string;
  label: string;
  valueHex: string;
  onChangeHex: (hex: string) => void;
  compact?: boolean;
  autoMatchedHint?: boolean;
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
  autoMatchedHint = false
}) => {
  const [wheelOpen, setWheelOpen] = useState(false);
  const [lightness, setLightness] = useState(55);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const normalizedHex = /^#[0-9A-Fa-f]{6}$/.test(valueHex) ? valueHex.toUpperCase() : "#5865F2";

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
    if (!canvas) return;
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
        <label htmlFor={id} className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-slate-400" />
          <span>{label}</span>
          {autoMatchedHint && (
            <span className="text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded px-1.5 py-0.5">
              متناسق مع الصورة
            </span>
          )}
        </label>
        <span className="text-[11px] font-mono text-slate-400 tabular-nums" dir="ltr">
          {normalizedHex}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Interactive Color Wheel Trigger */}
        <button
          type="button"
          onClick={() => setWheelOpen((v) => !v)}
          aria-expanded={wheelOpen}
          title="فتح دائرة الألوان"
          className="h-7 px-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-[10.5px] text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <span
            className="w-4 h-4 rounded-full border border-white/40 shrink-0"
            style={{
              background:
                "conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)"
            }}
          />
          <span>دائرة الألوان</span>
        </button>

        {/* Native quick swatch fallback */}
        <input
          id={id}
          type="color"
          aria-label={label}
          value={normalizedHex}
          onChange={(e) => onChangeHex(e.target.value.toUpperCase())}
          className="w-7 h-7 rounded-lg bg-[#0B0F17] border border-slate-700 cursor-pointer p-0.5 shrink-0"
        />

        {(compact ? COLOR_PRESETS.slice(0, 16) : COLOR_PRESETS).map((preset) => (
          <button
            key={preset}
            type="button"
            aria-label={`اختيار اللون ${preset}`}
            onClick={() => onChangeHex(preset)}
            className={`w-5 h-5 rounded-md border transition-transform cursor-pointer ${
              normalizedHex === preset
                ? "border-white scale-115 ring-1 ring-white/50"
                : "border-white/20 hover:scale-105"
            }`}
            style={{ backgroundColor: preset }}
          />
        ))}
      </div>

      {wheelOpen && (
        <div className="mt-2 rounded-xl bg-[#0B0F17] border border-slate-700 p-3 shadow-2xl space-y-2.5 max-w-[240px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-200">اختر لوناً من الدائرة</span>
            <button
              type="button"
              aria-label="إغلاق دائرة الألوان"
              onClick={() => setWheelOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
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
              className="rounded-full cursor-crosshair touch-none border border-slate-700"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>السطوع (الإضاءة)</span>
              <span>{lightness}%</span>
            </div>
            <input
              type="range"
              min={25}
              max={80}
              value={lightness}
              onChange={(e) => setLightness(Number(e.target.value))}
              className="w-full accent-indigo-500 cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span
              className="w-6 h-6 rounded-md border border-white/30 shrink-0"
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
              className="flex-1 min-w-0 h-7 bg-[#121826] border border-slate-700 rounded px-2 text-[11px] font-mono text-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
