"use client";

import { motion } from "framer-motion";
import type { HourRow } from "@/lib/api";

/** Probability of a deficit for each hour; crimson where the deficit is more likely than not. */
export function DeficitBars({ hours }: { hours: HourRow[] }) {
  return (
    <div>
      <div className="relative flex h-40 items-end gap-[3px]">
        <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/25" style={{ bottom: "70%" }}>
          <span className="mono-label absolute -top-4 right-0 text-[0.55rem]">70% alert</span>
        </div>
        {hours.map((h, i) => {
          const p = h.p_deficit;
          const hot = p >= 0.5;
          return (
            <div key={h.hour} className="group relative flex h-full flex-1 items-end" data-interactive>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: Math.max(0.02, p) }}
                transition={{ type: "spring", stiffness: 180, damping: 22, delay: i * 0.012 }}
                className="h-full w-full origin-bottom rounded-t-[3px] will-change-transform"
                style={{
                  background: hot
                    ? "linear-gradient(180deg, #ff4d6d, #ff0a3c 40%, #99001f)"
                    : "linear-gradient(180deg, #e2e4e9, #6b717c)",
                  boxShadow: hot ? "0 0 10px rgba(255,10,60,0.45)" : "none",
                  opacity: hot ? 1 : 0.55,
                }}
              />
              <span className="pointer-events-none absolute -top-7 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[0.6rem] text-chrome opacity-0 transition-opacity group-hover:opacity-100">
                {String(h.hour).padStart(2, "0")}h · {(p * 100).toFixed(0)}%
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[0.6rem] text-chrome-muted">
        <span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>23h</span>
      </div>
    </div>
  );
}
