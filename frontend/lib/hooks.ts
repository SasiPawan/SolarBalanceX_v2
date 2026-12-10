"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { api, demoWhatIf, type WhatIfParams, type WhatIfResult } from "./api";

/**
 * Tracks the pointer over an element and writes --mouse-x / --mouse-y (px, relative
 * to the element) as CSS variables. Updates are throttled to one per animation frame.
 */
export function useSpecularGlint<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const flush = () => {
      frame = 0;
      el.style.setProperty("--mouse-x", `${x}px`);
      el.style.setProperty("--mouse-y", `${y}px`);
    };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      x = e.clientX - r.left;
      y = e.clientY - r.top;
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const enter = () => el.style.setProperty("--glint-opacity", "1");
    const leave = () => el.style.setProperty("--glint-opacity", "0");
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);
  return ref;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export const fmt = {
  kw: (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v).toLocaleString("en-IN")}`),
  pct: (v: number | null | undefined, digits = 1) => (v == null ? "–" : `${(v * 100).toFixed(digits)}%`),
  signed: (v: number, digits = 0) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`,
};

// ------------------------------------------------------------------ what-if fetcher

export function useWhatIf(params: WhatIfParams | null, mode: "live" | "demo" | "off", delay = 300) {
  const key = params ? JSON.stringify(params) : "";
  const debounced = useDebounced(key, delay);
  const [data, setData] = useState<WhatIfResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!debounced || mode === "off") return;
    const p = JSON.parse(debounced) as WhatIfParams;
    if (mode === "demo") {
      setData(demoWhatIf(p));
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api
      .whatif(p, ac.signal)
      .then(setData)
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      })
      .finally(() => setLoading(false));
    return () => ac.abort();
  }, [debounced, mode]);

  return { data, loading, error };
}
