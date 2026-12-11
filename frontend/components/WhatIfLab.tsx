"use client";

import { useEffect, useMemo, useState } from "react";
import { ChromeSlider } from "./ChromeSlider";
import { GlassCard } from "./GlassCard";
import { Reveal } from "./TelemetryGrid";
import { api, demoSizing, type SizingMap, type WhatIfParams, type WhatIfResult } from "@/lib/api";
import { linear, niceMax } from "@/lib/chart";
import { useDebounced, useWhatIf } from "@/lib/hooks";
import { useDashboard } from "@/lib/store";

type Knobs = Omit<WhatIfParams, "date">;
const DEFAULTS: Knobs = {
  horizon: "day",
  pv_mult: 1,
  growth_pct: 0,
  battery_kwh: 0,
  battery_kw: 250,
  efficiency: 0.9,
  flex_pct: 0,
  d_temp: 0,
  d_cloud: 0,
};

const KPI_META: {
  key: keyof WhatIfResult["kpis"];
  label: string;
  unit: string;
  lowerBetter: boolean;
  digits: number;
}[] = [
  { key: "coverage_pct", label: "Hourly solar coverage", unit: "%", lowerBetter: false, digits: 1 },
  { key: "utilisation_pct", label: "Solar utilisation", unit: "%", lowerBetter: false, digits: 1 },
  { key: "grid_import_kwh", label: "Grid import", unit: " kWh", lowerBetter: true, digits: 1 },
  { key: "spilled_surplus_kwh", label: "Surplus exported/curtailed", unit: " kWh", lowerBetter: true, digits: 1 },
  { key: "deficit_hours", label: "Deficit hours", unit: "", lowerBetter: true, digits: 1 },
];

function polylinePath(pts: [number, number][]): string {
  if (!pts.length) return "";
  return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
}

function SeriesChart({ data, showSoc }: { data: WhatIfResult; showSoc: boolean }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 960;
  const h = 340;
  const p = { l: 58, r: showSoc ? 56 : 18, t: 18, b: 48 };

  const g = useMemo(() => {
    const s = data.series;
    const lim = niceMax(Math.max(100, ...s.flatMap((r) => [Math.abs(r.base), Math.abs(r.scenario), r.grid])));
    const socMax = niceMax(Math.max(100, ...s.map((r) => r.soc)));
    const x = linear(0, Math.max(1, s.length - 1), p.l, w - p.r);
    const y = linear(-lim, lim, h - p.b, p.t);
    const ySoc = linear(0, socMax, h - p.b, p.t);
    const line = (fn: (r: (typeof s)[number]) => number) => polylinePath(s.map((r, i) => [x(i), y(fn(r))]));
    const socLine = polylinePath(s.map((r, i) => [x(i), ySoc(r.soc)]));
    return {
      lim,
      socMax,
      x,
      y,
      ySoc,
      base: line((r) => r.base),
      scen: line((r) => r.scenario),
      grid: line((r) => -r.grid),
      soc: socLine,
      n: s.length,
    };
  }, [data, p.b, p.l, p.r, p.t]);

  const yTicks = [-g.lim, -g.lim / 2, 0, g.lim / 2, g.lim];
  const tickStep = g.n <= 24 ? 3 : g.n <= 24 * 7 ? 24 : Math.max(1, Math.floor(g.n / 8));
  const hv = hoverIdx != null ? data.series[hoverIdx] : null;

  return (
    <div className="space-y-3">
      <div className="relative">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-auto w-full"
          role="img"
          aria-label="Scenario balance compared with today"
          onPointerLeave={() => setHoverIdx(null)}
          onPointerMove={(e) => {
            if (!g.n) return;
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * w;
            const idx = Math.round(((px - p.l) / (w - p.l - p.r)) * (g.n - 1));
            setHoverIdx(Math.max(0, Math.min(g.n - 1, idx)));
          }}
        >
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={p.l}
                x2={w - p.r}
                y1={g.y(t)}
                y2={g.y(t)}
                stroke={t === 0 ? "rgba(160,174,192,0.75)" : "rgba(226,228,233,0.08)"}
                strokeWidth={t === 0 ? 1.4 : 1}
              />
              <text x={p.l - 10} y={g.y(t) + 3.5} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">
                {t < 0 ? `−${Math.abs(Math.round(t))}` : Math.round(t)}
              </text>
            </g>
          ))}

          <text
            x={16}
            y={(p.t + h - p.b) / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${(p.t + h - p.b) / 2})`}
            className="fill-chrome-muted font-mono text-[11px]"
          >
            kW
          </text>

          {showSoc && (
            <text
              x={w - 14}
              y={(p.t + h - p.b) / 2}
              textAnchor="middle"
              transform={`rotate(90 ${w - 14} ${(p.t + h - p.b) / 2})`}
              className="fill-emerald-300 font-mono text-[10px]"
            >
              kWh
            </text>
          )}

          {data.series.map((r, i) => {
            if (i % tickStep !== 0) return null;
            const hrText = g.n <= 24 ? `${r.t.slice(11, 16)}` : r.t.slice(5, 10);
            const sub = i === 0 && g.n <= 24 ? r.t.slice(0, 10) : "";
            return (
              <g key={r.t}>
                <text x={g.x(i)} y={h - 24} textAnchor="middle" className="fill-chrome-muted font-mono text-[10px]">
                  {hrText}
                </text>
                {sub && (
                  <text x={g.x(i)} y={h - 10} textAnchor="middle" className="fill-chrome-muted font-mono text-[9px]">
                    {sub}
                  </text>
                )}
              </g>
            );
          })}

          <path d={g.base} fill="none" stroke="#718096" strokeWidth="1.6" />
          <path d={g.scen} fill="none" stroke="#2B6CB0" strokeWidth="2.6" />
          <path d={g.grid} fill="none" stroke="#C53030" strokeWidth="1.8" strokeDasharray="3 4" />
          {showSoc && <path d={g.soc} fill="none" stroke="#2F855A" strokeWidth="1.8" />}

          {hv && hoverIdx != null && (
            <g>
              <line x1={g.x(hoverIdx)} x2={g.x(hoverIdx)} y1={p.t} y2={h - p.b} stroke="rgba(255,255,255,0.28)" />
              <circle cx={g.x(hoverIdx)} cy={g.y(hv.scenario)} r="4" fill="#2B6CB0" stroke="#fff" strokeWidth="1.4" />
            </g>
          )}
        </svg>

        {hv && hoverIdx != null && (
          <div
            className="pointer-events-none absolute top-2 z-20 rounded-xl border border-white/15 bg-black/85 px-3 py-2 font-mono text-[0.68rem] text-chrome shadow-xl backdrop-blur"
            style={{
              left: `${((g.x(hoverIdx) / w) * 100).toFixed(1)}%`,
              transform: `translateX(${hoverIdx > g.n * 0.65 ? "-105%" : "8%"})`,
            }}
          >
            <div className="text-chrome-muted">{hv.t.replace("T", " ")}</div>
            <div>Today: {Math.round(hv.base)} kW</div>
            <div className="text-[#63b3ed]">Scenario: {Math.round(hv.scenario)} kW</div>
            <div className="text-[#fc8181]">Grid import: {Math.round(hv.grid)} kW</div>
            {showSoc && <div className="text-emerald-300">Battery SoC: {Math.round(hv.soc)} kWh</div>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-6 text-xs text-chrome-muted">
        <span className="inline-flex items-center gap-2">
          <span className="h-0.5 w-6 bg-[#718096]" />
          Balance today (median)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-[2.5px] w-6 bg-[#2B6CB0]" />
          Balance in scenario (median)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-0 w-6 border-t-2 border-dotted border-[#C53030]" />
          Grid import after battery (−)
        </span>
        {showSoc && (
          <span className="inline-flex items-center gap-2">
            <span className="h-0.5 w-6 bg-[#2F855A]" />
            Battery state of charge (kWh)
          </span>
        )}
      </div>
    </div>
  );
}

const YLGN_STOPS: [number, [number, number, number]][] = [
  [0.0, [255, 255, 229]],
  [0.25, [217, 240, 163]],
  [0.5, [120, 198, 121]],
  [0.75, [35, 132, 67]],
  [1.0, [0, 69, 41]],
];

function ylgnColor(val: number, min: number, max: number): { bg: string; darkText: boolean } {
  const t = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5;
  let i = 0;
  while (i < YLGN_STOPS.length - 2 && t > YLGN_STOPS[i + 1][0]) i++;
  const [t0, c0] = YLGN_STOPS[i];
  const [t1, c1] = YLGN_STOPS[i + 1];
  const f = (t - t0) / Math.max(1e-6, t1 - t0);
  const rgb = [
    Math.round(c0[0] + f * (c1[0] - c0[0])),
    Math.round(c0[1] + f * (c1[1] - c0[1])),
    Math.round(c0[2] + f * (c1[2] - c0[2])),
  ];
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return { bg: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`, darkText: lum > 0.52 };
}

function SizingHeatmap({ map }: { map: SizingMap }) {
  const [hover, setHover] = useState<{ pv: number; batt: number; cov: number } | null>(null);
  const all = map.grid.flat();
  const min = Math.min(...all);
  const max = Math.max(...all);

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-lg font-semibold text-chrome">
          Sizing map: how solar capacity and battery size change hourly coverage
        </h3>
        <p className="mt-0.5 text-xs text-chrome-muted">
          Uses the observed test-period profiles, with battery power at 0.5C.
        </p>
      </div>

      <div className="flex items-stretch gap-4 overflow-x-auto pb-2">
        <div className="flex min-w-[600px] flex-1 flex-col">
          <div className="flex flex-1">
            {/* Y axis label */}
            <div className="flex w-7 shrink-0 items-center justify-center">
              <span className="-rotate-90 whitespace-nowrap font-mono text-[11px] text-chrome-muted">Battery kWh</span>
            </div>
            {/* Y ticks */}
            <div className="flex w-12 shrink-0 flex-col justify-around pr-2 text-right font-mono text-[11px] text-chrome-muted">
              {map.batt_sizes.map((b) => (
                <span key={b}>{b}</span>
              ))}
            </div>
            {/* Matrix */}
            <div className="grid flex-1 overflow-hidden rounded-sm" style={{ gridTemplateRows: `repeat(${map.batt_sizes.length}, minmax(44px, 1fr))` }}>
              {map.batt_sizes.map((b, ri) => (
                <div
                  key={b}
                  className="grid"
                  style={{ gridTemplateColumns: `repeat(${map.pv_mults.length}, minmax(54px, 1fr))` }}
                >
                  {map.pv_mults.map((m, ci) => {
                    const v = map.grid[ri][ci];
                    const { bg, darkText } = ylgnColor(v, min, max);
                    return (
                      <div
                        key={m}
                        onPointerEnter={() => setHover({ pv: m, batt: b, cov: v })}
                        onPointerLeave={() => setHover(null)}
                        className="flex items-center justify-center font-sans text-xs font-medium tabular-nums transition-opacity"
                        style={{ backgroundColor: bg, color: darkText ? "#1a202c" : "#ffffff" }}
                      >
                        {Math.round(v)}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* X ticks */}
          <div className="mt-2 flex pl-[76px]">
            <div
              className="grid flex-1 text-center font-mono text-[11px] text-chrome-muted"
              style={{ gridTemplateColumns: `repeat(${map.pv_mults.length}, minmax(54px, 1fr))` }}
            >
              {map.pv_mults.map((m) => (
                <span key={m}>{m}</span>
              ))}
            </div>
          </div>
          <div className="mt-1 pl-[76px] text-center font-mono text-[11px] text-chrome-muted">PV multiplier</div>
        </div>

        {/* Colorbar */}
        <div className="flex shrink-0 flex-col items-center justify-between py-2">
          <span className="font-mono text-[11px] text-chrome-muted">coverage %</span>
          <div className="my-2 flex flex-1 items-stretch gap-2">
            <div
              className="w-4 rounded-sm"
              style={{
                background: "linear-gradient(180deg, rgb(0,69,41) 0%, rgb(35,132,67) 25%, rgb(120,198,121) 50%, rgb(217,240,163) 75%, rgb(255,255,229) 100%)",
              }}
            />
            <div className="flex flex-col justify-between font-mono text-[10px] text-chrome-muted">
              <span>{Math.round(max)}</span>
              <span>{Math.round((min + max) / 2)}</span>
              <span>{Math.round(min)}</span>
            </div>
          </div>
          <span className="h-4 font-mono text-[10px] text-chrome">
            {hover ? `${hover.pv}× · ${hover.batt} kWh → ${hover.cov.toFixed(1)}%` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}

export function WhatIfLab() {
  const { date, source } = useDashboard();
  const [k, setK] = useState<Knobs>(DEFAULTS);
  const set = <K extends keyof Knobs>(key: K) => (v: Knobs[K]) => setK((s) => ({ ...s, [key]: v }));
  const { data, loading, error } = useWhatIf(
    date ? { ...k, date } : null,
    source === "live" ? "live" : source === "demo" ? "demo" : "off",
    350,
  );

  const [sizing, setSizing] = useState<SizingMap | null>(null);
  const growthDebounced = useDebounced(k.growth_pct, 300);
  useEffect(() => {
    if (source === "demo") {
      setSizing(demoSizing(growthDebounced));
      return;
    }
    if (source !== "live") return;
    const ac = new AbortController();
    api.sizing(growthDebounced, ac.signal).then(setSizing).catch(() => setSizing(demoSizing(growthDebounced)));
    return () => ac.abort();
  }, [source, growthDebounced]);

  return (
    <section id="lab" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
      <Reveal className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mono-label">04 · What-if lab</div>
          <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">
            What-if lab
          </h2>
          <p className="mt-3 max-w-xl text-sm text-chrome-muted">
            Every scenario is re-run through the probabilistic forecaster, so results come with uncertainty bands.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setK(DEFAULTS)}
          className="mono-label cursor-pointer rounded-full border border-white/15 px-4 py-2 transition-colors hover:border-white/30 hover:text-chrome"
        >
          Reset defaults
        </button>
      </Reveal>

      <Reveal>
        <GlassCard className="p-6">
          <div className="space-y-8">
            {/* 3-column slider grid matching Streamlit What-if lab */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              <div className="space-y-5">
                <div>
                  <label htmlFor="whatif-horizon" className="mono-label mb-1.5 block">
                    Horizon
                  </label>
                  <select
                    id="whatif-horizon"
                    value={k.horizon}
                    onChange={(e) => set("horizon")(e.target.value as Knobs["horizon"])}
                    className="w-full cursor-pointer rounded-xl border border-white/15 bg-black/45 px-3 py-2.5 text-sm text-chrome outline-none transition-colors focus:border-laser/60"
                  >
                    <option value="day" className="bg-[#0b0b0f]">
                      Selected day
                    </option>
                    <option value="week" className="bg-[#0b0b0f]">
                      Selected week
                    </option>
                    <option value="all" className="bg-[#0b0b0f]">
                      Whole test period
                    </option>
                  </select>
                </div>
                <ChromeSlider
                  label="Solar capacity multiplier"
                  min={0.25}
                  max={3}
                  step={0.05}
                  value={k.pv_mult}
                  onChange={set("pv_mult")}
                  format={(v) => v.toFixed(2)}
                />
                <ChromeSlider
                  label="Demand growth (%)"
                  min={-20}
                  max={50}
                  step={1}
                  value={k.growth_pct}
                  onChange={set("growth_pct")}
                  format={(v) => `${v}`}
                />
              </div>

              <div className="space-y-5">
                <ChromeSlider
                  label="Battery capacity (kWh)"
                  min={0}
                  max={4000}
                  step={100}
                  value={k.battery_kwh}
                  onChange={set("battery_kwh")}
                  format={(v) => `${v}`}
                />
                <ChromeSlider
                  label="Battery power (kW)"
                  min={0}
                  max={2000}
                  step={50}
                  value={k.battery_kw}
                  onChange={set("battery_kw")}
                  format={(v) => `${v}`}
                />
                <ChromeSlider
                  label="Round-trip efficiency"
                  min={0.7}
                  max={0.98}
                  step={0.01}
                  value={k.efficiency}
                  onChange={set("efficiency")}
                  format={(v) => v.toFixed(2)}
                />
              </div>

              <div className="space-y-5">
                <ChromeSlider
                  label="Flexible load shifted into surplus hours (%)"
                  min={0}
                  max={30}
                  step={1}
                  value={k.flex_pct}
                  onChange={set("flex_pct")}
                  format={(v) => `${v}`}
                />
                <ChromeSlider
                  label="Weather shock: temperature change (°C)"
                  min={-5}
                  max={5}
                  step={0.5}
                  value={k.d_temp}
                  onChange={set("d_temp")}
                  format={(v) => v.toFixed(2)}
                />
                <ChromeSlider
                  label="Weather shock: cloud cover change"
                  min={-0.5}
                  max={0.5}
                  step={0.05}
                  value={k.d_cloud}
                  onChange={set("d_cloud")}
                  format={(v) => v.toFixed(2)}
                />
              </div>
            </div>

            {/* 5 KPI metric cards */}
            <div className={`grid grid-cols-2 gap-4 sm:grid-cols-5 ${loading ? "opacity-60" : ""}`}>
              {KPI_META.map((m) => {
                const v = data?.kpis[m.key];
                const delta = v ? v.scenario - v.base : 0;
                const neutral = Math.abs(delta) < 1e-6;
                const good = m.lowerBetter ? delta < 0 : delta > 0;
                const pillClass = neutral
                  ? m.lowerBetter
                    ? "bg-[#C53030]/15 text-[#fc8181]"
                    : "bg-[#2F855A]/20 text-emerald-300"
                  : good
                    ? "bg-[#2F855A]/20 text-emerald-300"
                    : "bg-[#C53030]/15 text-[#fc8181]";
                const arrow = delta < 0 ? "↓" : "↑";
                return (
                  <div key={m.key} className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
                    <div className="text-xs text-chrome-muted">{m.label}</div>
                    <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-chrome">
                      {v
                        ? `${v.scenario.toLocaleString("en-IN", {
                            minimumFractionDigits: m.digits,
                            maximumFractionDigits: m.digits,
                          })}${m.unit}`
                        : "–"}
                    </div>
                    {v && (
                      <div className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[0.65rem] tabular-nums ${pillClass}`}>
                        <span>{arrow}</span>
                        <span>
                          {delta >= 0 ? "+" : "−"}
                          {Math.abs(delta).toLocaleString("en-IN", {
                            minimumFractionDigits: m.digits,
                            maximumFractionDigits: m.digits,
                          })}
                          {m.unit} vs today
                        </span>
                      </div>
                    )}
                    {v && (
                      <div className="mt-1.5 font-mono text-[0.65rem] text-chrome-muted">
                        90% band: {Math.round(v.p5)}–{Math.round(v.p95)}
                        {m.unit}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="liquid-divider" />

            {/* Balance line chart */}
            {data ? (
              <SeriesChart data={data} showSoc={k.battery_kwh > 0} />
            ) : (
              <div className="h-[320px] animate-pulse rounded-2xl bg-white/[0.04]" />
            )}

            {error && <p className="font-mono text-xs text-laser-spec">{error}</p>}

            <div className="liquid-divider" />

            {/* Sizing map heatmap */}
            {sizing ? (
              <SizingHeatmap map={sizing} />
            ) : (
              <div className="h-[280px] animate-pulse rounded-2xl bg-white/[0.04]" />
            )}
          </div>
        </GlassCard>
      </Reveal>
    </section>
  );
}
