"""What-if analysis: PV size, battery, demand growth, load shifting, weather shocks."""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import config as C
from .coverage import kpis
from .data import cloud_to_ghi
from .forecasting import predict_quantiles, apply_spread, simulate, rho_for


def battery_dispatch(pv: np.ndarray, d: np.ndarray, cap_kwh: float, power_kw: float,
                     eff_rt: float = 0.9, soc0: float = 0.5):
    """Greedy self-consumption dispatch. Works on (n,) or (n, S) arrays.
    Returns effective PV used on-site (incl. via battery), grid import, spill (export/curtail)."""
    pv = np.atleast_2d(pv.T).T if pv.ndim == 1 else pv
    d = np.atleast_2d(d.T).T if d.ndim == 1 else d
    n, S = pv.shape
    if cap_kwh <= 0 or power_kw <= 0:
        used = np.minimum(pv, d)
        return used, d - used, pv - used, np.zeros((n, S))
    eta = np.sqrt(eff_rt)
    soc = np.full(S, soc0 * cap_kwh)
    used = np.zeros((n, S)); grid = np.zeros((n, S)); spill = np.zeros((n, S)); socs = np.zeros((n, S))
    for t in range(n):
        direct = np.minimum(pv[t], d[t])
        surplus = pv[t] - direct
        need = d[t] - direct
        charge = np.minimum.reduce([surplus, np.full(S, power_kw), (cap_kwh - soc) / eta])
        soc = soc + charge * eta
        discharge = np.minimum.reduce([need, np.full(S, power_kw), soc * eta])
        soc = soc - discharge / eta
        used[t] = direct + discharge
        grid[t] = need - discharge
        spill[t] = surplus - charge
        socs[t] = soc
    return used, grid, spill, socs


def shift_plan(pv_med: np.ndarray, d_med: np.ndarray, index: pd.DatetimeIndex, flex_share: float) -> np.ndarray:
    """Build a load-shift vector (kW) from the *forecast*: move `flex_share` of each day's
    daytime deficit-hour demand into that day's forecast surplus hours (capped by surplus)."""
    shift = np.zeros(len(d_med))
    if flex_share <= 0:
        return shift
    days = pd.Series(np.arange(len(index)), index=index).groupby(index.normalize())
    hours = index.hour.values
    for _, pos in days:
        pos = pos.values
        bal = pv_med[pos] - d_med[pos]
        donors = pos[(bal < 0) & (hours[pos] >= 7) & (hours[pos] <= 22)]
        receivers = pos[bal > 0]
        if len(donors) == 0 or len(receivers) == 0:
            continue
        movable = flex_share * d_med[donors]
        room = (pv_med[receivers] - d_med[receivers])
        total = min(movable.sum(), room.sum())
        if total <= 0:
            continue
        shift[donors] -= movable / movable.sum() * total
        shift[receivers] += room / room.sum() * total
    return shift


def reforecast(models_pv, models_d, X: pd.DataFrame, dep: dict, k_pv: float, k_d: float, pv_cap: float,
               d_temp: float = 0.0, d_cloud: float = 0.0, n_scen: int = 200, seed: int = 7):
    """Weather what-if: perturb the *forecast* weather and re-run the probabilistic models."""
    Xw = X.copy()
    Xw["temp_fc"] = Xw["temp_fc"] + d_temp
    Xw["cloud_fc"] = np.clip(Xw["cloud_fc"] + d_cloud, 0, 1)
    Xw["ghi_fc"] = cloud_to_ghi(Xw["ghi_clear"].values, Xw["cloud_fc"].values)
    Qp = apply_spread(predict_quantiles(models_pv, Xw, True, pv_cap), k_pv)
    Qd = apply_spread(predict_quantiles(models_d, Xw, False), k_d)
    pv_s, d_s = simulate(Qp, Qd, rho_for(Xw, dep), dep, n_scen=n_scen, seed=seed)
    return pv_s, d_s


def scenario_kpis(pv_s, d_s, cap_kwh, power_kw, eff=0.9):
    used, grid, spill, socs = battery_dispatch(pv_s, d_s, cap_kwh, power_kw, eff)
    dsum = d_s.sum(axis=0)
    cov = used.sum(axis=0) / dsum
    res = pd.DataFrame({
        "coverage_pct": 100 * cov,
        "grid_import_kwh": grid.sum(axis=0),
        "spilled_surplus_kwh": spill.sum(axis=0),
        "utilisation_pct": 100 * used.sum(axis=0) / np.maximum(pv_s.sum(axis=0), 1e-9),
        "deficit_hours": (grid > 1e-6).sum(axis=0),
    })
    return res, used, grid, spill, socs


def sizing_sweep(pv: np.ndarray, d: np.ndarray, pv_mults, batt_sizes, c_rate: float = 0.5) -> pd.DataFrame:
    rows = []
    for m in pv_mults:
        for b in batt_sizes:
            used, grid, spill, _ = battery_dispatch(pv * m, d, b, b * c_rate)
            rows.append({"PV multiplier": m, "Battery kWh": b,
                         "Hourly coverage %": 100 * used.sum() / d.sum(),
                         "Spilled surplus %": 100 * spill.sum() / max((pv * m).sum(), 1e-9)})
    return pd.DataFrame(rows)
