"""Coupled probabilistic forecasting of solar generation and demand.

Step 1  Quantile LightGBM models for PV and for demand (same day-ahead features).
Step 2  Out-of-fold (OOF) quantile forecasts on the training period -> PIT values
        -> normal scores. From these we estimate
          * rho:  how PV and demand forecast errors move together, per time-of-day x
                  cloud regime (a Gaussian copula), and
          * phi:  how errors persist from one hour to the next (AR(1)).
Step 3  Monte-Carlo scenarios of PV and demand that respect both marginals and the
        dependence. balance = PV - demand  ->  P(deficit) per hour.

The 'independent' mode (rho = 0) reproduces what most papers implicitly assume, so
the two can be compared fairly.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import lightgbm as lgb
from scipy.stats import norm

from . import config as C

LEVELS = np.array(C.QUANTILES)
DAYLIGHT_GHI = 20.0


# ---------------------------------------------------------------- quantile models
def fit_quantile_models(X: pd.DataFrame, y: pd.Series, quantiles=C.QUANTILES, seed=C.RANDOM_SEED):
    models = {}
    for q in quantiles:
        m = lgb.LGBMRegressor(objective="quantile", alpha=q, random_state=seed, **C.LGB_PARAMS)
        m.fit(X, y)
        models[q] = m
    return models


def fit_point_model(X, y, seed=C.RANDOM_SEED):
    m = lgb.LGBMRegressor(objective="regression_l1", random_state=seed, **C.LGB_PARAMS)
    m.fit(X, y)
    return m


def predict_quantiles(models: dict, X: pd.DataFrame, is_pv: bool, pv_cap: float | None = None) -> np.ndarray:
    Q = np.column_stack([models[q].predict(X) for q in sorted(models)])
    Q = np.sort(Q, axis=1)                                    # remove quantile crossing
    if is_pv:
        Q = np.clip(Q, 0, pv_cap if pv_cap else None)
        Q[X["ghi_clear"].values < DAYLIGHT_GHI] = 0.0           # no sun, no PV
    else:
        Q = np.clip(Q, 0, None)
    return Q


def calibrate_spread(Q: np.ndarray, y: np.ndarray, mask: np.ndarray | None = None, target: float = 0.90) -> float:
    """Find k so that stretching quantiles around the median by k gives the target
    coverage of the 5-95% interval on out-of-fold data (simple recalibration)."""
    if mask is None:
        mask = np.ones(len(y), bool)
    med = Q[mask, 3:4]
    best_k, best_gap = 1.0, 1e9
    for k in np.arange(0.8, 2.51, 0.02):
        Qk = med + k * (Q[mask] - med)
        cov = np.mean((y[mask] >= Qk[:, 0]) & (y[mask] <= Qk[:, -1]))
        if abs(cov - target) < best_gap:
            best_k, best_gap = float(k), abs(cov - target)
    return best_k


def apply_spread(Q: np.ndarray, k: float, floor0: bool = True) -> np.ndarray:
    med = Q[:, 3:4]
    out = med + k * (Q - med)
    return np.clip(out, 0, None) if floor0 else out


# ---------------------------------------------------------------- CDF helpers
def _extended(Q: np.ndarray):
    lo = Q[:, 0] - 1.5 * (Q[:, 2] - Q[:, 0]) - 1e-6
    hi = Q[:, -1] + 1.5 * (Q[:, -1] - Q[:, -3]) + 1e-6
    Qe = np.column_stack([lo, Q, hi])
    Le = np.concatenate([[0.001], LEVELS, [0.999]])
    return Qe, Le


def pit(y: np.ndarray, Q: np.ndarray) -> np.ndarray:
    """Probability integral transform of observations under piecewise-linear CDFs."""
    Qe, Le = _extended(Q)
    Qe = np.maximum.accumulate(Qe + np.arange(Qe.shape[1]) * 1e-9, axis=1)
    return np.array([np.interp(y[i], Qe[i], Le) for i in range(len(y))])


def inverse_cdf(u: np.ndarray, Q: np.ndarray) -> np.ndarray:
    """u: (n, S) uniforms -> samples (n, S) using each row's quantile function."""
    Qe, Le = _extended(Q)
    Qe = np.maximum.accumulate(Qe + np.arange(Qe.shape[1]) * 1e-9, axis=1)
    out = np.empty_like(u)
    for i in range(u.shape[0]):
        out[i] = np.interp(u[i], Le, Qe[i])
    return out


# ---------------------------------------------------------------- dependence model
def daypart(hour: np.ndarray) -> np.ndarray:
    return np.select([hour <= 10, hour <= 14], ["morning", "midday"], default="afternoon")


def cloud_regime(cloud_fc: np.ndarray) -> np.ndarray:
    return np.select([cloud_fc < 0.35, cloud_fc < 0.65], ["clear", "partly cloudy"], default="overcast")


def oof_quantiles(feat: pd.DataFrame, features: list[str], pv_cap: float, n_folds=C.N_FOLDS_OOF):
    """Contiguous-block out-of-fold quantile forecasts for PV and demand."""
    n = len(feat)
    folds = np.array_split(np.arange(n), n_folds)
    Qpv = np.zeros((n, len(LEVELS)))
    Qd = np.zeros((n, len(LEVELS)))
    X = feat[features]
    for idx in folds:
        mask = np.ones(n, bool)
        mask[idx] = False
        mp = fit_quantile_models(X[mask], feat["pv_kw"][mask])
        md = fit_quantile_models(X[mask], feat["demand_kw"][mask])
        Qpv[idx] = predict_quantiles(mp, X.iloc[idx], True, pv_cap)
        Qd[idx] = predict_quantiles(md, X.iloc[idx], False)
    return Qpv, Qd


def fit_dependence(feat: pd.DataFrame, Qpv: np.ndarray, Qd: np.ndarray, shrink: float = 60.0) -> dict:
    """Estimate copula correlations (by daypart x cloud regime) and AR(1) persistence."""
    day = feat["ghi_clear"].values >= DAYLIGHT_GHI
    u_pv = pit(feat["pv_kw"].values, Qpv)
    u_d = pit(feat["demand_kw"].values, Qd)
    z_pv = norm.ppf(np.clip(u_pv, 0.002, 0.998))
    z_d = norm.ppf(np.clip(u_d, 0.002, 0.998))

    global_rho = float(np.corrcoef(z_pv[day], z_d[day])[0, 1])
    dp = daypart(feat["hour"].values)
    cr = cloud_regime(feat["cloud_fc"].values)
    table = []
    rho_map = {}
    for p in ["morning", "midday", "afternoon"]:
        for r in ["clear", "partly cloudy", "overcast"]:
            m = day & (dp == p) & (cr == r)
            nobs = int(m.sum())
            raw = float(np.corrcoef(z_pv[m], z_d[m])[0, 1]) if nobs > 10 else global_rho
            rho = (nobs * raw + shrink * global_rho) / (nobs + shrink)
            rho_map[(p, r)] = rho
            table.append({"daypart": p, "cloud regime": r, "hours": nobs,
                          "raw correlation": round(raw, 3), "copula rho (shrunk)": round(rho, 3)})

    # hour-to-hour persistence of forecast errors (consecutive daylight hours for PV)
    consecutive = np.r_[False, np.diff(feat.index.values).astype("timedelta64[h]").astype(int) == 1]
    m_pv = consecutive & day & np.r_[False, day[:-1]]
    phi_pv = float(np.corrcoef(z_pv[1:][m_pv[1:]], z_pv[:-1][m_pv[1:]])[0, 1])
    phi_d = float(np.corrcoef(z_d[1:][consecutive[1:]], z_d[:-1][consecutive[1:]])[0, 1])
    return {"rho_map": rho_map, "global_rho": global_rho, "table": pd.DataFrame(table),
            "phi_pv": float(np.clip(phi_pv, 0, 0.98)), "phi_d": float(np.clip(phi_d, 0, 0.98)),
            "pit_pv": u_pv[day], "pit_d": u_d}


def rho_for(feat: pd.DataFrame, dep: dict) -> np.ndarray:
    dp = daypart(feat["hour"].values)
    cr = cloud_regime(feat["cloud_fc"].values)
    rho = np.array([dep["rho_map"][(p, r)] for p, r in zip(dp, cr)])
    rho[feat["ghi_clear"].values < DAYLIGHT_GHI] = 0.0
    return rho


# ---------------------------------------------------------------- scenarios
def _ar_normals(n: int, S: int, phi: float, rng) -> np.ndarray:
    e = rng.standard_normal((n, S))
    z = np.empty((n, S))
    z[0] = e[0]
    s = np.sqrt(1 - phi ** 2)
    for t in range(1, n):
        z[t] = phi * z[t - 1] + s * e[t]
    return z


def simulate(Qpv: np.ndarray, Qd: np.ndarray, rho: np.ndarray, dep: dict,
             n_scen: int = C.N_SCENARIOS, independent: bool = False, seed: int = C.RANDOM_SEED):
    """Return PV and demand scenario matrices of shape (hours, scenarios)."""
    rng = np.random.default_rng(seed)
    n = Qpv.shape[0]
    e1 = _ar_normals(n, n_scen, dep["phi_pv"], rng)
    e2 = _ar_normals(n, n_scen, dep["phi_d"], rng)
    r = np.zeros(n) if independent else rho
    z_pv = e1
    z_d = r[:, None] * e1 + np.sqrt(1 - r[:, None] ** 2) * e2
    pv = inverse_cdf(norm.cdf(z_pv), Qpv)
    d = inverse_cdf(norm.cdf(z_d), Qd)
    pv = np.clip(pv, 0, None)
    pv[Qpv[:, -1] <= 0] = 0.0
    d = np.clip(d, 0, None)
    return pv, d


def summarize_scenarios(pv_s: np.ndarray, d_s: np.ndarray, index: pd.DatetimeIndex) -> pd.DataFrame:
    bal = pv_s - d_s
    qs = np.percentile(bal, [5, 10, 25, 50, 75, 90, 95], axis=1).T
    out = pd.DataFrame(qs, index=index, columns=[f"bal_q{p:02d}" for p in [5, 10, 25, 50, 75, 90, 95]])
    out["bal_mean"] = bal.mean(axis=1)
    out["p_deficit"] = (bal < 0).mean(axis=1)
    out["p_surplus"] = 1 - out["p_deficit"]
    return out
