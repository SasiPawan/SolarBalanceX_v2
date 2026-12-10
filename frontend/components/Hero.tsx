"use client";

import { motion } from "framer-motion";
import { useDashboard } from "@/lib/store";
import { ChromeButton } from "./ChromeButton";

export function Hero() {
  const { headlineRef, webglReady, meta, day, source } = useDashboard();
  const cov = day?.kpis.hourly_coverage.p50;
  const specs: [string, string][] = [
    ["Site", meta ? `${meta.site.latitude.toFixed(2)}°N ${meta.site.longitude.toFixed(2)}°E` : "—"],
    ["PV peak", meta ? `${Math.round(meta.pv_capacity_kw)} kWp` : "—"],
    ["Scenarios", meta ? `${meta.scenarios_per_hour}/hr` : "—"],
    ["Window", meta ? `${meta.first_day.slice(0, 7)} → ${meta.last_day.slice(0, 7)}` : "2026"],
    ["Coverage", cov != null ? `${(cov * 100).toFixed(1)}%` : "—"],
  ];

  return (
    <section id="overview" className="relative flex min-h-[100svh] flex-col justify-center px-5 pb-16 pt-32 sm:px-10">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
        className="mono-label flex flex-wrap items-center gap-3"
      >
        <span className="h-px w-10 bg-laser laser-glow" />
        SBX‑26 · Day‑ahead solar / demand balance telemetry
      </motion.div>

      {/* The WebGL layer paints the chrome headline exactly over this box, so the glass
          blobs refract it. Without WebGL, the DOM headline below is shown instead. */}
      <h1 className="sr-only">SolarBalance-X</h1>
      <div
        ref={headlineRef}
        aria-hidden
        className="relative mt-6 w-full max-w-[1500px] select-none"
        style={{ aspectRatio: "2400 / 900" }}
      >
        <div
          className="chrome-text absolute inset-0 flex flex-col justify-center font-display font-extrabold leading-[0.86] tracking-tight transition-opacity duration-700"
          style={{ fontSize: "clamp(2.8rem, 9.5vw, 13rem)", opacity: webglReady ? 0 : 1 }}
        >
          <span>SOLAR</span>
          <span>BALANCE·X</span>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-end">
        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.8 }}
          className="max-w-xl text-base leading-relaxed text-chrome-muted sm:text-lg"
        >
          Balance-aware, uncertainty-calibrated forecasts of rooftop solar against campus demand. Every hour of
          2026 comes with a probability of deficit, a 90% band, and the reasons behind it.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.8 }}
          className="flex flex-wrap items-center gap-4 lg:justify-end"
        >
          <ChromeButton href="#forecast">
            Open forecast
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" />
            </svg>
          </ChromeButton>
          <ChromeButton href="#lab" variant="ghost">
            What-if lab
          </ChromeButton>
        </motion.div>
      </div>

      <motion.dl
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5, duration: 1 }}
        className="mt-14 grid grid-cols-2 gap-x-8 gap-y-4 border-t border-white/10 pt-6 font-mono text-xs sm:grid-cols-5"
      >
        {specs.map(([k, v]) => (
          <div key={k}>
            <dt className="mono-label">{k}</dt>
            <dd className="mt-1 text-chrome tabular-nums">{v}</dd>
          </div>
        ))}
      </motion.dl>
      {source === "demo" && (
        <p className="mt-6 font-mono text-[0.7rem] text-amber-300/80">
          Showing demo data. Start the API with <code>uvicorn api:app --port 8000</code> in the SolarBalanceX folder for live forecasts.
        </p>
      )}
    </section>
  );
}
