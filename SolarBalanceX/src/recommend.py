"""Risk-graded recommendations + grounded plain-language narrative.

1. A rule engine turns the probabilistic forecast into a structured plan (JSON):
   surplus/deficit windows, their probability, energy, main driver, and actions.
2. A narrative is written from that JSON only -- by a deterministic template (default,
   works offline) or optionally by an LLM if an API key is set.
3. A validator extracts every number from the narrative and checks it exists in the
   JSON. If any number is invented, the LLM text is rejected and the template is used.
"""
from __future__ import annotations

import json
import os
import re

import numpy as np
import pandas as pd

FLEX_LOADS = "water pumping, EV / e-bike charging, laundry, and lab batch jobs"


def confidence(p: float) -> str:
    return "High" if p >= 0.85 else ("Medium" if p >= 0.65 else "Low")


def _windows(mask: np.ndarray, hours: np.ndarray):
    out, start = [], None
    for i, m in enumerate(mask):
        if m and start is None:
            start = i
        if (not m or i == len(mask) - 1) and start is not None:
            end = i if m else i - 1
            out.append((start, end))
            start = None
    return [(int(hours[s]), int(hours[e]) + 1, s, e) for s, e in out]


def build_plan(day: pd.DataFrame, attribution_bal: pd.DataFrame, regime: str, ramp: dict,
               kpi_bands: pd.DataFrame, battery_kwh: float = 0.0, p_min: float = 0.7) -> dict:
    """day: 24 rows with columns p_deficit, p_surplus, bal_q50, bal_mean, temp_fc, cloud_fc."""
    hours = day.index.hour.values
    plan = {
        "date": day.index[0].strftime("%d %b %Y"),
        "regime": regime,
        "solar_coverage_pct": round(100 * kpi_bands.loc["hourly_coverage", "p50"], 1),
        "solar_coverage_low_pct": round(100 * kpi_bands.loc["hourly_coverage", "p5"], 1),
        "solar_coverage_high_pct": round(100 * kpi_bands.loc["hourly_coverage", "p95"], 1),
        "expected_surplus_kwh": round(float(kpi_bands.loc["surplus_kwh", "p50"]), 0),
        "expected_deficit_kwh": round(float(kpi_bands.loc["deficit_kwh", "p50"]), 0),
        "windows": [], "actions": [],
    }

    day_hours = (hours >= 6) & (hours <= 22)
    for kind, mask in [("surplus", day["p_surplus"].values >= p_min),
                       ("deficit", (day["p_deficit"].values >= p_min) & day_hours)]:
        for h0, h1, s, e in _windows(mask, hours):
            sl = slice(s, e + 1)
            prob = float(day[f"p_{kind}"].values[sl].mean())
            energy = float(np.abs(day["bal_mean"].values[sl]).sum())
            drivers = attribution_bal.iloc[sl].drop(columns=["base"]).sum()
            drivers = drivers.reindex(drivers.abs().sort_values(ascending=False).index)
            plan["windows"].append({
                "type": kind, "start_hour": h0, "end_hour": h1,
                "probability_pct": round(100 * prob), "energy_kwh": round(energy),
                "confidence": confidence(prob),
                "main_driver": drivers.index[0], "driver_effect_kw": round(float(drivers.iloc[0] / (e - s + 1))),
                "second_driver": drivers.index[1], "second_effect_kw": round(float(drivers.iloc[1] / (e - s + 1))),
            })

    for w in plan["windows"]:
        win = f"{w['start_hour']:02d}:00-{w['end_hour']:02d}:00"
        if w["type"] == "surplus" and w["energy_kwh"] >= 20:
            plan["actions"].append({"action": f"Run flexible loads ({FLEX_LOADS}) in {win}",
                                    "why": f"about {w['energy_kwh']} kWh of solar surplus is expected",
                                    "confidence": w["confidence"]})
            if battery_kwh > 0:
                plan["actions"].append({"action": f"Charge the battery from solar in {win}",
                                        "why": "store surplus for the evening deficit",
                                        "confidence": w["confidence"]})
        elif w["type"] == "deficit" and w["energy_kwh"] >= 20:
            if w["main_driver"] in ("Temperature",) or w["second_driver"] == "Temperature":
                act = f"Pre-cool buildings 1-2 hours before {w['start_hour']:02d}:00 and raise AC set-points by 1 deg C in {win}"
            elif w["main_driver"] in ("Cloud cover", "Forecast irradiance", "Rain"):
                act = f"Defer heavy, non-urgent loads out of {win} (low solar expected)"
            else:
                act = f"Stagger heavy loads in {win} and avoid starting new ones"
            plan["actions"].append({"action": act, "why": f"about {w['energy_kwh']} kWh of shortfall is expected",
                                    "confidence": w["confidence"]})

    if ramp.get("alert"):
        plan["ramp_alert"] = {"probability_pct": ramp["probability_pct"],
                              "median_ramp_kw": ramp["median_ramp_kw"],
                              "threshold_kw": ramp["threshold_kw"]}
        plan["actions"].append({"action": "Stagger hostel and lab start-ups between 17:00 and 21:00"
                                + (" and discharge the battery" if battery_kwh > 0 else ""),
                                "why": f"a steep evening ramp of about {ramp['median_ramp_kw']} kW in 3 hours is likely",
                                "confidence": confidence(ramp["probability_pct"] / 100)})
    if not plan["actions"]:
        plan["actions"].append({"action": "No special action needed", "why": "no high-probability surplus or deficit window",
                                "confidence": "Medium"})
    return plan


# ---------------------------------------------------------------- narratives
def template_narrative(plan: dict) -> str:
    lines = [f"**{plan['date']} - {plan['regime']}.**",
             f"Solar is expected to cover {plan['solar_coverage_pct']}% of demand hour-by-hour "
             f"(likely range {plan['solar_coverage_low_pct']}-{plan['solar_coverage_high_pct']}%), "
             f"with about {plan['expected_surplus_kwh']:.0f} kWh of surplus and {plan['expected_deficit_kwh']:.0f} kWh of deficit."]
    for w in plan["windows"]:
        sign = "adds" if w["driver_effect_kw"] > 0 else "removes"
        lines.append(f"- **{w['type'].title()} {w['start_hour']:02d}:00-{w['end_hour']:02d}:00** "
                     f"({w['probability_pct']}% likely, {w['confidence']} confidence, ~{w['energy_kwh']} kWh). "
                     f"Main reason: {w['main_driver']} {sign} about {abs(w['driver_effect_kw'])} kW per hour to the balance; "
                     f"next: {w['second_driver']} ({w['second_effect_kw']:+d} kW).")
    if "ramp_alert" in plan:
        r = plan["ramp_alert"]
        lines.append(f"- **Evening ramp alert:** {r['probability_pct']}% chance that net demand jumps by more than "
                     f"{r['threshold_kw']} kW within 3 hours (median {r['median_ramp_kw']} kW).")
    lines.append("**Recommended actions:**")
    for a in plan["actions"]:
        lines.append(f"- {a['action']} - {a['why']} ({a['confidence']} confidence).")
    return "\n".join(lines)


NUM_RE = re.compile(r"(?<![A-Za-z])[-+]?\d+(?:\.\d+)?")


def _numbers(text: str) -> list[float]:
    return [float(x) for x in NUM_RE.findall(text.replace(",", ""))]


def validate_numbers(text: str, plan: dict, tol: float = 0.51) -> tuple[bool, list[float]]:
    """Every number in `text` must appear in the plan (or be a clock hour / small count)."""
    allowed = set(_numbers(json.dumps(plan)))
    allowed |= set(range(0, 25)) | {0.0, 1.0, 2.0, 3.0}
    bad = []
    for x in _numbers(text):
        x = abs(x)
        if not any(abs(x - abs(a)) <= tol for a in allowed):
            bad.append(x)
    return (len(bad) == 0, bad)


PROMPT = """You are an energy advisor for a campus facility manager. Write a short, friendly
briefing (max 150 words, markdown bullets allowed) from the JSON plan below.
STRICT RULES: use ONLY numbers that appear in the JSON; do not compute new numbers;
keep every recommended action; mention confidence levels.

JSON plan:
{plan}"""


def llm_narrative(plan: dict, timeout: int = 40) -> tuple[str | None, str]:
    """Optional. Uses ANTHROPIC_API_KEY or OPENAI_API_KEY if present. Returns (text, provider)."""
    import requests
    prompt = PROMPT.format(plan=json.dumps(plan, indent=1))
    try:
        if os.getenv("ANTHROPIC_API_KEY"):
            r = requests.post("https://api.anthropic.com/v1/messages", timeout=timeout,
                              headers={"x-api-key": os.environ["ANTHROPIC_API_KEY"],
                                       "anthropic-version": "2023-06-01", "content-type": "application/json"},
                              json={"model": os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5"), "max_tokens": 600,
                                    "messages": [{"role": "user", "content": prompt}]})
            r.raise_for_status()
            return r.json()["content"][0]["text"], "Anthropic"
        if os.getenv("OPENAI_API_KEY"):
            r = requests.post("https://api.openai.com/v1/chat/completions", timeout=timeout,
                              headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                              json={"model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
                                    "messages": [{"role": "user", "content": prompt}]})
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"], "OpenAI"
    except Exception as exc:  # network / key problems -> fall back to template
        return None, f"LLM error: {exc}"
    return None, "no API key set"


def grounded_narrative(plan: dict, use_llm: bool = False) -> dict:
    template = template_narrative(plan)
    if use_llm:
        text, provider = llm_narrative(plan)
        if text:
            ok, bad = validate_numbers(text, plan)
            if ok:
                return {"text": text, "source": provider, "validated": True, "rejected_numbers": []}
            return {"text": template, "source": f"Template (LLM text rejected: invented numbers {bad[:5]})",
                    "validated": True, "rejected_numbers": bad, "llm_text": text}
        ok, _ = validate_numbers(template, plan)
        return {"text": template, "source": f"Template ({provider})", "validated": ok, "rejected_numbers": []}
    ok, bad = validate_numbers(template, plan)
    return {"text": template, "source": "Template", "validated": ok, "rejected_numbers": bad}
