"use client";

import { motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import { CardHeader, GlassCard } from "./GlassCard";
import { DeficitBars } from "./cards/DeficitBars";
import { Oscilloscope } from "./cards/Oscilloscope";
import { RefractionControl } from "./cards/RefractionControl";
import { RotaryKnob } from "./cards/RotaryKnob";
import type { DayData, HourRow } from "@/lib/api";
import { fmt, useWhatIf } from "@/lib/hooks";
import { useDashboard } from "@/lib/store";

export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Skeleton({ h = 160 }: { h?: number }) {
  return <div className="animate-pulse rounded-2xl bg-white/[0.04]" style={{ height: h }} />;
}

function BatteryCard({ date }: { date: string }) {
  const { source } = useDashboard();
  const [kwh, setKwh] = useState(1000);
  const { data, loading } = useWhatIf(
    {
      date, horizon: "day", pv_mult: 1, growth_pct: 0, battery_kwh: kwh, battery_kw: Math.max(50, kwh / 2),
      efficiency: 0.9, flex_pct: 0, d_temp: 0, d_cloud: 0,
    },
    source === "live" ? "live" : source === "demo" ? "demo" : "off",
  );
  const cov = data?.kpis.coverage_pct;
  const grid = data?.kpis.grid_import_kwh;
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-between gap-6">
      <div className="my-auto py-2">
        <RotaryKnob value={kwh} min={0} max={4000} step={100} onChange={setKwh} label="Battery capacity" unit="kWh" />
      </div>
      <div className="grid w-full shrink-0 grid-cols-2 gap-3">
        <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
          <div className="mono-label">Solar coverage</div>
          <div className={`mt-1 font-display text-xl tabular-nums ${loading ? "opacity-50" : ""}`}>
            {cov ? `${cov.scenario.toFixed(1)}%` : "–"}
          </div>
          <div className="font-mono text-[0.65rem] text-laser-spec">{cov ? `${fmt.signed(cov.scenario - cov.base, 1)} pts` : ""}</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-black/30 p-3">
          <div className="mono-label">Grid import</div>
          <div className={`mt-1 font-display text-xl tabular-nums ${loading ? "opacity-50" : ""}`}>
            {grid ? `${fmt.kw(grid.scenario)}` : "–"}
            <span className="ml-1 text-xs text-chrome-muted">kWh</span>
          </div>
          <div className="font-mono text-[0.65rem] text-laser-spec">{grid ? `${fmt.signed(grid.scenario - grid.base)} kWh` : ""}</div>
        </div>
      </div>
    </div>
  );
}

function KpiStack({ day }: { day: DayData }) {
  const k = day.kpis;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div>
        <div className="font-display text-5xl font-semibold tabular-nums chrome-text">{fmt.pct(k.hourly_coverage.p50)}</div>
        <div className="mono-label mt-1">
          Hourly solar coverage · 90% {fmt.pct(k.hourly_coverage.p5, 0)}–{fmt.pct(k.hourly_coverage.p95, 0)}
        </div>
      </div>
      <div className="liquid-divider" />
      <dl className="grid grid-cols-2 gap-3 font-mono text-xs">
        <div>
          <dt className="mono-label">Surplus</dt>
          <dd className="mt-1 text-base text-chrome">{fmt.kw(k.surplus_kwh.p50)} kWh</dd>
        </div>
        <div>
          <dt className="mono-label">Deficit</dt>
          <dd className="mt-1 text-base text-laser-spec">{fmt.kw(k.deficit_kwh.p50)} kWh</dd>
        </div>
        <div>
          <dt className="mono-label">Self-use</dt>
          <dd className="mt-1 text-base text-chrome">{fmt.pct(k.utilisation.p50)}</dd>
        </div>
        <div>
          <dt className="mono-label">Hrs P≥70%</dt>
          <dd className="mt-1 text-base text-chrome">{day.deficit_hours_p70}</dd>
        </div>
      </dl>
      <div className="mt-auto rounded-2xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs text-chrome">
        <div className="mono-label mb-1">Regime</div>
        {day.regime}
        {day.ramp.alert && (
          <div className="mt-2 flex items-center gap-2 text-laser-spec">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-laser laser-glow" />
            Evening ramp alert · {day.ramp.probability_pct}%
          </div>
        )}
      </div>
    </div>
  );
}

function DriverBars({ row, title }: { row?: HourRow; title: string }) {
  if (!row) return null;
  const max = Math.max(1, ...row.drivers.map((d) => Math.abs(d.kw)));
  return (
    <div>
      <div className="mono-label mb-3">{title}</div>
      <ul className="space-y-2.5">
        {row.drivers.map((d) => (
          <li key={d.name} className="grid grid-cols-[minmax(0,9rem)_1fr_3.5rem] items-center gap-3 text-xs">
            <span className="truncate text-chrome-muted">{d.name}</span>
            <span className="relative h-2 rounded-full bg-white/5">
              <span className="absolute left-1/2 top-[-3px] h-[14px] w-px bg-white/20" />
              <motion.span
                initial={{ scaleX: 0 }}
                animate={{ scaleX: Math.abs(d.kw) / max }}
                transition={{ type: "spring", stiffness: 160, damping: 22 }}
                className="absolute top-0 h-2 w-1/2 rounded-full will-change-transform"
                style={{
                  [d.kw >= 0 ? "left" : "right"]: "50%",
                  transformOrigin: d.kw >= 0 ? "left" : "right",
                  background: d.kw >= 0 ? "linear-gradient(90deg,#6b717c,#e2e4e9)" : "linear-gradient(270deg,#99001f,#ff0a3c)",
                }}
              />
            </span>
            <span className={`text-right font-mono tabular-nums ${d.kw >= 0 ? "text-chrome" : "text-laser-spec"}`}>
              {fmt.signed(d.kw)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TelemetryGrid() {
  const { day, date } = useDashboard();
  const hours = day?.hours ?? [];
  return (
    <section id="telemetry" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
      <Reveal className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mono-label">01 · Telemetry</div>
          <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">The day, in signal.</h2>
        </div>
        <p className="max-w-md text-sm text-chrome-muted">
          {day ? `Forecast for ${new Date(`${day.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.` : "Loading the forecast..."}{" "}
          Change the day in the Forecast section below.
        </p>
      </Reveal>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
        <Reveal className="md:col-span-2 lg:col-span-4">
          <GlassCard className="p-6">
            <CardHeader kicker="CH1 · Balance (kW)" title="Solar − demand oscilloscope"
              right={<span className="flex items-center gap-2 font-mono text-[0.6rem] uppercase tracking-widest text-laser-spec"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-laser" />Live</span>} />
            {hours.length ? <Oscilloscope hours={hours} /> : <Skeleton h={250} />}
          </GlassCard>
        </Reveal>

        <Reveal className="lg:col-span-2 lg:row-span-2" delay={0.08}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="CTRL · Storage" title="Battery what-if" />
            {date ? <BatteryCard date={date} /> : <Skeleton h={320} />}
          </GlassCard>
        </Reveal>

        <Reveal className="lg:col-span-2" delay={0.04}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="KPI · Coverage" title="Today at a glance" />
            {day ? <KpiStack day={day} /> : <Skeleton h={260} />}
          </GlassCard>
        </Reveal>

        <Reveal className="lg:col-span-2" delay={0.1}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="RISK · Hourly" title="Probability of deficit" />
            {hours.length ? <DeficitBars hours={hours} /> : <Skeleton h={180} />}
          </GlassCard>
        </Reveal>

        <Reveal className="md:col-span-2 lg:col-span-4" delay={0.04}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="SHAP · Balance drivers (kW)" title="Why this shape?" />
            {hours.length ? (
              <div className="grid gap-8 sm:grid-cols-2">
                <DriverBars row={hours.find((h) => h.hour === 12)} title="Noon · 12:00" />
                <DriverBars row={hours.find((h) => h.hour === 19)} title="Evening · 19:00" />
              </div>
            ) : (
              <Skeleton h={150} />
            )}
          </GlassCard>
        </Reveal>

        <Reveal className="md:col-span-2 lg:col-span-2" delay={0.12}>
          <GlassCard className="h-full p-6">
            <CardHeader kicker="OPTICS · WebGL" title="Refraction lab" />
            <RefractionControl />
          </GlassCard>
        </Reveal>
      </div>
    </section>
  );
}
