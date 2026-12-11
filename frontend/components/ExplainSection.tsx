"use client";

import { useMemo, useState } from "react";
import { ChromeSlider } from "./ChromeSlider";
import { GlassCard } from "./GlassCard";
import { Reveal } from "./TelemetryGrid";
import type { HourRow } from "@/lib/api";
import { linear, niceMax } from "@/lib/chart";
import { useDashboard } from "@/lib/store";

const DRIVER_ORDER = [
  "Cloud cover",
  "Forecast irradiance",
  "Holiday / semester break",
  "Humidity",
  "Last week's pattern",
  "Rain",
  "Season",
  "Sun position (clear-sky)",
  "Temperature",
  "Time of day",
  "Weekday / weekend",
  "Yesterday's pattern",
] as const;

const DRIVER_COLORS: Record<string, string> = {
  "Cloud cover": "#88CCEE",
  "Forecast irradiance": "#CC6677",
  "Holiday / semester break": "#DDCC77",
  Humidity: "#117733",
  "Last week's pattern": "#332288",
  Rain: "#AA4499",
  Season: "#44AA99",
  "Sun position (clear-sky)": "#999933",
  Temperature: "#882255",
  "Time of day": "#661100",
  "Weekday / weekend": "#888888",
  "Yesterday's pattern": "#6699CC",
};

const FALLBACK_COLORS = ["#88CCEE", "#CC6677", "#DDCC77", "#117733", "#332288", "#AA4499", "#44AA99", "#999933"];
const colorFor = (name: string, i: number) => DRIVER_COLORS[name] ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length];

function niceStep(span: number): number {
  const raw = span / 5;
  const p = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const r = raw / p;
  const m = r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10;
  return m * p;
}

function StackedShapChart({ hours }: { hours: HourRow[] }) {
  const [hover, setHover] = useState<{ hour: number; driver: string; kw: number } | null>(null);
  const w = 960;
  const h = 360;
  const p = { l: 58, r: 18, t: 18, b: 36 };

  const { drivers, stacks, minY, maxY, ticks, x, y, barW } = useMemo(() => {
    const namesSet = new Set<string>();
    hours.forEach((hr) => {
      if (hr.shap) Object.keys(hr.shap).forEach((k) => namesSet.add(k));
    });
    const list = [
      ...DRIVER_ORDER.filter((d) => namesSet.has(d)),
      ...[...namesSet].filter((d) => !(DRIVER_ORDER as readonly string[]).includes(d)).sort(),
    ];

    let minPos = 0;
    let maxPos = 0;
    const perHour = hours.map((hr) => {
      let pos = 0;
      let neg = 0;
      const segs: { driver: string; y0: number; y1: number; kw: number }[] = [];
      for (const d of list) {
        const v = hr.shap?.[d] ?? 0;
        if (Math.abs(v) < 0.05) continue;
        if (v >= 0) {
          segs.push({ driver: d, y0: pos, y1: pos + v, kw: v });
          pos += v;
        } else {
          segs.push({ driver: d, y0: neg + v, y1: neg, kw: v });
          neg += v;
        }
      }
      maxPos = Math.max(maxPos, pos);
      minPos = Math.min(minPos, neg);
      return { hour: hr.hour, segs };
    });

    const step = niceStep(Math.max(200, maxPos - minPos));
    const yLo = Math.floor(minPos / step) * step;
    const yHi = Math.ceil(maxPos / step) * step;
    const tks: number[] = [];
    for (let v = yLo; v <= yHi + 1e-6; v += step) tks.push(Math.round(v));

    const plotW = w - p.l - p.r;
    const slotW = plotW / 24;
    const bw = slotW * 0.72;
    const xFn = (hr: number) => p.l + (hr + 0.5) * slotW;
    const yFn = linear(yLo, yHi, h - p.b, p.t);

    return { drivers: list, stacks: perHour, minY: yLo, maxY: yHi, ticks: tks, x: xFn, y: yFn, barW: bw };
  }, [hours, p.b, p.l, p.r, p.t]);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="24-hour stacked SHAP balance attribution">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={p.l}
              x2={w - p.r}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "rgba(226,228,233,0.45)" : "rgba(226,228,233,0.08)"}
              strokeWidth={t === 0 ? 1.2 : 1}
            />
            <text x={p.l - 10} y={y(t) + 3.5} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">
              {t < 0 ? `−${Math.abs(t)}` : t}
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

        {[0, 5, 10, 15, 20].map((hr) => (
          <text key={hr} x={x(hr)} y={h - 14} textAnchor="middle" className="fill-chrome-muted font-mono text-[10px]">
            {hr}
          </text>
        ))}
        <text x={(p.l + w - p.r) / 2} y={h - 1} textAnchor="middle" className="fill-chrome-muted font-mono text-[11px]">
          hour
        </text>

        {stacks.map((col) =>
          col.segs.map((seg) => {
            const top = y(seg.y1);
            const bot = y(seg.y0);
            const idx = drivers.indexOf(seg.driver);
            return (
              <rect
                key={`${col.hour}-${seg.driver}`}
                x={x(col.hour) - barW / 2}
                y={top}
                width={barW}
                height={Math.max(1, bot - top)}
                fill={colorFor(seg.driver, idx)}
                opacity={hover && (hover.hour !== col.hour || hover.driver !== seg.driver) ? 0.72 : 0.96}
                onPointerEnter={() => setHover({ hour: col.hour, driver: seg.driver, kw: seg.kw })}
                onPointerLeave={() => setHover(null)}
              />
            );
          }),
        )}
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute top-2 z-20 rounded-xl border border-white/15 bg-black/85 px-3 py-2 font-mono text-xs text-chrome shadow-xl backdrop-blur"
          style={{ left: `${((x(hover.hour) / w) * 100).toFixed(1)}%`, transform: `translateX(${hover.hour > 16 ? "-105%" : "10%"})` }}
        >
          <div className="text-chrome-muted">{String(hover.hour).padStart(2, "0")}:00</div>
          <div className="mt-0.5 flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ background: colorFor(hover.driver, drivers.indexOf(hover.driver)) }} />
            <span>{hover.driver}:</span>
            <span className={hover.kw >= 0 ? "text-emerald-300" : "text-laser-spec"}>
              {hover.kw >= 0 ? "+" : "−"}
              {Math.abs(hover.kw).toFixed(1)} kW
            </span>
          </div>
        </div>
      )}

      {/* Legend matching Plotly's qualitative driver bar legend */}
      <div className="mt-4">
        <div className="mb-2 font-mono text-[0.65rem] text-chrome-muted">driver</div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-chrome-muted">
          {drivers.map((d, i) => (
            <span key={d} className="inline-flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-[2px]" style={{ background: colorFor(d, i) }} />
              <span>{d}</span>
            </span>
          ))}
        </div>
      </div>
      <span className="sr-only">
        Range {minY} to {maxY} kW
      </span>
    </div>
  );
}

function WaterfallChart({ row }: { row: HourRow }) {
  const [hover, setHover] = useState<{ label: string; value: number; total: number } | null>(null);
  const w = 960;
  const h = 380;
  const p = { l: 58, r: 18, t: 18, b: 108 };

  const model = useMemo(() => {
    const base = row.shap_base ?? 0;
    const entries = Object.entries(row.shap ?? {}).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const bars: { label: string; kind: "total" | "pos" | "neg"; y0: number; y1: number; delta: number; cum: number }[] = [];
    let running = base;
    bars.push({ label: "Average balance", kind: "total", y0: 0, y1: base, delta: base, cum: base });
    for (const [name, val] of entries) {
      const next = running + val;
      bars.push({
        label: name,
        kind: val >= 0 ? "pos" : "neg",
        y0: running,
        y1: next,
        delta: val,
        cum: next,
      });
      running = next;
    }
    bars.push({ label: "Forecast", kind: "total", y0: 0, y1: running, delta: running, cum: running });

    const allY = bars.flatMap((b) => [b.y0, b.y1, 0]);
    const minRaw = Math.min(...allY);
    const maxRaw = Math.max(...allY);
    const step = niceStep(Math.max(100, maxRaw - minRaw));
    const yLo = Math.floor(minRaw / step) * step;
    const yHi = Math.ceil(maxRaw / step) * step;
    const tks: number[] = [];
    for (let v = yLo; v <= yHi + 1e-6; v += step) tks.push(Math.round(v));

    const plotW = w - p.l - p.r;
    const slotW = plotW / bars.length;
    const bw = slotW * 0.72;
    const xFn = (i: number) => p.l + (i + 0.5) * slotW;
    const yFn = linear(yLo, yHi, h - p.b, p.t);

    return { bars, ticks: tks, x: xFn, y: yFn, bw, topTwo: entries.slice(0, 2) };
  }, [row, p.b, p.l, p.r, p.t]);

  const fillFor = (kind: "total" | "pos" | "neg") =>
    kind === "total" ? "#2B6CB0" : kind === "pos" ? "#2F855A" : "#C53030";

  const hrStr = `${String(row.hour).padStart(2, "0")}:00`;
  const first = model.topTwo[0];
  const second = model.topTwo[1];

  return (
    <div className="space-y-4">
      <div className="relative">
        <div className="mb-2 text-sm font-semibold text-chrome">{hrStr} — how the balance forecast is built (kW)</div>
        <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label={`Waterfall chart for ${hrStr}`}>
          {model.ticks.map((t) => (
            <g key={t}>
              <line
                x1={p.l}
                x2={w - p.r}
                y1={model.y(t)}
                y2={model.y(t)}
                stroke={t === 0 ? "rgba(226,228,233,0.45)" : "rgba(226,228,233,0.08)"}
              />
              <text x={p.l - 10} y={model.y(t) + 3.5} textAnchor="end" className="fill-chrome-muted font-mono text-[10px]">
                {t < 0 ? `−${Math.abs(t)}` : t}
              </text>
            </g>
          ))}

          {/* waterfall connectors */}
          {model.bars.slice(0, -1).map((b, i) => {
            const cy = model.y(b.cum);
            return (
              <line
                key={`c-${b.label}`}
                x1={model.x(i) + model.bw / 2}
                x2={model.x(i + 1) - model.bw / 2}
                y1={cy}
                y2={cy}
                stroke="rgba(226,228,233,0.35)"
                strokeWidth="1"
              />
            );
          })}

          {model.bars.map((b, i) => {
            const yTop = model.y(Math.max(b.y0, b.y1));
            const yBot = model.y(Math.min(b.y0, b.y1));
            const cx = model.x(i);
            return (
              <g key={b.label}>
                <rect
                  x={cx - model.bw / 2}
                  y={yTop}
                  width={model.bw}
                  height={Math.max(2, yBot - yTop)}
                  fill={fillFor(b.kind)}
                  opacity={hover && hover.label !== b.label ? 0.78 : 0.96}
                  onPointerEnter={() => setHover({ label: b.label, value: b.delta, total: b.cum })}
                  onPointerLeave={() => setHover(null)}
                />
                <text
                  x={cx}
                  y={h - p.b + 14}
                  textAnchor="start"
                  transform={`rotate(30 ${cx} ${h - p.b + 14})`}
                  className="fill-chrome-muted font-sans text-[10px]"
                >
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hover && (
          <div className="pointer-events-none absolute right-4 top-8 z-20 rounded-xl border border-white/15 bg-black/85 px-3 py-2 font-mono text-xs text-chrome shadow-xl backdrop-blur">
            <div className="text-chrome-muted">{hover.label}</div>
            <div className="mt-0.5">
              Delta:{" "}
              <span className={hover.value >= 0 ? "text-emerald-300" : "text-laser-spec"}>
                {hover.value >= 0 ? "+" : "−"}
                {Math.abs(hover.value).toFixed(1)} kW
              </span>
            </div>
            <div className="text-chrome-muted">Cumulative: {hover.total.toFixed(1)} kW</div>
          </div>
        )}
      </div>

      {first && second && (
        <div className="rounded-xl border border-[#2B6CB0]/40 bg-[#1a365d]/35 px-4 py-3 text-sm text-[#90cdf4]">
          At {hrStr} the biggest reason is <strong className="font-semibold text-white">{first[0]}</strong> (
          {first[1] >= 0 ? "+" : "−"}
          {Math.abs(Math.round(first[1]))} kW), followed by{" "}
          <strong className="font-semibold text-white">{second[0]}</strong> ({second[1] >= 0 ? "+" : "−"}
          {Math.abs(Math.round(second[1]))} kW).
        </div>
      )}
    </div>
  );
}

export function ExplainSection() {
  const { day } = useDashboard();
  const [inspectHour, setInspectHour] = useState(17);
  const hours = day?.hours ?? [];
  const selectedRow = hours.find((h) => h.hour === inspectHour) ?? hours[0];
  const hasShap = hours.some((h) => h.shap && Object.keys(h.shap).length > 0);
  const placeholder = niceMax(100);

  return (
    <section id="why" className="relative scroll-mt-16 px-5 py-24 sm:px-10">
      <Reveal className="mb-10">
        <div className="mono-label">03 · Explainability</div>
        <h2 className="mt-2 font-display text-4xl font-bold tracking-tight chrome-text sm:text-6xl">
          Why is each hour a surplus or a deficit?
        </h2>
        <p className="mt-3 max-w-3xl text-sm text-chrome-muted">
          Each bar shows how much a driver pushes the balance up (more surplus) or down (more deficit), measured against
          the model&apos;s average. This is SHAP for solar minus SHAP for demand, and it is exact because SHAP values
          add up.
        </p>
      </Reveal>

      <Reveal>
        <GlassCard className="p-6">
          {hasShap ? (
            <div className="space-y-8">
              <StackedShapChart hours={hours} />
              <div className="liquid-divider" />
              <div className="max-w-md">
                <ChromeSlider
                  label="Inspect one hour"
                  min={0}
                  max={23}
                  step={1}
                  value={inspectHour}
                  onChange={setInspectHour}
                  format={(v) => `${String(v).padStart(2, "0")}:00`}
                />
              </div>
              {selectedRow && <WaterfallChart row={selectedRow} />}
            </div>
          ) : (
            <div className="h-[340px] animate-pulse rounded-2xl bg-white/[0.04]" aria-label={`Loading ${placeholder}`} />
          )}
        </GlassCard>
      </Reveal>
    </section>
  );
}
