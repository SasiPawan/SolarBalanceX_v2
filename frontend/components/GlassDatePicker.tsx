"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["S", "M", "T", "W", "T", "F", "S"];

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m: m - 1, d };
};

type Props = {
  value: string;
  min: string;
  max: string;
  onChange: (v: string) => void;
  placement?: "bottom" | "top";
  compact?: boolean;
};

/** Liquid-glass calendar limited to the forecast window (all of 2026). */
export function GlassDatePicker({ value, min, max, onChange, placement = "bottom", compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const v = parse(value);
  const [view, setView] = useState({ y: v.y, m: v.m });
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => setView({ y: parse(value).y, m: parse(value).m }), [value]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const lo = parse(min);
  const hi = parse(max);
  const years = useMemo(() => Array.from({ length: hi.y - lo.y + 1 }, (_, i) => lo.y + i), [lo.y, hi.y]);
  const canPrev = view.y > lo.y || (view.y === lo.y && view.m > lo.m);
  const canNext = view.y < hi.y || (view.y === hi.y && view.m < hi.m);
  const shift = (n: number) => {
    const t = new Date(view.y, view.m + n, 1);
    setView({ y: t.getFullYear(), m: t.getMonth() });
  };

  const first = new Date(view.y, view.m, 1).getDay();
  const daysIn = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  const label = new Date(v.y, v.m, v.d).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="glass flex w-full cursor-pointer items-center justify-between gap-6 rounded-2xl px-4 py-3 text-left"
      >
        <span aria-hidden className="glass-rim" />
        <span className="relative z-10">
          <span className="mono-label block">Forecast day</span>
          <span className="font-mono text-sm text-chrome tabular-nums">{label}</span>
        </span>
        <svg className="relative z-10 text-chrome-muted" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Choose a forecast day"
            initial={{ opacity: 0, y: placement === "top" ? 6 : -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: placement === "top" ? 6 : -6, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className={`glass absolute left-0 z-40 rounded-3xl ${
              placement === "top" ? "bottom-[calc(100%+10px)] origin-bottom-left" : "top-[calc(100%+10px)] origin-top-left"
            } ${compact ? "w-full p-3" : "w-[320px] p-4"}`}
            style={{ background: "rgba(12,12,16,0.92)" }}
          >
            <span aria-hidden className="glass-rim" />
            <div className="relative z-10">
              <div className="mb-3 flex items-center justify-between gap-2">
                <button type="button" disabled={!canPrev} onClick={() => shift(-1)} aria-label="Previous month"
                  className="grid h-8 w-8 place-items-center rounded-full text-chrome hover:bg-white/10 disabled:opacity-25">‹</button>
                <div className="flex items-center gap-2">
                  <select aria-label="Month" value={view.m} onChange={(e) => setView((s) => ({ ...s, m: Number(e.target.value) }))}
                    className="rounded-lg bg-transparent px-1 py-1 font-display text-sm text-chrome outline-none hover:bg-white/5">
                    {MONTHS.map((mn, i) => {
                      const off = (view.y === lo.y && i < lo.m) || (view.y === hi.y && i > hi.m);
                      return <option key={mn} value={i} disabled={off} className="bg-[#0b0b0f]">{mn}</option>;
                    })}
                  </select>
                  <select aria-label="Year" value={view.y} onChange={(e) => setView((s) => ({ ...s, y: Number(e.target.value) }))}
                    className="rounded-lg bg-transparent px-1 py-1 font-mono text-sm text-chrome outline-none hover:bg-white/5">
                    {years.map((y) => <option key={y} value={y} className="bg-[#0b0b0f]">{y}</option>)}
                  </select>
                </div>
                <button type="button" disabled={!canNext} onClick={() => shift(1)} aria-label="Next month"
                  className="grid h-8 w-8 place-items-center rounded-full text-chrome hover:bg-white/10 disabled:opacity-25">›</button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {DOW.map((d, i) => <div key={i} className="mono-label py-1 text-[0.6rem]">{d}</div>)}
                {cells.map((d, i) => {
                  if (d == null) return <div key={i} />;
                  const s = iso(view.y, view.m, d);
                  const disabled = s < min || s > max;
                  const selected = s === value;
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onChange(s);
                        setOpen(false);
                      }}
                      className={`relative h-9 rounded-xl font-mono text-xs tabular-nums transition-colors ${
                        selected ? "text-white" : disabled ? "text-white/15" : "text-chrome hover:bg-white/10"
                      }`}
                    >
                      {selected && (
                        <motion.span layoutId="cal-sel" className="absolute inset-0 -z-0 rounded-xl bg-gradient-to-b from-laser-spec to-laser-deep shadow-[0_0_14px_rgba(255,10,60,0.6)]" />
                      )}
                      <span className="relative">{d}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mono-label mt-3 text-center text-[0.58rem]">Forecast window {min} → {max}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
