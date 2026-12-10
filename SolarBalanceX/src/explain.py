"""Balance-level explanations.

LightGBM gives exact TreeSHAP contributions (pred_contrib=True), and SHAP values are
additive.  Because  balance = PV - demand  and both models share the same features:

    contribution_to_balance(feature) = SHAP_pv(feature) - SHAP_demand(feature)

So we can explain *the surplus/deficit itself* ("3 pm is a deficit because cloud cover
cuts solar by X kW and heat adds Y kW of cooling load"), not just each model separately.
We also TEST the explanations (fidelity + stability), which most papers skip.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

from . import config as C
from .forecasting import DAYLIGHT_GHI


def contributions(model, X: pd.DataFrame) -> pd.DataFrame:
    raw = model.booster_.predict(X, pred_contrib=True)
    cols = list(X.columns) + ["base"]
    return pd.DataFrame(raw, index=X.index, columns=cols)


def group(contrib: pd.DataFrame) -> pd.DataFrame:
    g = contrib.drop(columns=["base"]).T.groupby(lambda c: C.FEATURE_GROUPS.get(c, c)).sum().T
    g["base"] = contrib["base"]
    return g


def balance_attribution(pv_model, d_model, X: pd.DataFrame) -> dict:
    cpv = contributions(pv_model, X)
    night = X["ghi_clear"].values < DAYLIGHT_GHI
    cpv.loc[night, :] = 0.0                       # PV forecast is forced to 0 at night
    cd = contributions(d_model, X)
    gpv, gd = group(cpv), group(cd)
    gbal = gpv.subtract(gd, fill_value=0)
    return {"pv": gpv, "demand": gd, "balance": gbal}


def top_drivers(gbal_rows: pd.DataFrame, k: int = 3) -> list[tuple[str, float]]:
    s = gbal_rows.drop(columns=["base"]).sum(axis=0)
    s = s.reindex(s.abs().sort_values(ascending=False).index)
    return [(name, float(v)) for name, v in s.head(k).items()]


# ---------------------------------------------------------------- explanation tests
def fidelity_deletion(model, X: pd.DataFrame, background: pd.Series, k_max: int = 5,
                      n_rows: int = 400, seed: int = C.RANDOM_SEED) -> pd.DataFrame:
    """Replace the top-k SHAP features with background values and measure how much the
    prediction moves, versus replacing k random features. Faithful explanations should
    move the prediction much more (ratio >> 1)."""
    rng = np.random.default_rng(seed)
    Xs = X.sample(min(n_rows, len(X)), random_state=seed).astype(float)
    contrib = contributions(model, Xs).drop(columns=["base"]).values
    base_pred = model.predict(Xs)
    feats = list(X.columns)
    bg = background[feats].astype(float).values
    A = Xs.values
    rows = []
    for k in range(1, k_max + 1):
        At, Ar = A.copy(), A.copy()
        order = np.argsort(-np.abs(contrib), axis=1)[:, :k]
        for i in range(len(A)):
            At[i, order[i]] = bg[order[i]]
            rj = rng.choice(len(feats), k, replace=False)
            Ar[i, rj] = bg[rj]
        top_delta = np.abs(model.predict(pd.DataFrame(At, columns=feats)) - base_pred).mean()
        rnd_delta = np.abs(model.predict(pd.DataFrame(Ar, columns=feats)) - base_pred).mean()
        rows.append({"k features removed": k, "change when removing top-SHAP (kW)": top_delta,
                     "change when removing random (kW)": rnd_delta,
                     "fidelity ratio": top_delta / max(rnd_delta, 1e-9)})
    return pd.DataFrame(rows)


def global_importance(model, X: pd.DataFrame) -> pd.Series:
    g = group(contributions(model, X)).drop(columns=["base"])
    return g.abs().mean().sort_values(ascending=False)


def stability(models: list, X: pd.DataFrame) -> pd.DataFrame:
    """Spearman rank agreement of grouped global importance across retrained seeds."""
    imps = [global_importance(m, X) for m in models]
    names = imps[0].index
    rows = []
    for i in range(len(imps)):
        for j in range(i + 1, len(imps)):
            rho = spearmanr(imps[i].reindex(names).values, imps[j].reindex(names).values).statistic
            rows.append({"seed pair": f"{i}-{j}", "Spearman rank agreement": float(rho)})
    return pd.DataFrame(rows)
