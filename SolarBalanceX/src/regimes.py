"""Balance regime discovery: cluster days by the *shape* of their 24h energy balance."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans


def daily_profiles(balance: pd.Series) -> pd.DataFrame:
    df = balance.to_frame("b")
    df["date"] = df.index.normalize()
    df["hour"] = df.index.hour
    prof = df.pivot_table(index="date", columns="hour", values="b")
    return prof.dropna()


def fit_regimes(balance: pd.Series, context: pd.DataFrame, k: int = 4, seed: int = 42) -> dict:
    prof = daily_profiles(balance)
    km = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(prof.values)
    labels = pd.Series(km.labels_, index=prof.index)
    cent = pd.DataFrame(km.cluster_centers_, columns=prof.columns)

    ctx = context.copy()
    ctx["date"] = ctx.index.normalize()
    daily_ctx = ctx.groupby("date").agg(cloud=("cloud_fc", "mean"), holiday=("is_holiday", "max"),
                                        weekend=("is_weekend", "max"), temp=("temp_fc", "max"))
    daily_ctx = daily_ctx.reindex(prof.index)

    stats = pd.DataFrame({
        "daily_mean_kw": cent.mean(axis=1),
        "noon_kw": cent[[10, 11, 12, 13]].mean(axis=1),
        "evening_kw": cent[[18, 19, 20, 21]].mean(axis=1),
        "days": labels.value_counts().sort_index(),
        "avg_cloud": daily_ctx.groupby(labels.values)["cloud"].mean(),
        "holiday_or_weekend_share": daily_ctx.groupby(labels.values).apply(
            lambda g: float(((g.holiday + g.weekend) > 0).mean())),
    })
    stats["swing_kw"] = stats.noon_kw - stats.evening_kw
    names = _name_clusters(stats)
    stats["regime"] = [names[i] for i in stats.index]
    return {"model": km, "labels": labels.map(names), "centroids": cent, "stats": stats, "names": names}


def _name_clusters(stats: pd.DataFrame) -> dict:
    remaining = list(stats.index)
    names = {}
    hi = stats.loc[remaining, "daily_mean_kw"].idxmax()
    names[hi] = "Surplus-heavy day (sunny, light load)"
    remaining.remove(hi)
    lo = stats.loc[remaining, "noon_kw"].idxmin()
    names[lo] = "Deficit day (cloudy / monsoon)"
    remaining.remove(lo)
    if remaining:
        sw = stats.loc[remaining, "swing_kw"].idxmax()
        names[sw] = "Duck-curve day (noon surplus, steep evening ramp)"
        remaining.remove(sw)
    for i, r in enumerate(remaining):
        names[r] = "Near-balanced day (thin noon surplus)" if i == 0 else f"Mixed day {i}"
    return names


def assign(regimes: dict, profile_24h: np.ndarray) -> str:
    idx = int(regimes["model"].predict(np.asarray(profile_24h).reshape(1, -1))[0])
    return regimes["names"][idx]
