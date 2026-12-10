"use client";

import { useEffect, useMemo, useRef } from "react";
import { linear, niceMax, smoothPath, type Pt } from "@/lib/chart";
import { usePrefersReducedMotion } from "@/lib/hooks";
import type { HourRow } from "@/lib/api";

const W = 640;
const H = 260;
const PAD = { l: 44, r: 14, t: 14, b: 26 };

/**
 * Oscilloscope view of the day's energy balance (solar − demand, kW).
 * A sweep scans the 24 hours; the phosphor trace has a faint live jitter drawn
 * inside the model's 25–75% band, and the readout follows the sweep.
 */
export function Oscilloscope({ hours }: { hours: HourRow[] }) {
  const reduced = usePrefersReducedMotion();
  const live = useRef<SVGPathElement>(null);
  const sweep = useRef<SVGLineElement>(null);
  const clip = useRef<SVGRectElement>(null);
  const readHour = useRef<SVGTextElement>(null);
  const readVal = useRef<SVGTextElement>(null);
  const readP = useRef<SVGTextElement>(null);

  const geo = useMemo(() => {
    const lim = niceMax(Math.max(100, ...hours.map((h) => Math.max(Math.abs(h.balance["05"]), Math.abs(h.balance["95"])))));
    const x = linear(0, 23, PAD.l, W - PAD.r);
    const y = linear(-lim, lim, H - PAD.b, PAD.t);
    const med: Pt[] = hours.map((h) => [x(h.hour), y(h.balance["50"])]);
    const band: Pt[][] = [hours.map((h) => [x(h.hour), y(h.balance["95"])]), hours.map((h) => [x(h.hour), y(h.balance["05"])])];
    return { lim, x, y, med, band };
  }, [hours]);

  useEffect(() => {
    if (!hours.length) return;
    let raf = 0;
    const t0 = performance.now();
    const period = 7000;
    const tick = (now: number) => {
      const t = (now - t0) / 1000;
      const phase = reduced ? 1 : ((now - t0) % period) / period;
      const pts: Pt[] = hours.map((h, i) => {
        const spread = (h.balance["75"] - h.balance["25"]) / 2;
        const j = reduced ? 0 : spread * 0.35 * Math.sin(t * 3.1 + i * 1.7) * Math.sin(t * 1.3 + i * 0.6);
        return [geo.x(h.hour), geo.y(h.balance["50"] + j)];
      });
      live.current?.setAttribute("d", smoothPath(pts));
      const sx = PAD.l + phase * (W - PAD.l - PAD.r);
      sweep.current?.setAttribute("x1", String(sx));
      sweep.current?.setAttribute("x2", String(sx));
      clip.current?.setAttribute("width", String(Math.max(0, sx - PAD.l + 1)));
      const hi = Math.min(23, Math.round(phase * 23));
      const h = hours[hi];
      if (h) {
        if (readHour.current) readHour.current.textContent = `T+${String(h.hour).padStart(2, "0")}:00`;
        if (readVal.current) readVal.current.textContent = `${h.balance["50"] >= 0 ? "+" : "−"}${Math.abs(Math.round(h.balance["50"]))} kW`;
        if (readP.current) readP.current.textContent = `P(def) ${(h.p_deficit * 100).toFixed(0)}%`;
      }
      if (!reduced) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hours, geo, reduced]);

  const gridY = [-geo.lim, -geo.lim / 2, 0, geo.lim / 2, geo.lim];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Energy balance oscilloscope for the selected day">
      <defs>
        <filter id="phosphor" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id="osc-reveal">
          <rect ref={clip} x={PAD.l} y={0} width={0} height={H} />
        </clipPath>
        <linearGradient id="osc-band" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ff0a3c" stopOpacity="0.16" />
          <stop offset="1" stopColor="#99001f" stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {/* graticule */}
      {Array.from({ length: 13 }, (_, i) => {
        const gx = PAD.l + (i / 12) * (W - PAD.l - PAD.r);
        return <line key={i} x1={gx} x2={gx} y1={PAD.t} y2={H - PAD.b} stroke="rgba(226,228,233,0.06)" />;
      })}
      {gridY.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(v)} y2={geo.y(v)} stroke={v === 0 ? "rgba(226,228,233,0.35)" : "rgba(226,228,233,0.06)"} strokeDasharray={v === 0 ? "4 4" : undefined} />
          <text x={PAD.l - 8} y={geo.y(v) + 3} textAnchor="end" className="fill-chrome-muted font-mono text-[9px]">
            {v > 0 ? "+" : ""}
            {Math.round(v)}
          </text>
        </g>
      ))}
      {[0, 6, 12, 18, 23].map((h) => (
        <text key={h} x={geo.x(h)} y={H - 8} textAnchor="middle" className="fill-chrome-muted font-mono text-[9px]">
          {String(h).padStart(2, "0")}h
        </text>
      ))}
      <text x={W - PAD.r} y={PAD.t + 10} textAnchor="end" className="fill-chrome-muted font-mono text-[9px]">SURPLUS ↑</text>
      <text x={W - PAD.r} y={H - PAD.b - 6} textAnchor="end" className="fill-chrome-muted font-mono text-[9px]">DEFICIT ↓</text>

      <path d={`${smoothPath(geo.band[0])}${smoothPath([...geo.band[1]].reverse()).replace(/^M/, "L")}Z`} fill="url(#osc-band)" />
      <path d={smoothPath(geo.med)} fill="none" stroke="rgba(255,10,60,0.25)" strokeWidth="1.5" />
      <g clipPath="url(#osc-reveal)">
        <path ref={live} d={smoothPath(geo.med)} fill="none" stroke="#ff4d6d" strokeWidth="2.2" filter="url(#phosphor)" />
      </g>
      <line ref={sweep} x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} stroke="#ff0a3c" strokeWidth="1" opacity="0.8" filter="url(#phosphor)" />
      <g className="font-mono" fontSize="11">
        <text ref={readHour} x={PAD.l + 8} y={PAD.t + 14} className="fill-chrome">T+00:00</text>
        <text ref={readVal} x={PAD.l + 86} y={PAD.t + 14} fill="#ff4d6d">—</text>
        <text ref={readP} x={PAD.l + 170} y={PAD.t + 14} className="fill-chrome-muted">—</text>
      </g>
    </svg>
  );
}
