"""Accuracy metrics AND balance-aware / value-oriented metrics.

Why both?  A forecast can have a low RMSE and still call the wrong sign of the
energy balance (surplus vs deficit) at the hours that matter.  We also avoid MAPE
because solar output is zero every night (division by zero).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.stats import norm

from . import config as C


def mae(y, yhat):
    return float(np.mean(np.abs(np.asarray(y) - np.asarray(yhat))))


def rmse(y, yhat):
    return float(np.sqrt(np.mean((np.asarray(y) - np.asarray(yhat)) ** 2)))


def mase(y, yhat, scale):
    """MAE scaled by the in-sample MAE of a 24h seasonal-naive forecast."""
    return mae(y, yhat) / scale if scale > 0 else np.nan


def seasonal_naive_scale(train_series: pd.Series, lag: int = 24, mask=None) -> float:
    s = train_series.values
    diff = np.abs(s[lag:] - s[:-lag])
    if mask is not None:
        diff = diff[np.asarray(mask)[lag:]]
    return float(np.mean(diff))


def pinball(Q: np.ndarray, y: np.ndarray, levels=C.QUANTILES) -> float:
    losses = []
    for j, q in enumerate(levels):
        d = y - Q[:, j]
        losses.append(np.mean(np.maximum(q * d, (q - 1) * d)))
    return float(np.mean(losses))


def crps_samples(samples: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Per-hour CRPS from Monte-Carlo samples (energy form)."""
    S = samples.shape[1]
    half = S // 2
    t1 = np.abs(samples - y[:, None]).mean(axis=1)
    t2 = np.abs(samples[:, :half] - samples[:, half:2 * half]).mean(axis=1)
    return t1 - 0.5 * t2


def interval_stats(lo, hi, y):
    lo, hi, y = map(np.asarray, (lo, hi, y))
    return {"coverage": float(np.mean((y >= lo) & (y <= hi))), "avg_width_kw": float(np.mean(hi - lo))}


# ---------------------------------------------------------------- balance-aware
def sign_metrics(y_balance: np.ndarray, p_deficit: np.ndarray, threshold: float = 0.5) -> dict:
    actual_def = y_balance < 0
    pred_def = p_deficit >= threshold
    tp = np.sum(actual_def & pred_def)
    fp = np.sum(~actual_def & pred_def)
    fn = np.sum(actual_def & ~pred_def)
    tn = np.sum(~actual_def & ~pred_def)

    def f1(tp_, fp_, fn_):
        p = tp_ / (tp_ + fp_) if tp_ + fp_ else 0.0
        r = tp_ / (tp_ + fn_) if tp_ + fn_ else 0.0
        return 2 * p * r / (p + r) if p + r else 0.0

    return {
        "deficit_F1": float(f1(tp, fp, fn)),
        "surplus_F1": float(f1(tn, fn, fp)),
        "deficit_miss_rate": float(fn / max(tp + fn, 1)),
        "false_alarm_rate": float(fp / max(fp + tn, 1)),
        "sign_accuracy": float((tp + tn) / len(y_balance)),
    }


def brier(y_balance, p_deficit):
    return float(np.mean((p_deficit - (np.asarray(y_balance) < 0)) ** 2))


def decision_threshold(cost_deficit=C.COST_DEFICIT, cost_surplus=C.COST_SURPLUS) -> float:
    """Newsvendor critical ratio: the quantile of the deficit distribution to plan for."""
    return cost_deficit / (cost_deficit + cost_surplus)


def planning_cost(planned_import: np.ndarray, actual_deficit: np.ndarray,
                  cost_deficit=C.COST_DEFICIT, cost_surplus=C.COST_SURPLUS) -> np.ndarray:
    """Cost of committing `planned_import` kWh of grid energy ahead of time.
    Under-planning costs cost_deficit per kWh, over-planning costs cost_surplus per kWh."""
    short = np.maximum(actual_deficit - planned_import, 0)
    over = np.maximum(planned_import - actual_deficit, 0)
    return cost_deficit * short + cost_surplus * over


def diebold_mariano(loss_a: np.ndarray, loss_b: np.ndarray, lag: int = 24) -> dict:
    """DM test (Newey-West variance). Negative statistic => model A has lower loss."""
    d = np.asarray(loss_a) - np.asarray(loss_b)
    n = len(d)
    dbar = d.mean()
    dc = d - dbar
    gamma0 = np.dot(dc, dc) / n
    var = gamma0
    for k in range(1, lag + 1):
        w = 1 - k / (lag + 1)
        var += 2 * w * np.dot(dc[k:], dc[:-k]) / n
    stat = dbar / np.sqrt(max(var, 1e-12) / n)
    p = 2 * (1 - norm.cdf(abs(stat)))
    return {"DM_stat": float(stat), "p_value": float(p), "mean_loss_diff": float(dbar)}
