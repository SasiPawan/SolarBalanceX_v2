"use client";

import { Fragment, useMemo, useState } from "react";
import { CardHeader, GlassCard } from "./GlassCard";
import { GlassDatePicker } from "./GlassDatePicker";
import { Reveal } from "./TelemetryGrid";
import type { DayData, HourRow } from "@/lib/api";
import { bandPath, linear, niceMax, smoothPath, type Pt } from "@/lib/chart";
import { useDashboard } from "@/lib/store";

const W = 820;
const H = 320;
const PAD = { l: 52, r: 16, t: 16, b: 30 };

function FanChart({ hours, showActual }: { hours: HourRow[]; showActual: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const g = useMemo(() => {
    const vals = hours.flatMap((h) => [h.balance["05"], h.balance["95"], h.actual.balance ?? 0]);
    const lim = niceMax(Math.max(...vals.map(Math.abs)));
    const x = linear(0, 23, PAD.l, W - PAD.r);
    const y = linear(-lim, lim, H - PAD.b, PAD.t);
    const P = (k: keyof HourRow["balance"]): Pt[] => hours.map((h) => [x(h.hour), y(h.balance[k])]);
    return {
      lim, x, y,
      b90: bandPath(P("95"), P("05")),
      b50: bandPath(P("75"), P("25")),
      med: smoothPath(P("50")),
      act: smoothPath(hours.filter((h) => h.actual.balance != null).map((h) => [x(h.hour), y(h.actual.balance as number)])),
    };
  }, [hours]);
  const ticks = [-g.lim, -g.lim / 2, 0, g.lim / 2, g.lim];
  const hv = hover != null ? hours[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Energy balance forecast with 50% and 90% uncertainty bands"
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(23, Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * 23))));
        }}>
        <defs>
          <linearGradient id="fan-pos" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#e2e4e9" stopOpacity="0.22" />
            <stop offset="0.5" stopColor="#e2e4e9" stopOpacity="0.06" />
            <stop offset="0.5" stopColor="#ff0a3c" stopOpacity="0.08" />
            <stop offset="1" stopColor="#ff0a3c" stopOpacity="0.3" />
          </linearGradient>
          <filter id="fan-glow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={g.y(t)} y2={g.y(t)} stroke={t === 0 ? "rgba(226,228,233,0.4)" : "rgba(226,228,233,0.07)"} />
            <text x={PAD.l - 10} y={g.y(t) + 3} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">{t > 0 ? "+" : ""}{Math.round(t)}</text>
          </g>
        ))}
        {hours.map((h) => h.hour % 3 === 0 && (
          <text key={h.hour} x={g.x(h.hour)} y={H - 8} textAnchor="middle" className="fill-chrome-muted font-mono text-[10px]">{String(h.hour).padStart(2, "0")}:00</text>
        ))}
        <path d={g.b90} fill="url(#fan-pos)" />
        <path d={g.b50} fill="url(#fan-pos)" />
        <path d={g.med} fill="none" stroke="#ff4d6d" strokeWidth="2.6" filter="url(#fan-glow)" />
        {showActual && <path d={g.act} fill="none" stroke="#e2e4e9" strokeWidth="1.4" strokeDasharray="3 5" />}
        {hv && (
          <g>
            <line x1={g.x(hv.hour)} x2={g.x(hv.hour)} y1={PAD.t} y2={H - PAD.b} stroke="rgba(255,255,255,0.3)" />
            <circle cx={g.x(hv.hour)} cy={g.y(hv.balance["50"])} r="4.5" fill="#ff0a3c" stroke="#fff" strokeWidth="1.5" />
          </g>
        )}
      </svg>
      {hv && (
        <div className="pointer-events-none absolute top-2 rounded-xl border border-white/10 bg-black/75 px-3 py-2 font-mono text-[0.68rem] text-chrome backdrop-blur"
          style={{ left: `${(g.x(hv.hour) / W) * 100}%`, transform: `translateX(${hv.hour > 16 ? "-105%" : "8%"})` }}>
          <div className="text-chrome-muted">{String(hv.hour).padStart(2, "0")}:00</div>
          <div>Median <span className="text-laser-spec">{Math.round(hv.balance["50"])} kW</span></div>
          <div>90% band {Math.round(hv.balance["05"])} … {Math.round(hv.balance["95"])}</div>
          <div>P(deficit) {(hv.p_deficit * 100).toFixed(0)}%</div>
          {showActual && hv.actual.balance != null && <div className="text-chrome-muted">Actual {Math.round(hv.actual.balance)} kW</div>}
        </div>
      )}
    </div>
  );
}

function PvDemand({ hours }: { hours: HourRow[] }) {
  const w = 420, h = 200, p = { l: 40, r: 8, t: 10, b: 22 };
  const max = niceMax(Math.max(...hours.flatMap((r) => [r.pv.q95, r.demand.q95])));
  const x = linear(0, 23, p.l, w - p.r);
  const y = linear(0, max, h - p.b, p.t);
  const s = (f: (r: HourRow) => number): Pt[] => hours.map((r) => [x(r.hour), y(f(r))]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="Solar and demand forecasts">
      {[0, max / 2, max].map((t) => (
        <g key={t}>
          <line x1={p.l} x2={w - p.r} y1={y(t)} y2={y(t)} stroke="rgba(226,228,233,0.07)" />
          <text x={p.l - 6} y={y(t) + 3} textAnchor="end" className="fill-chrome-muted font-mono text-[9px]">{Math.round(t)}</text>
        </g>
      ))}
      <path d={bandPath(s((r) => r.pv.q95), s((r) => r.pv.q05))} fill="rgba(226,228,233,0.12)" />
      <path d={smoothPath(s((r) => r.pv.q50))} fill="none" stroke="#e2e4e9" strokeWidth="2" />
      <path d={bandPath(s((r) => r.demand.q95), s((r) => r.demand.q05))} fill="rgba(255,10,60,0.15)" />
      <path d={smoothPath(s((r) => r.demand.q50))} fill="none" stroke="#ff0a3c" strokeWidth="2" />
      {[0, 6, 12, 18, 23].map((hr) => (
        <text key={hr} x={x(hr)} y={h - 6} textAnchor="middle" className="fill-chrome-muted font-mono text-[9px]">{String(hr).padStart(2, "0")}h</text>
      ))}
    </svg>
  );
}

/** Tiny renderer for the briefing (bold + bullet lines only, which is all the template uses). */
function Briefing({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
      part.startsWith("**") ? <strong key={i} className="font-semibold text-chrome">{part.slice(2, -2)}</strong>
        : part.startsWith("`") ? <code key={i} className="rounded bg-white/10 px-1 font-mono text-[0.8em]">{part.slice(1, -1)}</code>
        : <Fragment key={i}>{part}</Fragment>,
    );
  return (
    <div className="space-y-2 text-sm leading-relaxed text-chrome-muted">
      {text.split("\n").map((line, i) =>
        line.startsWith("- ") ? (
          <div key={i} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-laser" /><span>{inline(line.slice(2))}</span></div>
        ) : (
          <p key={i}>{inline(line)}</p>
        ),
      )}
    </div>
  );
}

function Actions({ day }: { day: DayData }) {
  return (
    <ul className="space-y-2">
      {day.plan.actions.map((a, i) => (
        <li key={i} className="rounded-2xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs">
          <div className="text-chrome">{a.action}</div>
          <div className="mt-1 flex justify-between gap-2 text-chrome-muted">
            <span>{a.why}</span>
            <span className={`font-mono uppercase tracking-wider ${a.confidence === "High" ? "text-laser-spec" : ""}`}>{a.confidence}</span>
          </div>
        </li>
      ))}
      {!day.plan.actions.length && <li className="text-xs text-chrome-muted">No action needed for this day.</li>}
    </ul>
  );
}

export function ForecastSection() {
  const { meta, date, setDate, day, dayLoading } = useDashboard();
  const [showActual, setShowActual] = useState(true);
  return (
    <section id="forecast" className="relative px-5 py-24 sm:px-10">
      <Reveal className="relative z-20 mb-10 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="mono-label">02 · Day-ahead forecast</div>
          <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">Pick any day of 2026.</h2>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {meta && date && <div className="w-[280px]"><GlassDatePicker value={date} min={meta.first_day} max={meta.last_day} onChange={setDate} /></div>}
          <label className="flex items-center gap-2 font-mono text-[0.68rem] uppercase tracking-widest text-chrome-muted">
            <input type="checkbox" checked={showActual} onChange={(e) => setShowActual(e.target.checked)} className="accent-[#ff0a3c]" />
            Show actual
          </label>
        </div>
      </Reveal>

      <div className={`grid grid-cols-1 gap-5 transition-opacity lg:grid-cols-6 ${dayLoading ? "opacity-60" : ""}`}>
        <Reveal className="lg:col-span-4">
          <GlassCard className="p-6">
            <CardHeader kicker="Balance = solar − demand (kW)" title="Uncertainty fan"
              right={<div className="flex gap-3 font-mono text-[0.6rem] uppercase tracking-wider text-chrome-muted"><span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-laser-spec" />Median</span>{showActual && <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-chrome" />Actual</span>}</div>} />
            {day ? <FanChart hours={day.hours} showActual={showActual} /> : <div className="h-[300px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
        <Reveal className="lg:col-span-2" delay={0.06}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="kW · 90% bands" title="Solar vs demand"
              right={<div className="space-y-1 font-mono text-[0.6rem] uppercase tracking-wider text-chrome-muted"><div className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-chrome" />Solar</div><div className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-laser" />Demand</div></div>} />
            {day ? <PvDemand hours={day.hours} /> : <div className="h-[200px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
        <Reveal className="lg:col-span-4" delay={0.04}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker={`Briefing · ${day?.briefing.source ?? "…"}`} title="What to expect"
              right={day?.briefing.validated ? <span className="rounded-full border border-emerald-400/30 px-2.5 py-1 font-mono text-[0.58rem] uppercase tracking-wider text-emerald-300/90">Numbers verified</span> : null} />
            {day ? <Briefing text={day.briefing.text} /> : <div className="h-[140px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
        <Reveal className="lg:col-span-2" delay={0.1}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="Plan" title="Recommended actions" />
            {day ? <Actions day={day} /> : <div className="h-[140px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
      </div>
    </section>
  );
}
