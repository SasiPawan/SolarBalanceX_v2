"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { api, DEMO_META, demoDay, type DayData, type Meta } from "./api";

export type GlassSettings = {
  refraction: boolean;
  ior: number;
  dispersion: number;
  lightAngle: number; // degrees
  thickness: number;
};

export const DEFAULT_GLASS: GlassSettings = {
  refraction: true,
  ior: 1.52,
  dispersion: 0.08,
  lightAngle: 35,
  thickness: 2.5,
};

type Source = "connecting" | "loading-models" | "live" | "demo";

type Ctx = {
  source: Source;
  statusMessage: string;
  meta: Meta | null;
  date: string | null;
  setDate: (d: string) => void;
  day: DayData | null;
  dayLoading: boolean;
  glass: GlassSettings;
  setGlass: (patch: Partial<GlassSettings>) => void;
  headlineRef: RefObject<HTMLDivElement | null>;
  webglReady: boolean;
  setWebglReady: (v: boolean) => void;
};

const DashboardContext = createContext<Ctx | null>(null);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [source, setSource] = useState<Source>("connecting");
  const [statusMessage, setStatusMessage] = useState("Connecting to the forecasting API...");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [date, setDateState] = useState<string | null>(null);
  const [day, setDay] = useState<DayData | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [glass, setGlassState] = useState<GlassSettings>(DEFAULT_GLASS);
  const [webglReady, setWebglReady] = useState(false);
  const headlineRef = useRef<HTMLDivElement | null>(null);

  // 1) Find the API (wait while it trains), else fall back to labelled demo data.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const toDemo = () => {
      if (cancelled) return;
      const today = new Date();
      const iso = `2026-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      setSource("demo");
      setStatusMessage("API offline: showing demo data");
      setMeta({ ...DEMO_META, default_day: iso });
      setDateState((d) => d ?? iso);
    };

    const poll = async (attempt: number) => {
      try {
        const st = await api.status();
        if (cancelled) return;
        if (st.error) return toDemo();
        if (!st.ready) {
          setSource("loading-models");
          setStatusMessage(`${st.message} (${Math.round(st.progress * 100)}%)`);
          timer = setTimeout(() => poll(attempt + 1), 1500);
          return;
        }
        const m = await api.meta();
        if (cancelled) return;
        setMeta(m);
        setSource("live");
        setStatusMessage("Live model");
        setDateState((d) => d ?? m.default_day);
      } catch {
        if (attempt < 2) timer = setTimeout(() => poll(attempt + 1), 1200);
        else toDemo();
      }
    };
    poll(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // 2) Load the selected day.
  useEffect(() => {
    if (!date || (source !== "live" && source !== "demo")) return;
    if (source === "demo") {
      setDay(demoDay(date));
      return;
    }
    const ac = new AbortController();
    setDayLoading(true);
    api
      .day(date, 0, ac.signal)
      .then(setDay)
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setDay(demoDay(date));
      })
      .finally(() => setDayLoading(false));
    return () => ac.abort();
  }, [date, source]);

  const setGlass = useCallback((patch: Partial<GlassSettings>) => setGlassState((g) => ({ ...g, ...patch })), []);
  const setDate = useCallback((d: string) => setDateState(d), []);

  const value = useMemo<Ctx>(
    () => ({
      source,
      statusMessage,
      meta,
      date,
      setDate,
      day,
      dayLoading,
      glass,
      setGlass,
      headlineRef,
      webglReady,
      setWebglReady,
    }),
    [source, statusMessage, meta, date, setDate, day, dayLoading, glass, setGlass, webglReady],
  );

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): Ctx {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside <DashboardProvider>");
  return ctx;
}
