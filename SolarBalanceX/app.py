"""SolarBalance-X dashboard.  Run with:   streamlit run app.py   (or run run_app.py in VS Code)"""
from __future__ import annotations

import json
from datetime import datetime

import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from src import config as C
from src import coverage as COV
from src import explain as XP
from src import pipeline as P
from src import recommend as REC
from src import regimes as RG
from src import whatif as WI
from src.data import FEATURES, generate_synthetic, load_user_csv

st.set_page_config(page_title="SolarBalance-X", page_icon="☀️", layout="wide")

SOLAR, DEMAND, SURPLUS, DEFICIT, GREY = "#E0A100", "#2B6CB0", "#2F855A", "#C53030", "#718096"
PLOT_CFG = {"displaylogo": False}


# =============================================================== data + models
@st.cache_resource(show_spinner=False)
def get_results(source: str, file_bytes: bytes | None, force: int):
    if source == "synthetic":
        df = generate_synthetic()
    else:
        import io
        df = load_user_csv(io.BytesIO(file_bytes))
    bar = st.progress(0.0, text="Training models (first run takes about a minute; later runs load from cache)...")
    res = P.run(df, force=bool(force), progress=lambda m, f: bar.progress(min(f, 1.0), text=m))
    bar.empty()
    return res


@st.cache_data(show_spinner=False)
def get_eval(_res, key: str, cd: float, cs: float):
    return P.evaluation(_res, cd, cs)


def day_rows(res, date) -> np.ndarray:
    idx = res["test"].index
    return np.where(idx.normalize() == pd.Timestamp(date))[0]


def ramp_info(res, rows) -> dict:
    hours = res["test"].index.hour.values[rows]
    r = COV.evening_ramp(res["pv_c"][rows], res["d_c"][rows], hours)
    thr = res["ramp_threshold"]
    p = float(np.mean(r > thr))
    return {"alert": p >= 0.5, "probability_pct": int(round(100 * p)),
            "median_ramp_kw": int(round(float(np.median(r)))), "threshold_kw": int(round(thr)), "samples": r}


def fmt_pct(x):
    return f"{100 * x:.1f}%"


# =============================================================== sidebar
st.sidebar.title("☀️ SolarBalance-X")
st.sidebar.caption("Balance-aware, uncertainty-calibrated, explainable solar–demand forecasting")

src_choice = st.sidebar.radio("Data source", ["Synthetic Bengaluru campus (default)", "Upload my CSV"])
file_bytes = None
if src_choice == "Upload my CSV":
    up = st.sidebar.file_uploader("Hourly CSV (see README for columns)", type="csv")
    if up is None:
        st.info("Upload a CSV with columns: timestamp, pv_kw, demand_kw, temp, cloud (0–1). "
                "Optional: humidity, rain, is_holiday, temp_fc, cloud_fc, humidity_fc, rain_fc. "
                "Or switch back to the synthetic campus in the sidebar.")
        st.stop()
    file_bytes = up.getvalue()
source = "synthetic" if file_bytes is None else "upload"

if "force" not in st.session_state:
    st.session_state.force = 0
if st.sidebar.button("🔁 Retrain models from scratch"):
    st.session_state.force += 1
    st.cache_resource.clear()

try:
    res = get_results(source, file_bytes, st.session_state.force)
except Exception as exc:
    st.error(f"Could not prepare the data/models: {exc}")
    st.stop()

test = res["test"]
st.sidebar.markdown("**Decision costs (₹/kWh)**")
cd = st.sidebar.number_input("Under-planned deficit (short-notice top-up)", 1.0, 100.0, float(C.COST_DEFICIT), 1.0)
cs = st.sidebar.number_input("Over-planned purchase (wasted)", 0.5, 100.0, float(C.COST_SURPLUS), 0.5)
ev = get_eval(res, f"{id(res)}", cd, cs)

dates = sorted(test.index.normalize().unique())
full_days = [d for d in dates if len(day_rows(res, d)) == 24]
# Default to today's date when it is inside the forecast window, otherwise the first full day.
_today = pd.Timestamp.today().normalize()
default_day = min(full_days, key=lambda d: abs(d - _today)) if full_days[0] <= _today <= full_days[-1] else full_days[0]
sel_day = st.sidebar.date_input("Forecast day ('tomorrow')", value=default_day.date(),
                                min_value=full_days[0].date(), max_value=full_days[-1].date())
sel_day = pd.Timestamp(sel_day)
if sel_day not in full_days:
    st.sidebar.warning("That day is incomplete; showing the nearest full day.")
    sel_day = min(full_days, key=lambda d: abs(d - sel_day))
show_actual = st.sidebar.checkbox("Show what actually happened (evaluation mode)", value=True)

rows = day_rows(res, sel_day)
day_idx = test.index[rows]
day_sum = res["sum_c"].iloc[rows]

tabs = st.tabs(["📅 Day-ahead balance", "🧠 Why? (explanations)", "💡 Recommendations",
                "🔧 What-if lab", "📊 Coverage & regimes", "🔬 Model evaluation"])

# =============================================================== 1. day-ahead
with tabs[0]:
    reg_name = RG.assign(res["regimes"], day_sum["bal_q50"].values)
    ramp = ramp_info(res, rows)
    bands = COV.kpis_with_bands(res["pv_c"][rows], res["d_c"][rows])
    st.subheader(f"{sel_day:%A, %d %B %Y} · {reg_name}")
    if ramp["alert"]:
        st.error(f"⚠️ Evening ramp alert: {ramp['probability_pct']}% chance that net demand rises by more than "
                 f"{ramp['threshold_kw']} kW within 3 hours (median {ramp['median_ramp_kw']} kW).")
    c = st.columns(5)
    c[0].metric("Hourly solar coverage", f"{100 * bands.loc['hourly_coverage', 'p50']:.1f}%",
                f"{100 * bands.loc['hourly_coverage', 'p5']:.0f}–{100 * bands.loc['hourly_coverage', 'p95']:.0f}% (90% band)",
                delta_color="off")
    c[1].metric("Solar utilisation (self-use)", f"{100 * bands.loc['utilisation', 'p50']:.1f}%")
    c[2].metric("Expected surplus", f"{bands.loc['surplus_kwh', 'p50']:.0f} kWh",
                f"{bands.loc['surplus_kwh', 'p5']:.0f}–{bands.loc['surplus_kwh', 'p95']:.0f}", delta_color="off")
    c[3].metric("Expected deficit", f"{bands.loc['deficit_kwh', 'p50']:.0f} kWh",
                f"{bands.loc['deficit_kwh', 'p5']:.0f}–{bands.loc['deficit_kwh', 'p95']:.0f}", delta_color="off")
    c[4].metric("Hours with P(deficit) ≥ 70%", int((day_sum["p_deficit"] >= 0.7).sum()))

    fig = go.Figure()
    x = day_idx
    fig.add_trace(go.Scatter(x=x, y=day_sum["bal_q95"], line=dict(width=0), showlegend=False, hoverinfo="skip"))
    fig.add_trace(go.Scatter(x=x, y=day_sum["bal_q05"], fill="tonexty", fillcolor="rgba(43,108,176,0.15)",
                             line=dict(width=0), name="90% band"))
    fig.add_trace(go.Scatter(x=x, y=day_sum["bal_q75"], line=dict(width=0), showlegend=False, hoverinfo="skip"))
    fig.add_trace(go.Scatter(x=x, y=day_sum["bal_q25"], fill="tonexty", fillcolor="rgba(43,108,176,0.3)",
                             line=dict(width=0), name="50% band"))
    fig.add_trace(go.Scatter(x=x, y=day_sum["bal_q50"], line=dict(color=DEMAND, width=3), name="Median balance"))
    if show_actual:
        fig.add_trace(go.Scatter(x=x, y=test["balance_kw"].values[rows], line=dict(color="black", dash="dot"),
                                 name="Actual balance"))
    fig.add_hline(y=0, line_color=GREY)
    fig.update_layout(title="Energy balance = solar − demand (kW). Above 0 = surplus, below 0 = deficit",
                      height=380, margin=dict(t=50, b=10), legend=dict(orientation="h", y=-0.15))
    st.plotly_chart(fig, width="stretch", config=PLOT_CFG)

    cL, cR = st.columns(2)
    with cL:
        colors = [DEFICIT if p >= 0.5 else SURPLUS for p in day_sum["p_deficit"]]
        f2 = go.Figure(go.Bar(x=day_idx.hour, y=day_sum["p_deficit"] * 100, marker_color=colors,
                              hovertemplate="%{x}:00 → P(deficit) %{y:.0f}%<extra></extra>"))
        f2.add_hline(y=100 * (1 - cd / (cd + cs)), line_dash="dash", line_color=GREY,
                     annotation_text="cost-aware alert threshold")
        f2.update_layout(title="Probability of deficit by hour", xaxis_title="hour", yaxis_title="%",
                         height=320, margin=dict(t=50, b=10))
        st.plotly_chart(f2, width="stretch", config=PLOT_CFG)
    with cR:
        Qp, Qd = res["Qpv"][rows], res["Qd"][rows]
        f3 = go.Figure()
        for Q, col, nm in [(Qp, SOLAR, "Solar"), (Qd, DEMAND, "Demand")]:
            f3.add_trace(go.Scatter(x=x, y=Q[:, -1], line=dict(width=0), showlegend=False, hoverinfo="skip"))
            f3.add_trace(go.Scatter(x=x, y=Q[:, 0], fill="tonexty", line=dict(width=0), name=f"{nm} 90% band",
                                    fillcolor=col + "33"))
            f3.add_trace(go.Scatter(x=x, y=Q[:, 3], line=dict(color=col, width=2.5), name=f"{nm} median"))
        if show_actual:
            f3.add_trace(go.Scatter(x=x, y=test["pv_kw"].values[rows], line=dict(color=SOLAR, dash="dot"), name="Solar actual"))
            f3.add_trace(go.Scatter(x=x, y=test["demand_kw"].values[rows], line=dict(color=DEMAND, dash="dot"), name="Demand actual"))
        f3.update_layout(title="Solar and demand forecasts (kW)", height=320, margin=dict(t=50, b=10),
                         legend=dict(orientation="h", y=-0.2))
        st.plotly_chart(f3, width="stretch", config=PLOT_CFG)

    with st.expander("Evening-ramp distribution for this day"):
        fr = px.histogram(x=ramp["samples"], nbins=40, labels={"x": "max 3-hour rise of net demand (kW)"})
        fr.add_vline(x=ramp["threshold_kw"], line_color=DEFICIT, annotation_text="alert threshold (90th pct of history)")
        fr.update_layout(height=280, margin=dict(t=30, b=10))
        st.plotly_chart(fr, width="stretch", config=PLOT_CFG)

# =============================================================== 2. explanations
with tabs[1]:
    gbal = res["attr"]["balance"].iloc[rows]
    st.subheader("Why is each hour a surplus or a deficit?")
    st.caption("Each bar shows how much a driver pushes the balance up (more surplus) or down (more deficit), "
               "measured against the model's average. This is SHAP for solar minus SHAP for demand, and it is exact "
               "because SHAP values add up.")
    long = gbal.drop(columns=["base"]).reset_index(names="time").melt(id_vars="time", var_name="driver", value_name="kW")
    long["hour"] = pd.to_datetime(long["time"]).dt.hour
    fb = px.bar(long, x="hour", y="kW", color="driver", barmode="relative", height=420,
                color_discrete_sequence=px.colors.qualitative.Safe)
    fb.update_layout(margin=dict(t=20, b=10), legend=dict(orientation="h", y=-0.2))
    st.plotly_chart(fb, width="stretch", config=PLOT_CFG)

    hr = st.slider("Inspect one hour", 0, 23, 17)
    one = gbal.iloc[hr].drop("base")
    one = one.reindex(one.abs().sort_values(ascending=False).index)
    base = gbal.iloc[hr]["base"]
    wf = go.Figure(go.Waterfall(
        x=["Average balance"] + list(one.index) + ["Forecast"],
        measure=["absolute"] + ["relative"] * len(one) + ["total"],
        y=[base] + list(one.values) + [0],
        increasing=dict(marker_color=SURPLUS), decreasing=dict(marker_color=DEFICIT),
        totals=dict(marker_color=DEMAND)))
    wf.update_layout(title=f"{hr:02d}:00 — how the balance forecast is built (kW)", height=380, margin=dict(t=50, b=10))
    st.plotly_chart(wf, width="stretch", config=PLOT_CFG)
    tops = XP.top_drivers(gbal.iloc[[hr]], 2)
    st.info(f"At {hr:02d}:00 the biggest reason is **{tops[0][0]}** ({tops[0][1]:+.0f} kW), "
            f"followed by **{tops[1][0]}** ({tops[1][1]:+.0f} kW).")

    a, b = st.columns(2)
    with a:
        fd = pd.concat([res["fid_pv"].assign(model="Solar"), res["fid_d"].assign(model="Demand")])
        ff = px.line(fd, x="k features removed", y="fidelity ratio", color="model", markers=True, height=300,
                     color_discrete_map={"Solar": SOLAR, "Demand": DEMAND})
        ff.add_hline(y=1, line_dash="dash", annotation_text="no better than random")
        ff.update_layout(title="Fidelity: removing top-SHAP features vs random features", margin=dict(t=50, b=10))
        st.plotly_chart(ff, width="stretch", config=PLOT_CFG)
        st.caption("A ratio well above 1 means the features the explanation names really drive the prediction.")
    with b:
        st.markdown("**Stability across retrained models (different random seeds)**")
        st.dataframe(res["stability"].round(3), hide_index=True, width="stretch")
        st.caption("Spearman agreement close to 1 means the ranking of drivers does not change by chance.")

# =============================================================== 3. recommendations
with tabs[2]:
    st.subheader(f"Action plan for {sel_day:%d %b %Y}")
    batt_for_plan = st.number_input("Battery available on site (kWh, 0 if none)", 0, 5000, 0, 100)
    use_llm = st.toggle("Use an LLM to write the briefing (needs GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY)", value=False)
    plan = REC.build_plan(day_sum, res["attr"]["balance"].iloc[rows], reg_name, ramp, bands, battery_kwh=batt_for_plan)
    nar = REC.grounded_narrative(plan, use_llm=use_llm)
    left, right = st.columns([3, 2])
    with left:
        st.markdown(nar["text"])
        badge = "✅ every number in this text was checked against the plan" if nar["validated"] else \
            f"⚠️ unverified numbers found: {nar['rejected_numbers']}"
        st.caption(f"Source: {nar['source']} · {badge}")
        if "llm_text" in nar:
            with st.expander("Rejected LLM text (contained numbers not in the plan)"):
                st.write(nar["llm_text"])
    with right:
        act = pd.DataFrame(plan["actions"])
        st.dataframe(act, hide_index=True, width="stretch")
        with st.expander("Structured plan (JSON) – the only source the narrative may use"):
            st.code(json.dumps(plan, indent=2), language="json")

    st.markdown("**Try the hallucination guard**")
    test_text = st.text_area("Paste or edit a briefing; the validator flags any number that is not in the plan:",
                             value=REC.template_narrative(plan).split("\n")[1].replace(
                                 str(plan["solar_coverage_pct"]), str(round(plan["solar_coverage_pct"] + 7.3, 1))), height=90)
    ok, bad = REC.validate_numbers(test_text, plan)
    (st.success if ok else st.error)("All numbers are grounded in the plan." if ok else f"Invented numbers detected: {bad}")

# =============================================================== 4. what-if
with tabs[3]:
    st.subheader("What-if lab")
    st.caption("Every scenario is re-run through the probabilistic forecaster, so results come with uncertainty bands.")
    c1, c2, c3 = st.columns(3)
    with c1:
        horizon = st.selectbox("Horizon", ["Selected day", "Selected week", "Whole test period"])
        pv_mult = st.slider("Solar capacity multiplier", 0.25, 3.0, 1.0, 0.05,
                            help=f"1.0 = current {res['pv_cap']:.0f} kWp")
        growth = st.slider("Demand growth (%)", -20, 50, 0, 1)
    with c2:
        batt = st.slider("Battery capacity (kWh)", 0, 4000, 0, 100)
        power = st.slider("Battery power (kW)", 0, 2000, 250, 50)
        eff = st.slider("Round-trip efficiency", 0.70, 0.98, 0.90, 0.01)
    with c3:
        flex = st.slider("Flexible load shifted into surplus hours (%)", 0, 30, 0, 1)
        d_temp = st.slider("Weather shock: temperature change (°C)", -5.0, 5.0, 0.0, 0.5)
        d_cloud = st.slider("Weather shock: cloud cover change", -0.5, 0.5, 0.0, 0.05)

    if horizon == "Selected day":
        wrows = rows
    elif horizon == "Selected week":
        wrows = np.where((test.index >= sel_day) & (test.index < sel_day + pd.Timedelta(days=7)))[0]
    else:
        wrows = np.arange(len(test))
    Xw = test.iloc[wrows]
    n_s = 200 if len(wrows) <= 24 * 31 else 80
    with st.spinner("Re-running the probabilistic forecaster for this scenario..."):
        if d_temp != 0 or d_cloud != 0:
            pv_s, d_s = WI.reforecast(res["models_pv"], res["models_d"], Xw[FEATURES], res["dep"], res["k_pv"],
                                      res["k_d"], res["pv_cap"], d_temp, d_cloud, n_scen=n_s)
        else:
            pv_s = res["pv_c"][wrows][:, :n_s].astype(float)
            d_s = res["d_c"][wrows][:, :n_s].astype(float)
        base_res, *_ = WI.scenario_kpis(res["pv_c"][wrows][:, :n_s].astype(float),
                                        res["d_c"][wrows][:, :n_s].astype(float), 0, 0)
        pv_new = pv_s * pv_mult
        d_new = d_s * (1 + growth / 100)
        shift = WI.shift_plan(np.median(pv_new, 1), np.median(d_new, 1), Xw.index, flex / 100)
        d_new = np.clip(d_new + shift[:, None], 0, None)
        new_res, used, grid, spill, socs = WI.scenario_kpis(pv_new, d_new, batt, power, eff)

    def band(s):
        return f"{s.quantile(0.05):.0f}–{s.quantile(0.95):.0f}"

    m = st.columns(5)
    for col, key, label, unit in [(m[0], "coverage_pct", "Hourly solar coverage", "%"),
                                  (m[1], "utilisation_pct", "Solar utilisation", "%"),
                                  (m[2], "grid_import_kwh", "Grid import", " kWh"),
                                  (m[3], "spilled_surplus_kwh", "Surplus exported/curtailed", " kWh"),
                                  (m[4], "deficit_hours", "Deficit hours", "")]:
        new_v, base_v = new_res[key].median(), base_res[key].median()
        col.metric(label, f"{new_v:,.1f}{unit}", f"{new_v - base_v:+,.1f}{unit} vs today",
                   delta_color="inverse" if key in ("grid_import_kwh", "spilled_surplus_kwh", "deficit_hours") else "normal")
        col.caption(f"90% band: {band(new_res[key])}{unit}")

    med_bal_base = np.median(res["pv_c"][wrows] - res["d_c"][wrows], axis=1)
    med_bal_new = np.median(pv_new - d_new, axis=1)
    fw = go.Figure()
    fw.add_trace(go.Scatter(x=Xw.index, y=med_bal_base, name="Balance today (median)", line=dict(color=GREY)))
    fw.add_trace(go.Scatter(x=Xw.index, y=med_bal_new, name="Balance in scenario (median)", line=dict(color=DEMAND, width=2.5)))
    fw.add_trace(go.Scatter(x=Xw.index, y=-np.median(grid, axis=1), name="Grid import after battery (−)",
                            line=dict(color=DEFICIT, dash="dot")))
    if batt > 0:
        fw.add_trace(go.Scatter(x=Xw.index, y=np.median(socs, axis=1), name="Battery state of charge (kWh)",
                                line=dict(color=SURPLUS), yaxis="y2"))
        fw.update_layout(yaxis2=dict(overlaying="y", side="right", title="kWh"))
    fw.add_hline(y=0, line_color=GREY)
    fw.update_layout(height=400, margin=dict(t=30, b=10), legend=dict(orientation="h", y=-0.15), yaxis_title="kW")
    st.plotly_chart(fw, width="stretch", config=PLOT_CFG)

    st.markdown("#### Sizing map: how solar capacity and battery size change hourly coverage")
    st.caption("Uses the observed test-period profiles, with battery power at 0.5C.")
    sweep = WI.sizing_sweep(test["pv_kw"].values, test["demand_kw"].values * (1 + growth / 100),
                            [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0], [0, 500, 1000, 2000, 3000, 4000])
    hm = sweep.pivot(index="Battery kWh", columns="PV multiplier", values="Hourly coverage %")
    fh = px.imshow(hm, text_auto=".0f", aspect="auto", color_continuous_scale="YlGn",
                   labels=dict(color="coverage %"), height=340)
    fh.update_layout(margin=dict(t=10, b=10))
    st.plotly_chart(fh, width="stretch", config=PLOT_CFG)

# =============================================================== 5. coverage & regimes
with tabs[4]:
    st.subheader("What totals hide: hourly coverage vs aggregate coverage (test period, actual data)")
    dt = COV.daily_table(test.index, test["pv_kw"].values, test["demand_kw"].values)
    mon = COV.daily_table(test.index, test["pv_kw"].values, test["demand_kw"].values).resample("MS").sum()
    mon["hourly"] = 100 * mon.matched / mon.d
    mon["aggregate"] = 100 * np.minimum(1, mon.pv / mon.d)
    fm = go.Figure([go.Bar(x=mon.index.strftime("%b %Y"), y=mon["aggregate"], name="Aggregate (total solar ÷ total demand)",
                           marker_color=GREY),
                    go.Bar(x=mon.index.strftime("%b %Y"), y=mon["hourly"], name="Hourly-matched coverage", marker_color=SOLAR)])
    fm.update_layout(barmode="group", height=340, yaxis_title="%", margin=dict(t=20, b=10), legend=dict(orientation="h", y=-0.2))
    st.plotly_chart(fm, width="stretch", config=PLOT_CFG)
    k = COV.kpis(test["pv_kw"].values, test["demand_kw"].values)
    st.markdown(f"Over the test period, the total-energy view says solar covers **{fmt_pct(k['aggregate_coverage'])}**, "
                f"but hour by hour it covers only **{fmt_pct(k['hourly_coverage'])}**, a gap of "
                f"**{100 * k['gap_index']:.1f} points**. That gap is {k['surplus_kwh']:,.0f} kWh of surplus "
                f"produced at the wrong time.")

    st.subheader("Balance regimes (learned from training data)")
    reg = res["regimes"]
    cent = reg["centroids"].T
    cent.columns = [reg["names"][i] for i in cent.columns]
    fc = px.line(cent, labels={"value": "balance kW", "index": "hour", "variable": "regime"}, height=360)
    fc.add_hline(y=0, line_color=GREY)
    fc.update_layout(margin=dict(t=20, b=10), legend=dict(orientation="h", y=-0.25))
    st.plotly_chart(fc, width="stretch", config=PLOT_CFG)
    st.dataframe(reg["stats"].set_index("regime").round(2), width="stretch")
    lab = reg["labels"]
    cal = pd.crosstab(lab.index.month, lab.values, normalize="index").mul(100)
    cal.index = [datetime(2000, mm, 1).strftime("%b") for mm in cal.index]
    fcal = px.bar(cal, barmode="stack", labels={"value": "% of days", "index": "month", "variable": "regime"}, height=320)
    fcal.update_layout(margin=dict(t=20, b=10), legend=dict(orientation="h", y=-0.25))
    st.plotly_chart(fcal, width="stretch", config=PLOT_CFG)

# =============================================================== 6. evaluation
with tabs[5]:
    st.subheader("1 · Standard accuracy (for reference)")
    st.dataframe(ev["accuracy"].round(3), hide_index=True, width="stretch")
    st.caption("MASE < 1 means better than a 'same hour yesterday' forecast. MAPE is not used because solar output is zero at night.")

    st.subheader("2 · Uncertainty of the balance: naive vs independent vs coupled")
    st.dataframe(ev["balance_uncertainty"].round(3), hide_index=True, width="stretch")
    st.dataframe(ev["by_regime"].round(2), hide_index=True, width="stretch")
    dm = ev["dm_crps"]
    st.caption(f"Diebold–Mariano test on daylight CRPS (coupled vs independent): statistic {dm['DM_stat']:.2f}, "
               f"p = {dm['p_value']:.3f}. A good model should reach about 90% coverage with the narrowest band.")

    st.subheader("3 · Does it call surplus vs deficit correctly? (daylight hours)")
    st.dataframe(ev["sign"].round(3), width="stretch")
    st.caption(f"The cost-aware threshold flags a deficit when P(deficit) ≥ {1 - ev['tau']:.2f}. That follows from your "
               "cost settings: it misses fewer deficits in exchange for more false alarms.")

    st.subheader("4 · Value: cost of planning grid purchases from each forecast")
    st.dataframe(ev["value"].round(1), hide_index=True, width="stretch")
    dmc = ev["dm_cost"]
    st.caption(f"Planning at the {100 * ev['tau']:.0f}th percentile of the deficit distribution (newsvendor rule). "
               f"DM test (ours vs point forecast): statistic {dmc['DM_stat']:.2f}, p = {dmc['p_value']:.3g}. "
               "Note that a less 'accurate' plan (by RMSE) can be much cheaper.")

    st.subheader("5 · How PV and demand errors move together (copula)")
    t = res["dep"]["table"]
    piv = t.pivot(index="daypart", columns="cloud regime", values="copula rho (shrunk)").reindex(["morning", "midday", "afternoon"])
    fr = px.imshow(piv, text_auto=".2f", color_continuous_scale="RdBu", zmin=-0.5, zmax=0.5, aspect="auto", height=280)
    fr.update_layout(margin=dict(t=10, b=10))
    st.plotly_chart(fr, width="stretch", config=PLOT_CFG)
    st.caption("Positive = when solar comes in above its forecast, demand does too (e.g. a sunnier, hotter afternoon raises "
               "cooling load). The dependence changes with time of day and cloud regime, which a single fixed "
               "correlation or an independence assumption misses.")
    a, b = st.columns(2)
    a.plotly_chart(px.histogram(x=res["dep"]["pit_pv"], nbins=20, height=250, title="PIT histogram – solar (flat = calibrated)")
                   .update_layout(margin=dict(t=40, b=10), showlegend=False), width="stretch", config=PLOT_CFG)
    b.plotly_chart(px.histogram(x=res["dep"]["pit_d"], nbins=20, height=250, title="PIT histogram – demand (flat = calibrated)")
                   .update_layout(margin=dict(t=40, b=10), showlegend=False), width="stretch", config=PLOT_CFG)
