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
export type DataMode = "synthetic" | "upload";

type Ctx = {
  source: Source;
  statusMessage: string;
  progress: number;
  dataMode: DataMode;
  setDataMode: (m: DataMode) => void;
  uploadError: string | null;
  uploadedFileName: string | null;
  retrainModels: () => Promise<void>;
  switchToSynthetic: () => Promise<void>;
  uploadCsv: (file: File) => Promise<void>;
  costDeficit: number;
  setCostDeficit: (v: number) => void;
  costSurplus: number;
  setCostSurplus: (v: number) => void;
  showActual: boolean;
  setShowActual: (v: boolean) => void;
  geminiEnvConfigured: boolean;
  geminiEnabled: boolean;
  setGeminiEnabled: (v: boolean) => void;
  geminiLoading: boolean;
  geminiError: string | null;
  refreshGeminiAdvice: () => Promise<void>;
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
  const [progress, setProgress] = useState(0);
  const [dataMode, setDataMode] = useState<DataMode>("synthetic");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [costDeficit, setCostDeficitState] = useState(12);
  const [costSurplus, setCostSurplusState] = useState(4);
  const [showActual, setShowActual] = useState(true);
  const [geminiEnvConfigured, setGeminiEnvConfigured] = useState(false);
  const [geminiEnabled, setGeminiEnabled] = useState(false);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [meta, setMeta] = useState<Meta | null>(null);
  const [date, setDateState] = useState<string | null>(null);
  const [day, setDay] = useState<DayData | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [glass, setGlassState] = useState<GlassSettings>(DEFAULT_GLASS);
  const [webglReady, setWebglReady] = useState(false);
  const headlineRef = useRef<HTMLDivElement | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const startPolling = useCallback((resetDate = false) => {
    let cancelled = false;
    if (pollTimer.current) clearTimeout(pollTimer.current);

    const toDemo = () => {
      if (cancelled) return;
      const today = new Date();
      const iso = `2026-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      setSource("demo");
      setProgress(0);
      setStatusMessage("API offline: showing demo data");
      setMeta({ ...DEMO_META, default_day: iso });
      setDateState((d) => d ?? iso);
    };

    const poll = async (attempt: number) => {
      try {
        const st = await api.status();
        if (cancelled) return;
        setProgress(st.progress ?? 0);
        if (st.source) setDataMode(st.source);
        if (typeof st.gemini_env_configured === "boolean") {
          setGeminiEnvConfigured(st.gemini_env_configured);
          if (st.gemini_env_configured) setGeminiEnabled(true);
        }
        if (st.error) {
          setUploadError(st.error);
          return toDemo();
        }
        if (!st.ready) {
          setSource("loading-models");
          setStatusMessage(`${st.message} (${Math.round((st.progress ?? 0) * 100)}%)`);
          pollTimer.current = setTimeout(() => poll(attempt + 1), 1200);
          return;
        }
        const m = await api.meta();
        if (cancelled) return;
        setMeta(m);
        setSource("live");
        setProgress(1);
        setStatusMessage("Live model");
        setDateState((d) => (resetDate || !d || d < m.first_day || d > m.last_day ? m.default_day : d));
        setReloadSeq((s) => s + 1);
      } catch {
        if (attempt < 2) pollTimer.current = setTimeout(() => poll(attempt + 1), 1200);
        else toDemo();
      }
    };
    poll(0);

    return () => {
      cancelled = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, []);

  // 1) Find the API (wait while it trains), else fall back to labelled demo data.
  useEffect(() => startPolling(false), [startPolling]);

  // 2) Load the selected day (plus Gemini advice if enabled and configured in .env).
  useEffect(() => {
    if (!date || (source !== "live" && source !== "demo")) return;
    if (source === "demo") {
      setDay(demoDay(date));
      return;
    }
    const ac = new AbortController();
    setDayLoading(true);
    setGeminiError(null);
    api
      .day(date, 0, ac.signal)
      .then(async (baseDay) => {
        if (ac.signal.aborted) return;
        setDay(baseDay);
        if (geminiEnabled && geminiEnvConfigured) {
          setGeminiLoading(true);
          try {
            const adv = await api.advice(date, 0, ac.signal);
            if (ac.signal.aborted) return;
            setDay((prev) =>
              prev && prev.date === baseDay.date
                ? { ...prev, briefing: adv.briefing, plan: { ...prev.plan, actions: adv.actions } }
                : prev,
            );
            setGeminiError(adv.error);
          } catch (e: unknown) {
            if ((e as Error).name !== "AbortError") setGeminiError((e as Error).message);
          } finally {
            if (!ac.signal.aborted) setGeminiLoading(false);
          }
        }
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setDay(demoDay(date));
      })
      .finally(() => setDayLoading(false));
    return () => ac.abort();
  }, [date, source, reloadSeq, geminiEnabled, geminiEnvConfigured]);

  const refreshGeminiAdvice = useCallback(async () => {
    if (!date || source !== "live") return;
    setGeminiLoading(true);
    setGeminiError(null);
    try {
      const adv = await api.advice(date, 0);
      setDay((prev) => (prev ? { ...prev, briefing: adv.briefing, plan: { ...prev.plan, actions: adv.actions } } : prev));
      if (adv.gemini_active) {
        setGeminiEnvConfigured(true);
        setGeminiEnabled(true);
      }
      setGeminiError(adv.error);
    } catch (e: unknown) {
      setGeminiError((e as Error).message);
    } finally {
      setGeminiLoading(false);
    }
  }, [date, source]);

  const retrainModels = useCallback(async () => {
    setUploadError(null);
    setSource("loading-models");
    setProgress(0.02);
    setStatusMessage("Retraining models from scratch...");
    try {
      await api.retrain();
      startPolling(false);
    } catch (e: unknown) {
      setUploadError((e as Error).message);
    }
  }, [startPolling]);

  const switchToSynthetic = useCallback(async () => {
    setDataMode("synthetic");
    setUploadError(null);
    setUploadedFileName(null);
    try {
      const res = await api.useSynthetic();
      if (res.started) {
        setSource("loading-models");
        setProgress(0.02);
        setStatusMessage("Loading synthetic Bengaluru campus...");
      }
      startPolling(true);
    } catch (e: unknown) {
      setUploadError((e as Error).message);
    }
  }, [startPolling]);

  const uploadCsv = useCallback(
    async (file: File) => {
      setUploadError(null);
      setDataMode("upload");
      setUploadedFileName(file.name);
      try {
        await api.uploadCsv(file);
        setSource("loading-models");
        setProgress(0.02);
        setStatusMessage(`Training on ${file.name}...`);
        startPolling(true);
      } catch (e: unknown) {
        setUploadError((e as Error).message);
      }
    },
    [startPolling],
  );

  const setCostDeficit = useCallback((v: number) => {
    setCostDeficitState(Math.min(100, Math.max(1, Number(v.toFixed(2)))));
  }, []);

  const setCostSurplus = useCallback((v: number) => {
    setCostSurplusState(Math.min(100, Math.max(0.5, Number(v.toFixed(2)))));
  }, []);

  const setGlass = useCallback((patch: Partial<GlassSettings>) => setGlassState((g) => ({ ...g, ...patch })), []);
  const setDate = useCallback((d: string) => setDateState(d), []);

  const value = useMemo<Ctx>(
    () => ({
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
      geminiEnvConfigured,
      geminiEnabled,
      setGeminiEnabled,
      geminiLoading,
      geminiError,
      refreshGeminiAdvice,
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
    [
      source,
      statusMessage,
      progress,
      dataMode,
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
      geminiEnvConfigured,
      geminiEnabled,
      geminiLoading,
      geminiError,
      refreshGeminiAdvice,
      meta,
      date,
      setDate,
      day,
      dayLoading,
      glass,
      setGlass,
      webglReady,
    ],
  );

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): Ctx {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside <DashboardProvider>");
  return ctx;
}
