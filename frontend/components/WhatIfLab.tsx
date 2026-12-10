"use client";

import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { ChromeSlider } from "./ChromeSlider";
import { CardHeader, GlassCard } from "./GlassCard";
import { Reveal } from "./TelemetryGrid";
import type { WhatIfParams, WhatIfResult } from "@/lib/api";
import { linear, niceMax, smoothPath, type Pt } from "@/lib/chart";
import { useWhatIf } from "@/lib/hooks";
import { useDashboard } from "@/lib/store";

type Knobs = Omit<WhatIfParams, "date">;
const DEFAULTS: Knobs = {
  horizon: "day", pv_mult: 1, growth_pct: 0, battery_kwh: 0, battery_kw: 250, efficiency: 0.9, flex_pct: 0, d_temp: 0, d_cloud: 0,
};

const KPI_META: { key: keyof WhatIfResult["kpis"]; label: string; unit: string; lowerBetter: boolean; digits: number }[] = [
  { key: "coverage_pct", label: "Hourly solar coverage", unit: "%", lowerBetter: false, digits: 1 },
  { key: "utilisation_pct", label: "Solar self-use", unit: "%", lowerBetter: false, digits: 1 },
  { key: "grid_import_kwh", label: "Grid import", unit: " kWh", lowerBetter: true, digits: 0 },
  { key: "spilled_surplus_kwh", label: "Surplus spilled", unit: " kWh", lowerBetter: true, digits: 0 },
  { key: "deficit_hours", label: "Deficit hours", unit: "", lowerBetter: true, digits: 0 },
];

function SeriesChart({ data }: { data: WhatIfResult }) {
  const w = 820, h = 260, p = { l: 52, r: 12, t: 12, b: 26 };
  const g = useMemo(() => {
    const s = data.series;
    const lim = niceMax(Math.max(1, ...s.flatMap((r) => [Math.abs(r.base), Math.abs(r.scenario), r.grid])));
    const x = linear(0, Math.max(1, s.length - 1), p.l, w - p.r);
    const y = linear(-lim, lim, h - p.b, p.t);
    const line = (f: (r: (typeof s)[number]) => number): string => smoothPath(s.map((r, i): Pt => [x(i), y(f(r))]));
    return { lim, x, y, base: line((r) => r.base), scen: line((r) => r.scenario), grid: line((r) => -r.grid), n: s.length };
  }, [data, p.b, p.l, p.r, p.t]);
  const step = g.n > 24 ? 24 : 6;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="Scenario balance compared with today">
      {[-g.lim, 0, g.lim].map((t) => (
        <g key={t}>
          <line x1={p.l} x2={w - p.r} y1={g.y(t)} y2={g.y(t)} stroke={t === 0 ? "rgba(226,228,233,0.4)" : "rgba(226,228,233,0.07)"} />
          <text x={p.l - 8} y={g.y(t) + 3} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">{Math.round(t)}</text>
        </g>
      ))}
      {data.series.map((r, i) => i % step === 0 && (
        <text key={r.t} x={g.x(i)} y={h - 8} textAnchor="middle" className="fill-chrome-muted font-mono text-[10px]">
          {g.n > 24 ? r.t.slice(5, 10) : `${r.t.slice(11, 13)}h`}
        </text>
      ))}
      <path d={g.base} fill="none" stroke="rgba(226,228,233,0.45)" strokeWidth="1.5" />
      <path d={g.grid} fill="none" stroke="#99001f" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d={g.scen} fill="none" stroke="#ff4d6d" strokeWidth="2.4" style={{ filter: "drop-shadow(0 0 4px rgba(255,10,60,0.7))" }} />
    </svg>
  );
}

export function WhatIfLab() {
  const { date, source } = useDashboard();
  const [k, setK] = useState<Knobs>(DEFAULTS);
  const set = <K extends keyof Knobs>(key: K) => (v: Knobs[K]) => setK((s) => ({ ...s, [key]: v }));
  const { data, loading, error } = useWhatIf(date ? { ...k, date } : null, source === "live" ? "live" : source === "demo" ? "demo" : "off", 350);

  return (
    <section id="lab" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
      <Reveal className="mb-10">
        <div className="mono-label">03 · What-if lab</div>
        <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">Bend the scenario.</h2>
        <p className="mt-3 max-w-xl text-sm text-chrome-muted">
          Every change is re-run through the probabilistic forecaster, so the results keep their uncertainty. Weather shocks re-forecast with the trained models.
        </p>
      </Reveal>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-6">
        <Reveal className="lg:col-span-2">
          <GlassCard className="h-full p-6">
            <CardHeader kicker="Inputs" title="Scenario"
              right={<button type="button" onClick={() => setK(DEFAULTS)} className="mono-label cursor-pointer rounded-full border border-white/10 px-3 py-1.5 transition-colors hover:text-chrome">Reset</button>} />
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-black/30 p-1">
              {(["day", "week"] as const).map((hz) => (
                <button key={hz} type="button" onClick={() => set("horizon")(hz)}
                  className={`relative cursor-pointer rounded-full py-1.5 font-mono text-[0.65rem] uppercase tracking-widest transition-colors ${k.horizon === hz ? "text-white" : "text-chrome-muted"}`}>
                  {k.horizon === hz && <motion.span layoutId="hz-pill" className="absolute inset-0 rounded-full bg-gradient-to-b from-laser to-laser-deep" transition={{ type: "spring", stiffness: 400, damping: 30 }} />}
                  <span className="relative">{hz === "day" ? "Selected day" : "Next 7 days"}</span>
                </button>
              ))}
            </div>
            <div className="space-y-4">
              <ChromeSlider label="Solar capacity ×" min={0.25} max={3} step={0.05} value={k.pv_mult} onChange={set("pv_mult")} format={(v) => `${v.toFixed(2)}×`} />
              <ChromeSlider label="Demand growth" min={-20} max={50} step={1} value={k.growth_pct} onChange={set("growth_pct")} format={(v) => `${v > 0 ? "+" : ""}${v}%`} />
              <ChromeSlider label="Battery capacity" min={0} max={4000} step={100} value={k.battery_kwh} onChange={set("battery_kwh")} format={(v) => `${v} kWh`} />
              <ChromeSlider label="Battery power" min={0} max={2000} step={50} value={k.battery_kw} onChange={set("battery_kw")} format={(v) => `${v} kW`} />
              <ChromeSlider label="Round-trip efficiency" min={0.7} max={0.98} step={0.01} value={k.efficiency} onChange={set("efficiency")} format={(v) => `${Math.round(v * 100)}%`} />
              <ChromeSlider label="Flexible load shifted" min={0} max={30} step={1} value={k.flex_pct} onChange={set("flex_pct")} format={(v) => `${v}%`} />
              <ChromeSlider label="Temperature shock" min={-5} max={5} step={0.5} value={k.d_temp} onChange={set("d_temp")} format={(v) => `${v > 0 ? "+" : ""}${v} °C`} />
              <ChromeSlider label="Cloud cover shock" min={-0.5} max={0.5} step={0.05} value={k.d_cloud} onChange={set("d_cloud")} format={(v) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`} />
            </div>
          </GlassCard>
        </Reveal>
        <Reveal className="lg:col-span-4" delay={0.06}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker={`Result · ${k.horizon === "day" ? "selected day" : "7 days"}`} title="Scenario vs today"
              right={<span className="font-mono text-[0.6rem] uppercase tracking-widest text-chrome-muted">{loading ? "Re-forecasting…" : error ? "API error" : "Median of scenarios"}</span>} />
            <div className={`grid grid-cols-2 gap-3 sm:grid-cols-5 ${loading ? "opacity-60" : ""}`}>
              {KPI_META.map((m) => {
                const v = data?.kpis[m.key];
                const delta = v ? v.scenario - v.base : 0;
                const good = m.lowerBetter ? delta < 0 : delta > 0;
                return (
                  <div key={m.key} className="rounded-2xl border border-white/10 bg-black/30 p-3">
                    <div className="mono-label text-[0.56rem]">{m.label}</div>
                    <div className="mt-1 font-display text-xl tabular-nums text-chrome">{v ? `${v.scenario.toLocaleString("en-IN", { maximumFractionDigits: m.digits })}${m.unit}` : "–"}</div>
                    <div className={`font-mono text-[0.62rem] tabular-nums ${Math.abs(delta) < 1e-6 ? "text-chrome-muted" : good ? "text-emerald-300/90" : "text-laser-spec"}`}>
                      {v ? `${delta >= 0 ? "+" : "−"}${Math.abs(delta).toLocaleString("en-IN", { maximumFractionDigits: m.digits })}${m.unit}` : ""}
                    </div>
                    {v && <div className="mt-1 font-mono text-[0.55rem] text-chrome-muted">90%: {v.p5.toFixed(m.digits)}–{v.p95.toFixed(m.digits)}</div>}
                  </div>
                );
              })}
            </div>
            <div className="liquid-divider my-6" />
            <div className="mb-3 flex flex-wrap gap-4 font-mono text-[0.6rem] uppercase tracking-wider text-chrome-muted">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-chrome/50" />Balance today</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-laser-spec" />Balance in scenario</span>
              <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-laser-deep" />Grid import after battery (−)</span>
            </div>
            {data ? <SeriesChart data={data} /> : <div className="h-[240px] animate-pulse rounded-2xl bg-white/[0.04]" />}
            {error && <p className="mt-3 font-mono text-xs text-laser-spec">{error}</p>}
          </GlassCard>
        </Reveal>
      </div>
    </section>
  );
}
