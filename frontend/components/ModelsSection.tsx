"use client";

import { useEffect, useState } from "react";
import { CardHeader, GlassCard } from "./GlassCard";
import { Reveal } from "./TelemetryGrid";
import { api, type Evaluation } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { useDashboard } from "@/lib/store";

function Table({ rows }: { rows: Record<string, string | number | null>[] }) {
  if (!rows.length) return null;
  const cols = Object.keys(rows[0]);
  const cell = (v: string | number | null, c: string) =>
    v == null ? "–" : typeof v === "number" ? (c.toLowerCase().includes("coverage") ? `${(v * 100).toFixed(1)}%` : v.toLocaleString("en-IN", { maximumFractionDigits: 2 })) : v;
  return (
    <div className="scrollbar-none overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead>
          <tr>{cols.map((c) => <th key={c} className="mono-label pb-3 pr-4 font-normal">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-white/[0.06]">
              {cols.map((c, j) => (
                <td key={c} className={`py-2.5 pr-4 tabular-nums ${j === 0 ? "text-chrome" : "font-mono text-chrome-muted"} ${String(r[cols[0]]).includes("ours") ? "!text-laser-spec" : ""}`}>
                  {cell(r[c], c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ModelsSection() {
  const { source, meta, costDeficit, costSurplus } = useDashboard();
  const [ev, setEv] = useState<Evaluation | null>(null);
  const cd = useDebounced(costDeficit, 250);
  const cs = useDebounced(costSurplus, 250);
  useEffect(() => {
    if (source !== "live") return;
    const ac = new AbortController();
    api.evaluation(cd, cs, ac.signal).then(setEv).catch(() => undefined);
    return () => ac.abort();
  }, [source, cd, cs]);

  return (
    <section id="models" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
      <Reveal className="mb-10">
        <div className="mono-label">05 · Model evaluation</div>
        <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">Measured, not claimed.</h2>
        <p className="mt-3 max-w-xl text-sm text-chrome-muted">
          {meta ? `Trained on ${meta.train_period[0]} → ${meta.train_period[1]}, tested on every hour of ${meta.first_day.slice(0, 4)}.` : ""}
        </p>
      </Reveal>
      {source !== "live" ? (
        <GlassCard className="p-6"><p className="text-sm text-chrome-muted">Evaluation tables appear when the API is running.</p></GlassCard>
      ) : (
        <div className="grid gap-5">
          <Reveal><GlassCard className="p-6"><CardHeader kicker="Accuracy" title="Point and interval accuracy" />{ev ? <Table rows={ev.accuracy} /> : <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />}</GlassCard></Reveal>
          <Reveal delay={0.05}><GlassCard className="p-6"><CardHeader kicker="Uncertainty" title="Balance bands: naive vs independent vs coupled" />{ev ? <Table rows={ev.balance_uncertainty} /> : <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />}</GlassCard></Reveal>
          <Reveal delay={0.1}><GlassCard className="p-6"><CardHeader kicker="Value" title="Planning cost of each method" />{ev ? <Table rows={ev.value} /> : <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />}</GlassCard></Reveal>
        </div>
      )}
      <footer className="mt-24 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 font-mono text-[0.65rem] uppercase tracking-[0.18em] text-chrome-muted">
        <span>SolarBalance‑X · synthetic Bengaluru campus data</span>
        <span>Obsidian · Chrome · Laser crimson</span>
      </footer>
    </section>
  );
}
