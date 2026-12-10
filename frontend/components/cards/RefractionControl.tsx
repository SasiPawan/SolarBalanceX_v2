"use client";

import { motion } from "framer-motion";
import { ChromeSlider } from "../ChromeSlider";
import { DEFAULT_GLASS, useDashboard } from "@/lib/store";

/** Live controls for the WebGL glass: refraction on/off, IOR, dispersion, thickness, light angle. */
export function RefractionControl() {
  const { glass, setGlass, webglReady } = useDashboard();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <button
        type="button"
        role="switch"
        aria-checked={glass.refraction}
        onClick={() => setGlass({ refraction: !glass.refraction })}
        className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-left transition-colors hover:border-white/20"
      >
        <span>
          <span className="block text-sm text-chrome">Glass refraction</span>
          <span className="mono-label">{glass.refraction ? "Transmission · on" : "Obsidian · opaque"}</span>
        </span>
        <span className={`relative h-6 w-11 rounded-full transition-colors duration-200 ${glass.refraction ? "bg-laser/80" : "bg-white/10"}`}>
          <motion.span
            animate={{ x: glass.refraction ? 20 : 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 32 }}
            className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full will-change-transform"
            style={{
              background: "conic-gradient(from 210deg, #fff, #a3a9b5, #4a4e58, #d8dce3, #fff)",
              boxShadow: "0 1px 3px rgba(0,0,0,0.8)",
            }}
          />
        </span>
      </button>
      <ChromeSlider label="Index of refraction" min={1} max={2.4} step={0.01} value={glass.ior}
        onChange={(ior) => setGlass({ ior })} format={(v) => v.toFixed(2)} />
      <ChromeSlider label="Dispersion" min={0} max={0.4} step={0.01} value={glass.dispersion}
        onChange={(dispersion) => setGlass({ dispersion })} format={(v) => v.toFixed(2)} />
      <ChromeSlider label="Thickness" min={0.5} max={5} step={0.1} value={glass.thickness}
        onChange={(thickness) => setGlass({ thickness })} format={(v) => v.toFixed(1)} />
      <ChromeSlider label="Light angle" min={0} max={360} step={1} value={glass.lightAngle}
        onChange={(lightAngle) => setGlass({ lightAngle })} format={(v) => `${v}°`} />
      <div className="mt-auto flex items-center justify-between">
        <span className="mono-label">{webglReady ? "WebGL · live" : "WebGL unavailable"}</span>
        <button type="button" onClick={() => setGlass(DEFAULT_GLASS)} className="mono-label rounded-full border border-white/10 px-3 py-1.5 hover:text-chrome">
          Reset
        </button>
      </div>
    </div>
  );
}
