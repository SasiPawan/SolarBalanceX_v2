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

function RampDistribution({ ramp }: { ramp: DayData["ramp"] }) {
  const [open, setOpen] = useState(true);
  const [hoverBin, setHoverBin] = useState<number | null>(null);
  const samples = ramp.samples ?? [];

  const hist = useMemo(() => {
    if (!samples.length) return null;
    const minS = Math.min(...samples, ramp.threshold_kw);
    const maxS = Math.max(...samples, ramp.threshold_kw);
    const pad = Math.max(20, (maxS - minS) * 0.05);
    const lo = Math.floor((minS - pad) / 10) * 10;
    const hi = Math.ceil((maxS + pad) / 10) * 10;
    const nbins = 36;
    const step = (hi - lo) / nbins;
    const bins = Array.from({ length: nbins }, (_, i) => ({
      x0: lo + i * step,
      x1: lo + (i + 1) * step,
      count: 0,
    }));
    for (const v of samples) {
      const idx = Math.min(nbins - 1, Math.max(0, Math.floor((v - lo) / step)));
      bins[idx].count++;
    }
    const maxCount = Math.max(1, ...bins.map((b) => b.count));
    return { lo, hi, bins, maxCount };
  }, [samples, ramp.threshold_kw]);

  const w = 960;
  const h = 240;
  const p = { l: 48, r: 20, t: 24, b: 36 };

  return (
    <GlassCard className="p-6">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-4 text-left"
      >
        <div>
          <div className="mono-label">Evening ramp · 15:00–21:00 (3h max rise)</div>
          <h3 className="mt-1 font-display text-lg font-semibold tracking-tight text-chrome">
            Evening-ramp distribution for this day
          </h3>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full border px-3 py-1 font-mono text-[0.62rem] uppercase tracking-wider ${
              ramp.alert
                ? "border-laser/50 bg-laser/15 text-laser-spec"
                : "border-white/15 bg-white/5 text-chrome-muted"
            }`}
          >
            {ramp.alert ? `Alert · ${ramp.probability_pct}%` : `P(alert) ${ramp.probability_pct}%`} · Median {ramp.median_ramp_kw} kW
          </span>
          <span className="font-mono text-sm text-chrome-muted">{open ? "▾" : "▸"}</span>
        </div>
      </button>

      {open && hist && (
        <div className="relative mt-5">
          {(() => {
            const x = linear(hist.lo, hist.hi, p.l, w - p.r);
            const y = linear(0, hist.maxCount, h - p.b, p.t);
            const thrX = x(ramp.threshold_kw);
            const ticks = 6;
            const xTicks = Array.from({ length: ticks }, (_, i) => hist.lo + (i / (ticks - 1)) * (hist.hi - hist.lo));
            const yTicks = [0, Math.round(hist.maxCount / 2), hist.maxCount];
            const hb = hoverBin != null ? hist.bins[hoverBin] : null;
            return (
              <>
                <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="Evening ramp distribution histogram">
                  {yTicks.map((t) => (
                    <g key={t}>
                      <line x1={p.l} x2={w - p.r} y1={y(t)} y2={y(t)} stroke="rgba(226,228,233,0.08)" />
                      <text x={p.l - 8} y={y(t) + 3.5} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">
                        {t}
                      </text>
                    </g>
                  ))}
                  {xTicks.map((t) => (
                    <text key={t} x={x(t)} y={h - 14} textAnchor="middle" className="fill-chrome-muted font-mono text-[10px]">
                      {Math.round(t)}
                    </text>
                  ))}
                  <text x={(p.l + w - p.r) / 2} y={h - 1} textAnchor="middle" className="fill-chrome-muted font-mono text-[11px]">
                    max 3-hour rise of net demand (kW)
                  </text>
                  <text
                    x={14}
                    y={(p.t + h - p.b) / 2}
                    textAnchor="middle"
                    transform={`rotate(-90 14 ${(p.t + h - p.b) / 2})`}
                    className="fill-chrome-muted font-mono text-[11px]"
                  >
                    count
                  </text>

                  {hist.bins.map((b, i) => {
                    const bx = x(b.x0);
                    const bw = Math.max(2, x(b.x1) - bx - 1);
                    const by = y(b.count);
                    const past = b.x0 >= ramp.threshold_kw;
                    return (
                      <rect
                        key={i}
                        x={bx}
                        y={by}
                        width={bw}
                        height={Math.max(0, h - p.b - by)}
                        fill={past ? "#C53030" : "#2B6CB0"}
                        opacity={hoverBin === i ? 1 : 0.86}
                        onPointerEnter={() => setHoverBin(i)}
                        onPointerLeave={() => setHoverBin(null)}
                      />
                    );
                  })}

                  <line x1={thrX} x2={thrX} y1={p.t} y2={h - p.b} stroke="#C53030" strokeWidth="2" />
                  <text
                    x={Math.min(w - p.r - 4, thrX + 6)}
                    y={p.t + 12}
                    textAnchor={thrX > w * 0.72 ? "end" : "start"}
                    className="fill-[#fc8181] font-mono text-[10px]"
                  >
                    alert threshold ({ramp.threshold_kw} kW, 90th pct of history)
                  </text>
                </svg>

                {hb && hoverBin != null && (
                  <div
                    className="pointer-events-none absolute top-2 z-20 rounded-xl border border-white/15 bg-black/85 px-3 py-2 font-mono text-xs text-chrome shadow-xl backdrop-blur"
                    style={{
                      left: `${((x((hb.x0 + hb.x1) / 2) / w) * 100).toFixed(1)}%`,
                      transform: `translateX(${hoverBin > hist.bins.length * 0.7 ? "-105%" : "8%"})`,
                    }}
                  >
                    <div className="text-chrome-muted">
                      {Math.round(hb.x0)} – {Math.round(hb.x1)} kW
                    </div>
                    <div>{hb.count} scenarios</div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}
    </GlassCard>
  );
}

function GeminiAdvisorBar() {
  const {
    source,
    geminiEnvConfigured,
    geminiEnabled,
    setGeminiEnabled,
    geminiLoading,
    geminiError,
    refreshGeminiAdvice,
  } = useDashboard();

  return (
    <GlassCard className="p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="mono-label">AI Operations Advisor · Gemini</div>
          <h3 className="mt-1 font-display text-base font-semibold tracking-tight text-chrome">
            Forecast-grounded next steps
          </h3>
          <p className="mt-0.5 text-xs text-chrome-muted">
            Generates tailored actions from this day&apos;s surplus/deficit windows, SHAP drivers, and ramp risk (checked by the numeric validator).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`rounded-xl border px-3 py-2 font-mono text-[0.65rem] uppercase tracking-wider ${
              geminiEnvConfigured
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                : "border-white/15 bg-black/30 text-chrome-muted"
            }`}
          >
            {geminiEnvConfigured ? "GEMINI_API_KEY loaded" : "Set key in SolarBalanceX/.env"}
          </span>
          <button
            type="button"
            disabled={geminiLoading || source !== "live"}
            onClick={() => void refreshGeminiAdvice()}
            className="cursor-pointer rounded-xl bg-gradient-to-b from-laser-spec to-laser-deep px-4 py-2 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-white shadow-[0_0_16px_rgba(255,10,60,0.4)] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {geminiLoading ? "Thinking..." : "Ask Gemini"}
          </button>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-[0.65rem] uppercase tracking-wider text-chrome-muted">
            <input
              type="checkbox"
              checked={geminiEnabled}
              onChange={(e) => setGeminiEnabled(e.target.checked)}
              className="cursor-pointer accent-[#ff0a3c]"
            />
            Auto on day change
          </label>
        </div>
      </div>

      {geminiError && (
        <p className="mt-3 rounded-xl border border-laser/40 bg-laser/10 px-3 py-2 font-mono text-xs text-laser-spec">
          {geminiError}
        </p>
      )}
    </GlassCard>
  );
}

export function ForecastSection() {
  const { meta, date, setDate, day, dayLoading, showActual, setShowActual, geminiLoading } = useDashboard();
  return (
    <section id="forecast" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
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

      <div className={`grid grid-cols-1 gap-5 transition-opacity duration-300 lg:grid-cols-6 ${dayLoading ? "opacity-60" : ""}`}>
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
        <Reveal className="lg:col-span-6" delay={0.04}>
          <GeminiAdvisorBar />
        </Reveal>
        <Reveal className="lg:col-span-4" delay={0.04}>
          <GlassCard className={`h-full p-6 ${geminiLoading ? "opacity-75" : ""}`}>
            <CardHeader kicker={`Briefing · ${day?.briefing.source ?? "…"}`} title="What to expect"
              right={day?.briefing.validated ? <span className="rounded-full border border-emerald-400/30 px-2.5 py-1 font-mono text-[0.58rem] uppercase tracking-wider text-emerald-300/90">Numbers verified</span> : null} />
            {day ? <Briefing text={day.briefing.text} /> : <div className="h-[140px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
        <Reveal className="lg:col-span-2" delay={0.1}>
          <GlassCard className={`h-full p-6 ${geminiLoading ? "opacity-75" : ""}`}>
            <CardHeader kicker={day?.briefing.source.startsWith("Gemini") ? "Plan · Gemini" : "Plan"} title="Recommended actions" />
            {day ? <Actions day={day} /> : <div className="h-[140px] animate-pulse rounded-2xl bg-white/[0.04]" />}
          </GlassCard>
        </Reveal>
        {day?.ramp.samples?.length ? (
          <Reveal className="lg:col-span-6" delay={0.08}>
            <RampDistribution ramp={day.ramp} />
          </Reveal>
        ) : null}
      </div>
    </section>
  );
}
