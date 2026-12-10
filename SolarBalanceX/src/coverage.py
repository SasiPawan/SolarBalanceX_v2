"""Forecast-time renewable coverage and utilisation indicators (with uncertainty)."""
from __future__ import annotations

import numpy as np
import pandas as pd


def kpis(pv: np.ndarray, d: np.ndarray) -> dict:
    """pv, d: 1-D hourly arrays (kW == kWh per hour)."""
    matched = np.minimum(pv, d)
    tot_pv, tot_d = pv.sum(), d.sum()
    annual_style = min(1.0, tot_pv / tot_d) if tot_d > 0 else np.nan
    hourly = matched.sum() / tot_d if tot_d > 0 else np.nan
    return {
        "hourly_coverage": hourly,                    # share of demand met by solar *in the same hour*
        "aggregate_coverage": annual_style,           # what a yearly/total balance would claim
        "gap_index": annual_style - hourly,           # how much the aggregate number overstates
        "utilisation": matched.sum() / tot_pv if tot_pv > 0 else np.nan,   # self-consumption
        "surplus_kwh": float(np.maximum(pv - d, 0).sum()),
        "deficit_kwh": float(np.maximum(d - pv, 0).sum()),
        "deficit_hours": int(np.sum(d > pv)),
        "solar_kwh": float(tot_pv), "demand_kwh": float(tot_d),
    }


def kpis_with_bands(pv_s: np.ndarray, d_s: np.ndarray, pct=(5, 50, 95)) -> pd.DataFrame:
    """KPIs computed for every scenario -> percentile bands."""
    rows = [kpis(pv_s[:, j], d_s[:, j]) for j in range(pv_s.shape[1])]
    df = pd.DataFrame(rows)
    return df.quantile([p / 100 for p in pct]).T.rename(columns=lambda c: f"p{int(round(c * 100))}")


def hourly_coverage_ratio(pv, d):
    return np.minimum(pv, d) / np.maximum(d, 1e-9)


def daily_table(index: pd.DatetimeIndex, pv: np.ndarray, d: np.ndarray) -> pd.DataFrame:
    df = pd.DataFrame({"pv": pv, "d": d}, index=index)
    df["matched"] = np.minimum(df.pv, df.d)
    df["surplus"] = np.maximum(df.pv - df.d, 0)
    df["deficit"] = np.maximum(df.d - df.pv, 0)
    g = df.resample("D").sum()
    g["hourly_coverage"] = g.matched / g.d
    g["aggregate_coverage"] = np.minimum(1, g.pv / g.d)
    g["gap_index"] = g.aggregate_coverage - g.hourly_coverage
    return g


def evening_ramp(pv_s: np.ndarray, d_s: np.ndarray, hours: np.ndarray, window: int = 3,
                 start: int = 15, end: int = 21) -> np.ndarray:
    """Largest 3-hour increase of net demand (demand - PV) between start and end hours.
    pv_s/d_s are (24, S) for one day; returns ramp per scenario (kW)."""
    net = d_s - pv_s
    sel = np.where((hours >= start) & (hours <= end))[0]
    best = np.full(net.shape[1], -np.inf)
    for i in sel:
        j = i + window
        if j < len(hours):
            best = np.maximum(best, net[j] - net[i])
    return best
