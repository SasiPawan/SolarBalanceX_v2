"""SolarBalance-X JSON API for the Liquid Glass (Next.js) frontend.

Run:   uvicorn api:app --port 8000        (or run run_api.py in VS Code)

It wraps the same pipeline as the Streamlit dashboard (src/pipeline.py), so both
front-ends show identical numbers. Models are trained once and cached in artifacts/.
"""
from __future__ import annotations

import io
import threading
from typing import Any

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from src import config as C
from src import coverage as COV
from src import pipeline as P
from src import recommend as REC
from src import regimes as RG
from src import whatif as WI
from src.data import FEATURES, generate_synthetic, load_user_csv

app = FastAPI(title="SolarBalance-X API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# ------------------------------------------------------------------ model state
_state: dict[str, Any] = {
    "res": None,
    "eval": None,
    "eval_costs": None,
    "source": "synthetic",
    "df": None,
    "error": None,
    "message": "Starting...",
    "progress": 0.0,
    "training": False,
}
_lock = threading.Lock()


def _load(df: pd.DataFrame | None = None, force: bool = False, source: str = "synthetic") -> None:
    def progress(msg: str, frac: float) -> None:
        _state["message"], _state["progress"] = msg, float(frac)

    with _lock:
        if _state["training"]:
            return
        _state["training"] = True
        _state["error"] = None
        _state["res"] = None
        _state["eval"] = None
        _state["eval_costs"] = None
        _state["progress"] = 0.02
        _state["message"] = "Preparing data..."
        _state["source"] = source

    try:
        data = df if df is not None else generate_synthetic()
        _state["df"] = data
        res_obj = P.run(data, force=force, progress=progress)
        _state["res"] = res_obj
        _state["message"], _state["progress"] = "Ready", 1.0
    except Exception as exc:  # surfaced through /api/status
        _state["error"] = str(exc)
    finally:
        with _lock:
            _state["training"] = False


@app.on_event("startup")
def _startup() -> None:
    threading.Thread(target=_load, daemon=True).start()


def res() -> dict:
    if _state["error"]:
        raise HTTPException(500, f"Model preparation failed: {_state['error']}")
    if _state["res"] is None:
        raise HTTPException(503, f"Models are still loading: {_state['message']}")
    return _state["res"]


# ------------------------------------------------------------------ helpers
def _r(x: Any, nd: int = 1) -> Any:
    if x is None:
        return None
    x = float(x)
    return None if not np.isfinite(x) else round(x, nd)


def _records(df: pd.DataFrame, nd: int = 3) -> list[dict]:
    out = []
    for row in df.to_dict(orient="records"):
        out.append({k: (_r(v, nd) if isinstance(v, (int, float, np.floating, np.integer)) and not isinstance(v, bool)
                        else v) for k, v in row.items()})
    return out


def _full_days(r: dict) -> list[pd.Timestamp]:
    idx = r["test"].index.normalize()
    counts = pd.Series(1, index=idx).groupby(level=0).size()
    return list(counts[counts == 24].index)


def _rows(r: dict, day: pd.Timestamp) -> np.ndarray:
    return np.where(r["test"].index.normalize() == day)[0]


def _resolve_day(r: dict, date: str | None) -> pd.Timestamp:
    days = _full_days(r)
    if not days:
        raise HTTPException(500, "No complete forecast days available")
    if date is None:
        target = pd.Timestamp.today().normalize()
    else:
        try:
            target = pd.Timestamp(date).normalize()
        except Exception:
            raise HTTPException(400, f"Invalid date: {date}")
    if target in days:
        return target
    return min(days, key=lambda d: abs(d - target))


def _ramp(r: dict, rows: np.ndarray) -> dict:
    hours = r["test"].index.hour.values[rows]
    ramp = COV.evening_ramp(r["pv_c"][rows], r["d_c"][rows], hours)
    thr = r["ramp_threshold"]
    p = float(np.mean(ramp > thr))
    return {"alert": p >= 0.5, "probability_pct": int(round(100 * p)),
            "median_ramp_kw": int(round(float(np.median(ramp)))), "threshold_kw": int(round(thr)),
            "samples": [round(float(x), 1) for x in ramp]}


# ------------------------------------------------------------------ endpoints
@app.get("/api/status")
def status() -> dict:
    return {"ready": _state["res"] is not None, "message": _state["message"],
            "progress": _state["progress"], "error": _state["error"],
            "source": _state["source"],
            "gemini_env_configured": bool(C.get_env("GEMINI_API_KEY"))}


@app.post("/api/retrain")
def retrain() -> dict:
    if _state["training"]:
        return {"started": False, "message": "Training already in progress"}
    df = _state["df"] if _state["source"] == "upload" and _state["df"] is not None else None
    threading.Thread(target=_load, kwargs={"df": df, "force": True, "source": _state["source"]}, daemon=True).start()
    return {"started": True}


@app.post("/api/source/synthetic")
def use_synthetic() -> dict:
    if _state["training"]:
        raise HTTPException(409, "Training already in progress")
    if _state["source"] == "synthetic" and _state["res"] is not None:
        return {"started": False, "source": "synthetic"}
    threading.Thread(target=_load, kwargs={"df": None, "force": False, "source": "synthetic"}, daemon=True).start()
    return {"started": True, "source": "synthetic"}


@app.post("/api/upload")
async def upload_csv(file: UploadFile = File(...)) -> dict:
    if _state["training"]:
        raise HTTPException(409, "Training already in progress")
    raw = await file.read()
    try:
        df = load_user_csv(io.BytesIO(raw))
    except Exception as exc:
        raise HTTPException(400, f"Invalid CSV: {exc}")
    if len(df) < 24 * 60:
        raise HTTPException(400, "CSV needs at least 60 days (1,440 hourly rows) of data")
    threading.Thread(target=_load, kwargs={"df": df, "force": False, "source": "upload"}, daemon=True).start()
    return {"started": True, "source": "upload", "rows": int(len(df))}


@app.get("/api/meta")
def meta() -> dict:
    r = res()
    days = _full_days(r)
    return {
        "first_day": days[0].strftime("%Y-%m-%d"),
        "last_day": days[-1].strftime("%Y-%m-%d"),
        "default_day": _resolve_day(r, None).strftime("%Y-%m-%d"),
        "pv_capacity_kw": _r(r["pv_cap"], 0),
        "train_period": [r["train"].index.min().strftime("%Y-%m-%d"), r["train"].index.max().strftime("%Y-%m-%d")],
        "train_seconds": _r(r.get("train_seconds", 0), 1),
        "scenarios_per_hour": int(r["pv_c"].shape[1]),
        "regimes": list(r["regimes"]["names"].values()),
        "site": {"latitude": C.LATITUDE, "longitude": C.LONGITUDE, "name": "Bengaluru campus (synthetic)"},
    }


@app.get("/api/day")
def day(date: str | None = Query(None, description="YYYY-MM-DD"),
        battery_kwh: float = Query(0.0, ge=0, le=10000)) -> dict:
    r = res()
    d = _resolve_day(r, date)
    rows = _rows(r, d)
    test = r["test"]
    s = r["sum_c"].iloc[rows]
    Qp, Qd = r["Qpv"][rows], r["Qd"][rows]
    gbal = r["attr"]["balance"].iloc[rows]

    regime = RG.assign(r["regimes"], s["bal_q50"].values)
    ramp = _ramp(r, rows)
    bands = COV.kpis_with_bands(r["pv_c"][rows], r["d_c"][rows])
    plan = REC.build_plan(s, gbal, regime, ramp, bands, battery_kwh=battery_kwh)
    nar = REC.grounded_narrative(plan, use_llm=False)

    hours = []
    for i in range(len(rows)):
        row_shap = gbal.iloc[i].drop("base")
        drivers = row_shap.reindex(row_shap.abs().sort_values(ascending=False).index)
        hours.append({
            "hour": int(test.index[rows[i]].hour),
            "balance": {k: _r(s[f"bal_q{k}"].iloc[i]) for k in ("05", "25", "50", "75", "95")},
            "p_deficit": _r(s["p_deficit"].iloc[i], 3),
            "pv": {"q05": _r(Qp[i, 0]), "q50": _r(Qp[i, 3]), "q95": _r(Qp[i, -1])},
            "demand": {"q05": _r(Qd[i, 0]), "q50": _r(Qd[i, 3]), "q95": _r(Qd[i, -1])},
            "actual": {"pv": _r(test["pv_kw"].iloc[rows[i]]), "demand": _r(test["demand_kw"].iloc[rows[i]]),
                       "balance": _r(test["balance_kw"].iloc[rows[i]])},
            "weather": {"temp_fc": _r(test["temp_fc"].iloc[rows[i]]), "cloud_fc": _r(test["cloud_fc"].iloc[rows[i]], 2)},
            "drivers": [{"name": n, "kw": _r(v)} for n, v in drivers.head(4).items()],
            "shap_base": _r(gbal.iloc[i]["base"], 2),
            "shap": {n: _r(v, 2) for n, v in row_shap.items()},
        })

    kp = {k: {p: _r(bands.loc[k, p], 3 if "coverage" in k or k == "utilisation" else 0) for p in ("p5", "p50", "p95")}
          for k in ("hourly_coverage", "utilisation", "surplus_kwh", "deficit_kwh")}
    return {
        "date": d.strftime("%Y-%m-%d"),
        "requested": date,
        "regime": regime,
        "ramp": ramp,
        "kpis": kp,
        "deficit_hours_p70": int((s["p_deficit"] >= 0.7).sum()),
        "hours": hours,
        "plan": plan,
        "briefing": {"text": nar["text"], "source": nar["source"], "validated": bool(nar["validated"])},
    }


class AdviceRequest(BaseModel):
    date: str | None = None
    battery_kwh: float = Field(0.0, ge=0, le=10000)
    model: str | None = None


@app.post("/api/advice")
def advice(q: AdviceRequest) -> dict:
    r = res()
    d = _resolve_day(r, q.date)
    rows = _rows(r, d)
    test = r["test"]
    s = r["sum_c"].iloc[rows]
    Qp, Qd = r["Qpv"][rows], r["Qd"][rows]
    gbal = r["attr"]["balance"].iloc[rows]
    regime = RG.assign(r["regimes"], s["bal_q50"].values)
    ramp = _ramp(r, rows)
    bands = COV.kpis_with_bands(r["pv_c"][rows], r["d_c"][rows])
    plan = REC.build_plan(s, gbal, regime, ramp, bands, battery_kwh=q.battery_kwh)

    pv_med = Qp[:, 3]
    d_med = Qd[:, 3]
    peak_pv_idx = int(np.argmax(pv_med))
    peak_d_idx = int(np.argmax(d_med))
    context = {
        **{k: v for k, v in plan.items() if k != "actions"},
        "battery_kwh_available": q.battery_kwh,
        "peak_solar_kw": round(float(pv_med[peak_pv_idx])),
        "peak_solar_hour": int(test.index[rows[peak_pv_idx]].hour),
        "peak_demand_kw": round(float(d_med[peak_d_idx])),
        "peak_demand_hour": int(test.index[rows[peak_d_idx]].hour),
        "max_temp_fc_c": round(float(test["temp_fc"].iloc[rows].max()), 1),
        "avg_cloud_cover_pct": round(float(test["cloud_fc"].iloc[rows].mean() * 100)),
        "count_of_high_risk_deficit_hours": int((s["p_deficit"] >= 0.7).sum()),
    }
    return REC.gemini_advice(plan, forecast_context=context, model=q.model)


class WhatIf(BaseModel):
    date: str | None = None
    horizon: str = Field("day", pattern="^(day|week|all)$")
    pv_mult: float = Field(1.0, ge=0.25, le=3.0)
    growth_pct: float = Field(0.0, ge=-20, le=50)
    battery_kwh: float = Field(0.0, ge=0, le=4000)
    battery_kw: float = Field(250.0, ge=0, le=2000)
    efficiency: float = Field(0.9, ge=0.7, le=0.98)
    flex_pct: float = Field(0.0, ge=0, le=30)
    d_temp: float = Field(0.0, ge=-5, le=5)
    d_cloud: float = Field(0.0, ge=-0.5, le=0.5)


@app.post("/api/whatif")
def whatif(q: WhatIf) -> dict:
    r = res()
    d = _resolve_day(r, q.date)
    test = r["test"]
    if q.horizon == "day":
        wrows = _rows(r, d)
    elif q.horizon == "week":
        wrows = np.where((test.index >= d) & (test.index < d + pd.Timedelta(days=7)))[0]
    else:
        wrows = np.arange(len(test))
    n_s = 200 if len(wrows) <= 24 * 31 else 80
    Xw = test.iloc[wrows]
    base_pv = r["pv_c"][wrows][:, :n_s].astype(float)
    base_d = r["d_c"][wrows][:, :n_s].astype(float)
    if q.d_temp != 0 or q.d_cloud != 0:
        pv_s, d_s = WI.reforecast(r["models_pv"], r["models_d"], Xw[FEATURES], r["dep"], r["k_pv"], r["k_d"],
                                  r["pv_cap"], q.d_temp, q.d_cloud, n_scen=n_s)
    else:
        pv_s, d_s = base_pv, base_d
    base_res, *_ = WI.scenario_kpis(base_pv, base_d, 0, 0)
    pv_new = pv_s * q.pv_mult
    d_new = d_s * (1 + q.growth_pct / 100)
    shift = WI.shift_plan(np.median(pv_new, 1), np.median(d_new, 1), Xw.index, q.flex_pct / 100)
    d_new = np.clip(d_new + shift[:, None], 0, None)
    new_res, used, grid, spill, socs = WI.scenario_kpis(pv_new, d_new, q.battery_kwh, q.battery_kw, q.efficiency)

    kpis = {}
    for key in ("coverage_pct", "utilisation_pct", "grid_import_kwh", "spilled_surplus_kwh", "deficit_hours"):
        kpis[key] = {"base": _r(base_res[key].median()), "scenario": _r(new_res[key].median()),
                     "p5": _r(new_res[key].quantile(0.05)), "p95": _r(new_res[key].quantile(0.95))}
    step = 24 if len(wrows) > 24 * 31 else 1
    idx_s = Xw.index[::step]
    med_b = np.median(base_pv - base_d, 1)[::step]
    med_n = np.median(pv_new - d_new, 1)[::step]
    med_g = np.median(grid, 1)[::step]
    med_sc = np.median(socs, 1)[::step]
    series = [{"t": ts.strftime("%Y-%m-%dT%H:%M"),
               "base": _r(b), "scenario": _r(n), "grid": _r(g), "soc": _r(sc)}
              for ts, b, n, g, sc in zip(idx_s, med_b, med_n, med_g, med_sc)]
    return {"date": d.strftime("%Y-%m-%d"), "horizon": q.horizon, "kpis": kpis, "series": series}


@app.get("/api/sizing")
def sizing(growth_pct: float = Query(0.0, ge=-20, le=50)) -> dict:
    r = res()
    test = r["test"]
    pv_mults = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0]
    batt_sizes = [0, 500, 1000, 2000, 3000, 4000]
    sweep = WI.sizing_sweep(test["pv_kw"].values, test["demand_kw"].values * (1 + growth_pct / 100),
                            pv_mults, batt_sizes)
    hm = sweep.pivot(index="Battery kWh", columns="PV multiplier", values="Hourly coverage %")
    grid = [[_r(hm.loc[b, m], 1) for m in pv_mults] for b in batt_sizes]
    return {"pv_mults": pv_mults, "batt_sizes": batt_sizes, "grid": grid}


@app.get("/api/evaluation")
def evaluation(
    cost_deficit: float = Query(C.COST_DEFICIT, ge=1.0, le=100.0),
    cost_surplus: float = Query(C.COST_SURPLUS, ge=0.5, le=100.0),
) -> dict:
    r = res()
    costs = (round(float(cost_deficit), 2), round(float(cost_surplus), 2))
    with _lock:
        if _state["eval"] is None or _state["eval_costs"] != costs:
            _state["eval"] = P.evaluation(r, costs[0], costs[1])
            _state["eval_costs"] = costs
        ev = _state["eval"]
    return {
        "accuracy": _records(ev["accuracy"]),
        "balance_uncertainty": _records(ev["balance_uncertainty"]),
        "value": _records(ev["value"]),
        "dm_crps": {k: _r(v, 4) for k, v in ev["dm_crps"].items()},
        "dm_cost": {k: _r(v, 4) for k, v in ev["dm_cost"].items()},
    }
