"""End-to-end training + evaluation pipeline (cached to artifacts/)."""
from __future__ import annotations

import hashlib
import time

import joblib
import numpy as np
import pandas as pd

from . import config as C
from .data import FEATURES, build_features
from . import forecasting as F
from . import metrics as M
from . import explain as X
from . import regimes as R


def _key(df: pd.DataFrame) -> str:
    h = hashlib.md5(pd.util.hash_pandas_object(df[["pv_kw", "demand_kw"]], index=True).values.tobytes()).hexdigest()
    return h[:10]


def split(feat: pd.DataFrame):
    if feat.index.min() < pd.Timestamp(C.TEST_START) < feat.index.max() - pd.Timedelta(days=30):
        cut = pd.Timestamp(C.TEST_START)
    else:                                         # user data: last 25% as test
        cut = feat.index[int(len(feat) * 0.75)].normalize()
    return feat[feat.index < cut], feat[feat.index >= cut]


def run(df: pd.DataFrame, force: bool = False, progress=None) -> dict:
    path = C.ARTIFACT_DIR / f"run_{_key(df)}.joblib"
    if path.exists() and not force:
        return joblib.load(path)

    def step(msg, frac):
        if progress:
            progress(msg, frac)

    t0 = time.time()
    pv_cap = float(df["pv_kw"].max() * 1.02)
    feat = build_features(df)
    train, test = split(feat)
    Xtr, Xte = train[FEATURES], test[FEATURES]

    step("Out-of-fold quantile forecasts (for the error-dependence model)...", 0.05)
    Qpv_oof, Qd_oof = F.oof_quantiles(train, FEATURES, pv_cap)
    day_tr = train["ghi_clear"].values >= F.DAYLIGHT_GHI
    k_pv = F.calibrate_spread(Qpv_oof, train["pv_kw"].values, day_tr)
    k_d = F.calibrate_spread(Qd_oof, train["demand_kw"].values)
    Qpv_oof, Qd_oof = F.apply_spread(Qpv_oof, k_pv), F.apply_spread(Qd_oof, k_d)

    step("Fitting the copula (error dependence) ...", 0.55)
    dep = F.fit_dependence(train, Qpv_oof, Qd_oof)

    step("Training final quantile models ...", 0.6)
    mpv = F.fit_quantile_models(Xtr, train["pv_kw"])
    md = F.fit_quantile_models(Xtr, train["demand_kw"])
    Qpv = F.apply_spread(F.predict_quantiles(mpv, Xte, True, pv_cap), k_pv)
    Qd = F.apply_spread(F.predict_quantiles(md, Xte, False), k_d)

    step("Simulating balance scenarios (coupled vs independent) ...", 0.75)
    rho = F.rho_for(test, dep)
    pv_c, d_c = F.simulate(Qpv, Qd, rho, dep)
    pv_i, d_i = F.simulate(Qpv, Qd, rho, dep, independent=True)
    sum_c = F.summarize_scenarios(pv_c, d_c, test.index)
    sum_i = F.summarize_scenarios(pv_i, d_i, test.index)

    step("Explainability: attribution, fidelity and stability ...", 0.85)
    attr = X.balance_attribution(mpv[0.5], md[0.5], Xte)
    background = Xtr.median()
    fid_pv = X.fidelity_deletion(mpv[0.5], Xte, background)
    fid_d = X.fidelity_deletion(md[0.5], Xte, background)
    seeds_pv = [mpv[0.5]] + [F.fit_quantile_models(Xtr, train["pv_kw"], [0.5], seed=s)[0.5] for s in (1, 2)]
    seeds_d = [md[0.5]] + [F.fit_quantile_models(Xtr, train["demand_kw"], [0.5], seed=s)[0.5] for s in (1, 2)]
    sample = Xte.sample(min(1500, len(Xte)), random_state=0)
    stab = pd.concat([X.stability(seeds_pv, sample).assign(model="PV"),
                      X.stability(seeds_d, sample).assign(model="Demand")])

    step("Discovering balance regimes ...", 0.95)
    reg = R.fit_regimes(train["balance_kw"], train)

    # evening ramp threshold = 90th percentile of historical 3h net-demand ramps
    net = (train["demand_kw"] - train["pv_kw"])
    ramps = (net.shift(-3) - net)[(train.index.hour >= 15) & (train.index.hour <= 18)]
    ramp_thr = float(np.nanpercentile(ramps.groupby(ramps.index.normalize()).max(), 90))

    res = {
        "df": df, "train": train, "test": test, "pv_cap": pv_cap,
        "models_pv": mpv, "models_d": md, "k_pv": k_pv, "k_d": k_d, "dep": dep,
        "Qpv": Qpv, "Qd": Qd,
        "pv_c": pv_c.astype(np.float32), "d_c": d_c.astype(np.float32),
        "pv_i": pv_i.astype(np.float32), "d_i": d_i.astype(np.float32),
        "sum_c": sum_c, "sum_i": sum_i, "attr": attr,
        "fid_pv": fid_pv, "fid_d": fid_d, "stability": stab,
        "regimes": reg, "ramp_threshold": ramp_thr,
        "scale_pv": M.seasonal_naive_scale(train["pv_kw"], mask=train["ghi_clear"].values >= F.DAYLIGHT_GHI), "scale_d": M.seasonal_naive_scale(train["demand_kw"]),
        "train_seconds": time.time() - t0,
    }
    joblib.dump(res, path, compress=3)
    step("Done", 1.0)
    return res


def evaluation(res: dict, cost_deficit: float = C.COST_DEFICIT, cost_surplus: float = C.COST_SURPLUS) -> dict:
    """All headline comparisons used by the dashboard and the report."""
    test = res["test"]
    y_pv, y_d, y_b = test["pv_kw"].values, test["demand_kw"].values, test["balance_kw"].values
    Qpv, Qd = res["Qpv"], res["Qd"]
    day = test["ghi_clear"].values >= F.DAYLIGHT_GHI

    # 1) classic accuracy
    acc = pd.DataFrame([
        {"target": "Solar (daylight hours)", "MAE kW": M.mae(y_pv[day], Qpv[day, 3]), "RMSE kW": M.rmse(y_pv[day], Qpv[day, 3]),
         "MASE": M.mase(y_pv[day], Qpv[day, 3], res["scale_pv"]), "Pinball": M.pinball(Qpv[day], y_pv[day]),
         "90% interval coverage": M.interval_stats(Qpv[day, 0], Qpv[day, -1], y_pv[day])["coverage"]},
        {"target": "Demand", "MAE kW": M.mae(y_d, Qd[:, 3]), "RMSE kW": M.rmse(y_d, Qd[:, 3]),
         "MASE": M.mase(y_d, Qd[:, 3], res["scale_d"]), "Pinball": M.pinball(Qd, y_d),
         "90% interval coverage": M.interval_stats(Qd[:, 0], Qd[:, -1], y_d)["coverage"]},
    ])

    # 2) balance uncertainty: naive subtraction vs independent MC vs coupled (copula) MC
    bal_c = res["pv_c"] - res["d_c"]
    bal_i = res["pv_i"] - res["d_i"]
    naive_lo, naive_hi = Qpv[:, 0] - Qd[:, -1], Qpv[:, -1] - Qd[:, 0]
    crps_c = M.crps_samples(bal_c, y_b)
    crps_i = M.crps_samples(bal_i, y_b)
    rows = []
    for name, lo, hi, crps in [
        ("Naive subtraction of intervals", naive_lo, naive_hi, None),
        ("Independent scenarios (rho = 0)", res["sum_i"]["bal_q05"].values, res["sum_i"]["bal_q95"].values, crps_i),
        ("Coupled scenarios (copula, ours)", res["sum_c"]["bal_q05"].values, res["sum_c"]["bal_q95"].values, crps_c),
    ]:
        st_all = M.interval_stats(lo, hi, y_b)
        st_day = M.interval_stats(lo[day], hi[day], y_b[day])
        rows.append({"method": name, "90% coverage (all)": st_all["coverage"], "avg width kW (all)": st_all["avg_width_kw"],
                     "90% coverage (daylight)": st_day["coverage"], "avg width kW (daylight)": st_day["avg_width_kw"],
                     "CRPS (daylight)": float(crps[day].mean()) if crps is not None else np.nan})
    bal_unc = pd.DataFrame(rows)
    dm_crps = M.diebold_mariano(crps_c[day], crps_i[day])

    # regime breakdown (where dependence is strongest)
    cr = F.cloud_regime(test["cloud_fc"].values)
    reg_rows = []
    for r in ["clear", "partly cloudy", "overcast"]:
        m = day & (cr == r)
        if m.sum() > 20:
            reg_rows.append({"cloud regime": r, "hours": int(m.sum()),
                             "CRPS independent": float(crps_i[m].mean()), "CRPS coupled": float(crps_c[m].mean()),
                             "width independent": float((res["sum_i"]["bal_q95"] - res["sum_i"]["bal_q05"]).values[m].mean()),
                             "width coupled": float((res["sum_c"]["bal_q95"] - res["sum_c"]["bal_q05"]).values[m].mean())})
    by_regime = pd.DataFrame(reg_rows)

    # 3) balance-sign (surplus / deficit) quality, daylight hours
    point_bal = Qpv[:, 3] - Qd[:, 3]
    p_point = (point_bal < 0).astype(float)
    tau = M.decision_threshold(cost_deficit, cost_surplus)
    sign_rows = []
    for name, p, thr in [("Point forecast sign", p_point, 0.5),
                         ("Independent P(deficit)", res["sum_i"]["p_deficit"].values, 0.5),
                         ("Coupled P(deficit)", res["sum_c"]["p_deficit"].values, 0.5),
                         (f"Coupled, cost-aware threshold ({1 - tau:.2f})", res["sum_c"]["p_deficit"].values, 1 - tau)]:
        s = M.sign_metrics(y_b[day], p[day], thr)
        s["Brier"] = M.brier(y_b[day], p[day])
        s["method"] = name
        sign_rows.append(s)
    sign = pd.DataFrame(sign_rows).set_index("method")

    # 4) value-oriented planning: how much grid energy to commit ahead for each hour
    actual_def = np.maximum(-y_b, 0)
    plan_point = np.maximum(-point_bal, 0)
    plan_c = np.percentile(np.maximum(-bal_c, 0), 100 * tau, axis=1)
    plan_i = np.percentile(np.maximum(-bal_i, 0), 100 * tau, axis=1)
    val_rows = []
    costs = {}
    for name, plan in [("Point forecast (accuracy-oriented)", plan_point),
                       ("Independent scenarios, cost-optimal quantile", plan_i),
                       ("Coupled scenarios, cost-optimal quantile (ours)", plan_c)]:
        c = M.planning_cost(plan, actual_def, cost_deficit, cost_surplus)
        costs[name] = c
        val_rows.append({"method": name, "RMSE of planned import kW": M.rmse(actual_def, plan),
                         "total cost (Rs)": float(c.sum()), "under-planned kWh": float(np.maximum(actual_def - plan, 0).sum())})
    value = pd.DataFrame(val_rows)
    names = list(costs)
    dm_cost = M.diebold_mariano(costs[names[2]], costs[names[0]])

    return {"accuracy": acc, "balance_uncertainty": bal_unc, "dm_crps": dm_crps, "by_regime": by_regime,
            "sign": sign, "value": value, "dm_cost": dm_cost, "tau": tau}
