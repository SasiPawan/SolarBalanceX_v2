"use client";

import { LayoutGroup, motion, useMotionValue, useSpring } from "framer-motion";
import { useEffect, useState } from "react";
import { useDashboard } from "@/lib/store";

export const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "telemetry", label: "Telemetry" },
  { id: "forecast", label: "Forecast" },
  { id: "why", label: "Why?" },
  { id: "lab", label: "What-if" },
  { id: "models", label: "Models" },
] as const;

/** Floating pill dock with a magnetic laser-crimson indicator that morphs between links. */
export function Navbar() {
  const [active, setActive] = useState<string>("overview");
  const [hovered, setHovered] = useState<string | null>(null);
  const { source, statusMessage } = useDashboard();
  const pullX = useMotionValue(0);
  const x = useSpring(pullX, { stiffness: 300, damping: 20, mass: 0.3 });

  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (vis) setActive(vis.target.id);
      },
      { rootMargin: "-35% 0px -55% 0px", threshold: [0, 0.25, 0.5, 1] },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  const current = hovered ?? active;
  const dot =
    source === "live" ? "bg-emerald-400" : source === "demo" ? "bg-amber-400" : "bg-laser animate-pulse";

  return (
    <header className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-3 lg:left-[304px]">
      <nav
        aria-label="Primary"
        className="glass pointer-events-auto flex max-w-full items-center gap-1 rounded-full !bg-[#08080c]/88 p-1.5 pl-3 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.95)] sm:pl-4"
        onPointerLeave={() => {
          setHovered(null);
          pullX.set(0);
        }}
      >
        <span aria-hidden className="glass-rim" />
        <a href="#overview" className="relative z-10 mr-1 flex shrink-0 items-center gap-2 sm:mr-2 font-display text-sm font-bold tracking-tight">
          <span className="relative grid h-5 w-5 place-items-center">
            <span className="absolute inset-0 rounded-full bg-laser/30 blur-[6px]" />
            <span className="h-2 w-2 rounded-full bg-laser laser-glow" />
          </span>
          <span className="chrome-text hidden sm:inline">SolarBalance‑X</span>
        </a>
        <LayoutGroup id="dock">
          <ul className="scrollbar-none relative z-10 flex min-w-0 items-center overflow-x-auto">
            {SECTIONS.map((s) => (
              <li key={s.id} className="relative">
                <a
                  href={`#${s.id}`}
                  aria-current={active === s.id ? "true" : undefined}
                  onPointerEnter={() => setHovered(s.id)}
                  onPointerMove={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    pullX.set(((e.clientX - r.left) / r.width - 0.5) * 10);
                  }}
                  className={`relative block whitespace-nowrap rounded-full px-2.5 py-2 font-mono text-[0.6rem] sm:text-[0.66rem] uppercase tracking-[0.16em] transition-colors sm:px-4 ${
                    current === s.id ? "text-white" : "text-chrome-muted hover:text-chrome"
                  }`}
                >
                  {current === s.id && (
                    <motion.span
                      layoutId="dock-pill"
                      style={{ x }}
                      transition={{ type: "spring", stiffness: 380, damping: 32, mass: 0.5 }}
                      className="absolute inset-0 -z-10 rounded-full bg-gradient-to-b from-laser-spec/90 via-laser to-laser-deep shadow-[0_0_18px_rgba(255,10,60,0.55),inset_0_1px_1px_rgba(255,255,255,0.5)]"
                    />
                  )}
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </LayoutGroup>
        <span
          title={statusMessage}
          className="relative z-10 ml-1 hidden items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-chrome-muted md:flex"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
          {source === "live" ? "Live" : source === "demo" ? "Demo data" : "Syncing"}
        </span>
      </nav>
    </header>
  );
}
