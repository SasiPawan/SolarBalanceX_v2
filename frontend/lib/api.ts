// Typed client for SolarBalanceX/api.py, with a clearly-labelled demo fallback
// so the page still renders when the Python API is not running.

export type Band = { p5: number; p50: number; p95: number };

export type Meta = {
  first_day: string;
  last_day: string;
  default_day: string;
  pv_capacity_kw: number;
  train_period: [string, string];
  train_seconds: number;
  scenarios_per_hour: number;
  regimes: string[];
  site: { latitude: number; longitude: number; name: string };
};

export type HourRow = {
  hour: number;
  balance: { "05": number; "25": number; "50": number; "75": number; "95": number };
  p_deficit: number;
  pv: { q05: number; q50: number; q95: number };
  demand: { q05: number; q50: number; q95: number };
  actual: { pv: number | null; demand: number | null; balance: number | null };
  weather: { temp_fc: number; cloud_fc: number };
  drivers: { name: string; kw: number }[];
  shap_base?: number;
  shap?: Record<string, number>;
};

export type SizingMap = {
  pv_mults: number[];
  batt_sizes: number[];
  grid: number[][];
};

export type PlanAction = { action: string; why: string; confidence: string };

export type DayData = {
  date: string;
  regime: string;
  ramp: { alert: boolean; probability_pct: number; median_ramp_kw: number; threshold_kw: number; samples?: number[] };
  kpis: { hourly_coverage: Band; utilisation: Band; surplus_kwh: Band; deficit_kwh: Band };
  deficit_hours_p70: number;
  hours: HourRow[];
  plan: { actions: PlanAction[] } & Record<string, unknown>;
  briefing: { text: string; source: string; validated: boolean };
};

export type WhatIfParams = {
  date: string;
  horizon: "day" | "week" | "all";
  pv_mult: number;
  growth_pct: number;
  battery_kwh: number;
  battery_kw: number;
  efficiency: number;
  flex_pct: number;
  d_temp: number;
  d_cloud: number;
};

export type KpiDelta = { base: number; scenario: number; p5: number; p95: number };

export type WhatIfResult = {
  date: string;
  horizon: "day" | "week" | "all";
  kpis: Record<"coverage_pct" | "utilisation_pct" | "grid_import_kwh" | "spilled_surplus_kwh" | "deficit_hours", KpiDelta>;
  series: { t: string; base: number; scenario: number; grid: number; soc: number }[];
};

export type Evaluation = {
  accuracy: Record<string, string | number | null>[];
  balance_uncertainty: Record<string, string | number | null>[];
  value: Record<string, string | number | null>[];
};

export type Status = {
  ready: boolean;
  message: string;
  progress: number;
  error: string | null;
  source?: "synthetic" | "upload";
  gemini_env_configured?: boolean;
};

export type AdviceResponse = {
  actions: PlanAction[];
  briefing: { text: string; source: string; validated: boolean };
  gemini_active: boolean;
  error: string | null;
};

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(path, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

export const api = {
  status: (s?: AbortSignal) => get<Status>("/api/status", s),
  meta: (s?: AbortSignal) => get<Meta>("/api/meta", s),
  day: (date: string, batteryKwh = 0, s?: AbortSignal) =>
    get<DayData>(`/api/day?date=${encodeURIComponent(date)}&battery_kwh=${batteryKwh}`, s),
  evaluation: (costDeficit = 12, costSurplus = 4, s?: AbortSignal) =>
    get<Evaluation>(`/api/evaluation?cost_deficit=${costDeficit}&cost_surplus=${costSurplus}`, s),
  sizing: (growthPct = 0, s?: AbortSignal) =>
    get<SizingMap>(`/api/sizing?growth_pct=${growthPct}`, s),
  advice: async (date: string, batteryKwh = 0, signal?: AbortSignal): Promise<AdviceResponse> => {
    const r = await fetch("/api/advice", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date, battery_kwh: batteryKwh }),
      signal,
    });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return (await r.json()) as AdviceResponse;
  },
  retrain: async () => {
    const r = await fetch("/api/retrain", { method: "POST" });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return (await r.json()) as { started: boolean; message?: string };
  },
  useSynthetic: async () => {
    const r = await fetch("/api/source/synthetic", { method: "POST" });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return (await r.json()) as { started: boolean; source: string };
  },
  uploadCsv: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const r = await fetch("/api/upload", { method: "POST", body: form });
    if (!r.ok) {
      let msg = `${r.status}`;
      try {
        const j = await r.json();
        msg = j.detail ?? msg;
      } catch {
        msg = await r.text();
      }
      throw new Error(msg);
    }
    return (await r.json()) as { started: boolean; source: string; rows: number };
  },
  whatif: async (p: WhatIfParams, signal?: AbortSignal): Promise<WhatIfResult> => {
    const r = await fetch("/api/whatif", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(p),
      signal,
    });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return (await r.json()) as WhatIfResult;
  },
};

// ------------------------------------------------------------------ demo fallback
// Deterministic synthetic numbers, only used when the API is unreachable.
// The UI shows a "Demo data" badge whenever these are in use.

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const DEMO_META: Meta = {
  first_day: "2026-01-01",
  last_day: "2026-12-31",
  default_day: "2026-01-01",
  pv_capacity_kw: 1400,
  train_period: ["2023-01-08", "2025-12-31"],
  train_seconds: 0,
  scenarios_per_hour: 300,
  regimes: [],
  site: { latitude: 12.97, longitude: 77.59, name: "Bengaluru campus (synthetic)" },
};

export function demoDay(date: string): DayData {
  const d = new Date(`${date}T00:00:00`);
  const doy = Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000);
  const r = rng(doy * 7919 + 17);
  const cloud = 0.2 + 0.5 * Math.max(0, Math.sin(((doy - 120) / 365) * Math.PI * 2)) + 0.15 * r();
  const hours: HourRow[] = Array.from({ length: 24 }, (_, h) => {
    const sun = Math.max(0, Math.sin(((h - 6) / 12.5) * Math.PI));
    const pv = 1250 * sun * (1 - 0.7 * cloud) * (0.95 + 0.1 * r());
    const occ = Math.exp(-((h - 13) ** 2) / 18);
    const dem = 300 + 480 * occ + 120 * Math.exp(-((h - 21) ** 2) / 6) + 20 * r();
    const b = pv - dem;
    const w = 40 + 160 * sun * cloud + 25;
    const pDef = 1 / (1 + Math.exp(b / (w / 2.2)));
    return {
      hour: h,
      balance: { "05": b - 1.6 * w, "25": b - 0.6 * w, "50": b, "75": b + 0.6 * w, "95": b + 1.6 * w },
      p_deficit: Number(pDef.toFixed(3)),
      pv: { q05: Math.max(0, pv - w), q50: pv, q95: pv + w },
      demand: { q05: dem - 40, q50: dem, q95: dem + 40 },
      actual: { pv: pv * (0.92 + 0.16 * r()), demand: dem * (0.96 + 0.08 * r()), balance: b + (r() - 0.5) * w },
      weather: { temp_fc: 22 + 6 * sun, cloud_fc: Number(cloud.toFixed(2)) },
      drivers: [
        { name: "Forecast irradiance", kw: 300 * sun * (1 - cloud) },
        { name: "Time of day", kw: -120 * occ },
        { name: "Cloud cover", kw: -200 * sun * cloud },
      ],
      shap_base: -165,
      shap: {
        "Cloud cover": Number((40 - 160 * sun * cloud).toFixed(1)),
        "Forecast irradiance": Number((320 * sun * (1 - cloud) - 90).toFixed(1)),
        "Sun position (clear-sky)": Number((220 * sun - 30).toFixed(1)),
        "Last week's pattern": Number((65 * (1 - sun)).toFixed(1)),
        "Yesterday's pattern": Number((45 * (1 - 0.6 * sun)).toFixed(1)),
        "Weekday / weekend": 32,
        "Time of day": Number((-40 * occ).toFixed(1)),
        Temperature: Number((-28 * sun).toFixed(1)),
        Humidity: Number((-15 * cloud).toFixed(1)),
        "Holiday / semester break": 12,
        Rain: Number((-25 * Math.max(0, cloud - 0.5)).toFixed(1)),
        Season: 8,
      },
    };
  });
  const surplus = hours.reduce((a, h) => a + Math.max(0, h.balance["50"]), 0);
  const deficit = hours.reduce((a, h) => a + Math.max(0, -h.balance["50"]), 0);
  const cov = hours.reduce((a, h) => a + Math.min(h.pv.q50, h.demand.q50), 0) / hours.reduce((a, h) => a + h.demand.q50, 0);
  const band = (v: number, s: number): Band => ({ p5: v * (1 - s), p50: v, p95: v * (1 + s) });
  return {
    date,
    regime: cloud > 0.5 ? "Deficit day (cloudy / monsoon)" : "Duck-curve day (noon surplus, steep evening ramp)",
    ramp: {
      alert: cloud < 0.45,
      probability_pct: Math.round(100 * (1 - cloud)),
      median_ramp_kw: 520,
      threshold_kw: 618,
      samples: Array.from({ length: 300 }, () => Number((420 + (1 - cloud) * 180 + (r() - 0.5) * 260).toFixed(1))),
    },
    kpis: {
      hourly_coverage: band(cov, 0.05),
      utilisation: band(0.88, 0.04),
      surplus_kwh: band(surplus, 0.3),
      deficit_kwh: band(deficit, 0.08),
    },
    deficit_hours_p70: hours.filter((h) => h.p_deficit >= 0.7).length,
    hours,
    plan: { actions: [{ action: "Start the Python API to see the real action plan", why: "demo data", confidence: "Low" }] },
    briefing: {
      text: "**Demo data.** Start the SolarBalance-X API (`uvicorn api:app --port 8000`) to see the grounded briefing for this day.",
      source: "Demo",
      validated: false,
    },
  };
}

export function demoWhatIf(p: WhatIfParams): WhatIfResult {
  const day = demoDay(p.date);
  const series = day.hours.map((h) => {
    const base = h.balance["50"];
    const scenario = h.pv.q50 * p.pv_mult - h.demand.q50 * (1 + p.growth_pct / 100);
    return { t: `${p.date}T${String(h.hour).padStart(2, "0")}:00`, base, scenario, grid: Math.max(0, -scenario), soc: 0 };
  });
  const cov = (k: "base" | "scenario") =>
    (100 * series.reduce((a, s, i) => a + Math.min(day.hours[i].demand.q50, day.hours[i].demand.q50 + s[k]), 0)) /
    day.hours.reduce((a, h) => a + h.demand.q50, 0);
  const mk = (base: number, scenario: number): KpiDelta => ({ base, scenario, p5: scenario * 0.95, p95: scenario * 1.05 });
  const imp = (k: "base" | "scenario") => series.reduce((a, s) => a + Math.max(0, -s[k]), 0);
  const spill = (k: "base" | "scenario") => series.reduce((a, s) => a + Math.max(0, s[k]), 0);
  const hrs = (k: "base" | "scenario") => series.filter((s) => s[k] < 0).length;
  return {
    date: p.date,
    horizon: p.horizon,
    kpis: {
      coverage_pct: mk(cov("base"), cov("scenario")),
      utilisation_pct: mk(88, 88),
      grid_import_kwh: mk(imp("base"), Math.max(0, imp("scenario") - p.battery_kwh * p.efficiency * 0.8)),
      spilled_surplus_kwh: mk(spill("base"), Math.max(0, spill("scenario") - p.battery_kwh)),
      deficit_hours: mk(hrs("base"), hrs("scenario")),
    },
    series,
  };
}

export function demoSizing(growthPct = 0): SizingMap {
  const pv_mults = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0];
  const batt_sizes = [0, 500, 1000, 2000, 3000, 4000];
  const scale = 1 / (1 + growthPct / 100);
  const grid = batt_sizes.map((b) =>
    pv_mults.map((m) => {
      const base = 27 + 26 * (1 - Math.exp(-1.1 * Math.max(0, m - 0.4) * scale));
      const boost = (b / 4000) * 32 * Math.min(1, m / 1.8);
      return Number(Math.min(95, base + boost).toFixed(1));
    }),
  );
  return { pv_mults, batt_sizes, grid };
}
