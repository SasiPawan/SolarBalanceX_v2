"use client";

import { useRef, useState } from "react";
import { GlassDatePicker } from "./GlassDatePicker";
import { useDashboard } from "@/lib/store";

function CostStepper({
  label,
  value,
  step,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const bump = (delta: number) => {
    const next = Math.min(max, Math.max(min, Number((value + delta).toFixed(2))));
    onChange(next);
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs leading-snug text-chrome-muted">{label}</label>
      <div className="flex items-center overflow-hidden rounded-xl border border-white/10 bg-black/40 transition-colors focus-within:border-laser/50">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value.toFixed(2) : "0.00"}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            if (!Number.isNaN(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
          }}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-chrome tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          onClick={() => bump(-step)}
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center border-l border-white/10 font-mono text-base text-chrome-muted transition-colors hover:bg-white/10 hover:text-chrome"
        >
          −
        </button>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          onClick={() => bump(step)}
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center border-l border-white/10 font-mono text-base text-chrome-muted transition-colors hover:bg-white/10 hover:text-chrome"
        >
          +
        </button>
      </div>
    </div>
  );
}

function SidebarBody() {
  const {
    source,
    statusMessage,
    progress,
    dataMode,
    setDataMode,
    uploadError,
    uploadedFileName,
    retrainModels,
    switchToSynthetic,
    uploadCsv,
    costDeficit,
    setCostDeficit,
    costSurplus,
    setCostSurplus,
    showActual,
    setShowActual,
    meta,
    date,
    setDate,
  } = useDashboard();
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = source === "loading-models" || source === "connecting";

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-5 py-6 scrollbar-none">
      {/* Brand */}
      <div>
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-xs shadow-[0_0_14px_rgba(251,191,36,0.45)]"
          >
            ☀
          </span>
          <h2 className="font-display text-xl font-bold tracking-tight text-chrome">SolarBalance-X</h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-chrome-muted">
          Balance-aware, uncertainty-calibrated, explainable solar–demand forecasting
        </p>
      </div>

      <div className="liquid-divider" />

      {/* Data source */}
      <div className="space-y-3">
        <div className="text-xs font-medium text-chrome">Data source</div>
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-chrome">
            <input
              type="radio"
              name="data-source"
              checked={dataMode === "synthetic"}
              onChange={() => void switchToSynthetic()}
              className="h-4 w-4 cursor-pointer accent-[#ff0a3c]"
            />
            <span>Synthetic Bengaluru campus (default)</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-chrome">
            <input
              type="radio"
              name="data-source"
              checked={dataMode === "upload"}
              onChange={() => {
                setDataMode("upload");
                fileRef.current?.click();
              }}
              className="h-4 w-4 cursor-pointer accent-[#ff0a3c]"
            />
            <span>Upload my CSV</span>
          </label>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void uploadCsv(f);
            e.target.value = "";
          }}
        />

        {dataMode === "upload" && (
          <div className="rounded-xl border border-dashed border-white/15 bg-black/30 p-3 text-xs">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full cursor-pointer rounded-lg border border-white/10 bg-white/5 px-3 py-2 font-mono text-[0.68rem] uppercase tracking-wider text-chrome transition-colors hover:bg-white/10"
            >
              {uploadedFileName ? `Replace (${uploadedFileName})` : "Choose hourly CSV"}
            </button>
            <p className="mt-2 text-[0.68rem] leading-relaxed text-chrome-muted">
              Columns: <code className="text-chrome">timestamp, pv_kw, demand_kw, temp, cloud</code>
            </p>
          </div>
        )}

        <button
          type="button"
          disabled={busy || source === "demo"}
          onClick={() => void retrainModels()}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2.5 text-xs font-medium text-chrome transition-colors hover:border-white/25 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span aria-hidden className={busy ? "inline-block animate-spin" : ""}>
            ↻
          </span>
          Retrain models from scratch
        </button>

        {busy && (
          <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/35 p-2.5">
            <div className="flex justify-between font-mono text-[0.65rem] text-chrome-muted">
              <span className="truncate">{statusMessage}</span>
              <span>{Math.round(progress * 100)}%</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-laser-deep to-laser transition-all duration-300"
                style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <p className="rounded-xl border border-laser/40 bg-laser/10 px-3 py-2 text-[0.7rem] text-laser-spec">
            {uploadError}
          </p>
        )}
      </div>

      <div className="liquid-divider" />

      {/* Decision costs */}
      <div className="space-y-3">
        <div className="text-sm font-semibold text-chrome">Decision costs (₹/kWh)</div>
        <CostStepper
          label="Under-planned deficit (short-notice top-up)"
          value={costDeficit}
          step={1}
          min={1}
          max={100}
          onChange={setCostDeficit}
        />
        <CostStepper
          label="Over-planned purchase (wasted)"
          value={costSurplus}
          step={0.5}
          min={0.5}
          max={100}
          onChange={setCostSurplus}
        />
      </div>

      <div className="liquid-divider" />

      {/* Forecast day + Evaluation mode */}
      <div className="space-y-3">
        <div className="text-xs font-medium text-chrome">Forecast day (&apos;tomorrow&apos;)</div>
        {meta && date ? (
          <GlassDatePicker value={date} min={meta.first_day} max={meta.last_day} onChange={setDate} placement="top" compact />
        ) : (
          <div className="h-14 animate-pulse rounded-2xl bg-white/[0.04]" />
        )}

        <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs leading-snug text-chrome">
          <input
            type="checkbox"
            checked={showActual}
            onChange={(e) => setShowActual(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-[#ff0a3c]"
          />
          <span>Show what actually happened (evaluation mode)</span>
        </label>
      </div>
    </div>
  );
}

export function Sidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      {/* Desktop fixed left sidebar */}
      <aside
        aria-label="Simulation controls"
        className="fixed inset-y-0 left-0 z-40 hidden w-[304px] border-r border-white/10 bg-[#09090d]/85 backdrop-blur-2xl lg:block"
      >
        <SidebarBody />
      </aside>

      {/* Mobile drawer toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen((o) => !o)}
        aria-expanded={mobileOpen}
        aria-label="Toggle controls sidebar"
        className="glass fixed bottom-5 left-5 z-50 flex cursor-pointer items-center gap-2 rounded-full !bg-[#0a0a0f]/90 px-4 py-2.5 font-mono text-[0.68rem] uppercase tracking-[0.16em] text-chrome shadow-2xl lg:hidden"
      >
        <span aria-hidden className="h-2 w-2 rounded-full bg-laser laser-glow" />
        {mobileOpen ? "Close controls" : "Controls"}
      </button>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-[304px] max-w-[88vw] border-r border-white/10 bg-[#09090d]/95 backdrop-blur-2xl">
            <SidebarBody />
          </aside>
        </div>
      )}
    </>
  );
}
