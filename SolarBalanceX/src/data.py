"""Data generation, loading and feature engineering.

The default dataset is a realistic *synthetic* Bengaluru campus (3 years, hourly):
  * solar geometry + Kasten-Czeplak cloud model for PV,
  * monsoon-driven cloud cover, temperature and humidity,
  * campus occupancy (weekdays, weekends, semester breaks, festivals),
  * cooling load that rises with temperature and lighting load that rises with clouds,
  * a "weather forecast" (NWP-like) whose cloud and temperature errors are physically
    linked -- this is exactly why PV and demand forecast errors are correlated.

You can replace it with your own data: see `load_user_csv` (schema in README).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import config as C


# ---------------------------------------------------------------- solar geometry
def clear_sky_ghi(index: pd.DatetimeIndex, lat: float = C.LATITUDE, lon: float = C.LONGITUDE,
                  tz_offset: float = C.TZ_OFFSET_HOURS) -> np.ndarray:
    """Haurwitz clear-sky global horizontal irradiance (W/m2) at the middle of each hour."""
    doy = index.dayofyear.values
    hour = index.hour.values + 0.5
    b = 2 * np.pi * (doy - 81) / 364
    eot = 9.87 * np.sin(2 * b) - 7.53 * np.cos(b) - 1.5 * np.sin(b)          # minutes
    solar_time = hour + (4 * (lon - 15 * tz_offset) + eot) / 60
    hour_angle = np.radians(15 * (solar_time - 12))
    decl = np.radians(23.45) * np.sin(2 * np.pi * (284 + doy) / 365)
    phi = np.radians(lat)
    cos_z = np.sin(phi) * np.sin(decl) + np.cos(phi) * np.cos(decl) * np.cos(hour_angle)
    cos_z = np.clip(cos_z, 0, None)
    ghi = np.where(cos_z > 0.01, 1098 * cos_z * np.exp(-0.057 / np.maximum(cos_z, 0.01)), 0.0)
    return ghi


def cloud_to_ghi(ghi_clear: np.ndarray, cloud: np.ndarray) -> np.ndarray:
    return ghi_clear * (1 - 0.75 * np.clip(cloud, 0, 1) ** 3.4)


def pv_from_weather(ghi: np.ndarray, temp: np.ndarray, capacity_kw: float) -> np.ndarray:
    t_cell = temp + 0.03 * ghi
    pv = capacity_kw * (ghi / 1000) * 0.86 * (1 - 0.004 * (t_cell - 25))
    return np.clip(pv, 0, capacity_kw)


# ---------------------------------------------------------------- calendar
def holiday_flags(index: pd.DatetimeIndex, rng: np.random.Generator) -> np.ndarray:
    dates = pd.Series(index.normalize().unique())
    hol = set()
    for y in sorted(set(index.year)):
        # semester breaks
        hol |= set(pd.date_range(f"{y}-05-20", f"{y}-07-10").normalize())
        hol |= set(pd.date_range(f"{y}-12-22", f"{y}-12-31").normalize())
        hol |= set(pd.date_range(f"{y}-01-01", f"{y}-01-03").normalize())
        # national / festival days (fixed + a few random festival days)
        for md in ["01-26", "08-15", "10-02", "11-01"]:
            hol.add(pd.Timestamp(f"{y}-{md}"))
        cand = dates[(dates.dt.year == y)]
        hol |= set(cand.sample(6, random_state=int(rng.integers(1e6))))
    return index.normalize().isin(list(hol)).astype(int)


# ---------------------------------------------------------------- synthetic campus
def _ar1(n: int, phi: float, sd: float, rng: np.random.Generator) -> np.ndarray:
    e = rng.normal(0, sd * np.sqrt(1 - phi ** 2), n)
    x = np.zeros(n)
    for i in range(1, n):
        x[i] = phi * x[i - 1] + e[i]
    return x


def generate_synthetic(seed: int = C.RANDOM_SEED, pv_capacity_kw: float = C.PV_CAPACITY_KW) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range(C.SIM_START, C.SIM_END, freq="h")
    n = len(idx)
    month = idx.month.values
    hour = idx.hour.values
    doy = idx.dayofyear.values

    # ---- cloud cover: monsoon seasonality + daily persistence + afternoon convection
    seasonal_cloud = np.select(
        [np.isin(month, [6, 7, 8, 9]), np.isin(month, [10, 11]), np.isin(month, [3, 4, 5])],
        [0.66, 0.50, 0.30], default=0.18)
    day_id = (idx.normalize() - idx[0].normalize()).days.values
    daily = _ar1(day_id.max() + 1, 0.6, 0.18, rng)[day_id]
    hourly = _ar1(n, 0.85, 0.10, rng)
    convective = np.where(np.isin(month, [4, 5, 6, 7, 8, 9, 10]),
                          0.18 * np.exp(-((hour - 15.5) ** 2) / 8), 0)
    cloud = np.clip(seasonal_cloud + daily + hourly + convective, 0, 1)

    # ---- temperature (deg C)
    month_mean = np.array([21.5, 23.5, 26, 27.5, 27, 24.5, 23.5, 23.5, 23.5, 23.5, 22, 21])[month - 1]
    diurnal = np.cos(2 * np.pi * (hour - 15) / 24)
    temp = (month_mean + 5.0 * (1 - 0.55 * cloud) * diurnal
            - 3.0 * (cloud - seasonal_cloud) + _ar1(n, 0.9, 0.8, rng))
    humidity = np.clip(55 + 30 * cloud - 1.5 * (temp - month_mean) + rng.normal(0, 4, n), 15, 100)
    rain = np.where(cloud > 0.78, rng.gamma(1.2, 1.5, n) * (cloud - 0.78) * 10, 0.0)

    ghi_clear = clear_sky_ghi(idx)
    ghi = cloud_to_ghi(ghi_clear, cloud)
    pv = pv_from_weather(ghi, temp, pv_capacity_kw) * (1 + rng.normal(0, 0.02, n))
    pv = np.clip(pv, 0, pv_capacity_kw)

    # ---- campus demand (kW)
    hol = holiday_flags(idx, rng)
    dow = idx.dayofweek.values
    weekend = (dow >= 5).astype(int)
    occ_profile = np.clip(np.exp(-((hour - 13) ** 2) / 18) * 1.15, 0, 1)
    occupancy = occ_profile * np.where(hol == 1, 0.25, np.where(weekend == 1, 0.40, 1.0))
    hostel_evening = 120 * np.exp(-((hour - 21) ** 2) / 6)       # hostels, labs at night
    cooling = 32 * np.clip(temp - 23.5, 0, None) * (0.35 + 0.65 * occupancy)
    lighting = 30 * cloud * occupancy + 50 * (ghi_clear < 20) * (hour >= 18)
    trend = 1 + 0.03 * (idx.year.values - idx.year.min()) + 0.03 * (doy / 365)
    demand = (C.BASE_LOAD_KW + 430 * occupancy + hostel_evening + cooling + lighting) * trend
    demand = demand * (1 + _ar1(n, 0.8, 0.022, rng))

    # ---- NWP-style forecast weather.  actual = forecast + error, and the
    # temperature error is tied to the cloud error (cloudier than forecast => cooler).
    e_cloud = _ar1(n, 0.9, 0.13, rng) + np.repeat(rng.normal(0, 0.07, day_id.max() + 1), 24)[: n]
    cloud_fc = np.clip(cloud - e_cloud, 0, 1)
    e_temp = -4.5 * (cloud - cloud_fc) + _ar1(n, 0.9, 0.6, rng)
    temp_fc = temp - e_temp
    humidity_fc = np.clip(humidity + rng.normal(0, 5, n), 15, 100)
    rain_fc = np.clip(rain + rng.normal(0, 0.5, n) * (cloud_fc > 0.7), 0, None)

    df = pd.DataFrame({
        "pv_kw": pv, "demand_kw": demand,
        "temp": temp, "cloud": cloud, "humidity": humidity, "rain": rain,
        "temp_fc": temp_fc, "cloud_fc": cloud_fc, "humidity_fc": humidity_fc, "rain_fc": rain_fc,
        "ghi_clear": ghi_clear, "is_holiday": hol,
    }, index=idx)
    df.index.name = "timestamp"
    return df


# ---------------------------------------------------------------- user data
REQUIRED_COLS = ["timestamp", "pv_kw", "demand_kw", "temp", "cloud"]


def load_user_csv(file) -> pd.DataFrame:
    """Load your own hourly data. Required: timestamp, pv_kw, demand_kw, temp, cloud (0-1).
    Optional: humidity, rain, is_holiday, and forecast columns temp_fc, cloud_fc,
    humidity_fc, rain_fc (if missing, the actual weather is used as a perfect forecast)."""
    df = pd.read_csv(file)
    missing = [c for c in REQUIRED_COLS if c not in df.columns]
    if missing:
        raise ValueError(f"CSV is missing required columns: {missing}")
    df["timestamp"] = pd.to_datetime(df["timestamp"])
    df = df.set_index("timestamp").sort_index()
    df = df[~df.index.duplicated()].asfreq("h")
    df = df.interpolate(limit=6).dropna(subset=["pv_kw", "demand_kw"])
    if df["cloud"].max() > 1.5:          # given in percent
        df["cloud"] = df["cloud"] / 100
    df["humidity"] = df.get("humidity", pd.Series(60.0, index=df.index))
    df["rain"] = df.get("rain", pd.Series(0.0, index=df.index))
    df["is_holiday"] = df.get("is_holiday", pd.Series(0, index=df.index)).astype(int)
    for col in ["temp", "cloud", "humidity", "rain"]:
        if f"{col}_fc" not in df.columns:
            df[f"{col}_fc"] = df[col]
    df["ghi_clear"] = clear_sky_ghi(df.index)
    return df


# ---------------------------------------------------------------- features
FEATURES = ["hour", "hour_sin", "hour_cos", "dow", "is_weekend", "is_holiday",
            "doy_sin", "doy_cos", "ghi_clear", "ghi_fc", "cloud_fc", "temp_fc",
            "humidity_fc", "rain_fc", "pv_lag24", "demand_lag24", "demand_lag168"]


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Day-ahead features: only forecast weather, calendar and lags >= 24h."""
    out = df.copy()
    idx = out.index
    out["hour"] = idx.hour
    out["hour_sin"] = np.sin(2 * np.pi * idx.hour / 24)
    out["hour_cos"] = np.cos(2 * np.pi * idx.hour / 24)
    out["dow"] = idx.dayofweek
    out["is_weekend"] = (idx.dayofweek >= 5).astype(int)
    out["doy_sin"] = np.sin(2 * np.pi * idx.dayofyear / 365.25)
    out["doy_cos"] = np.cos(2 * np.pi * idx.dayofyear / 365.25)
    out["ghi_fc"] = cloud_to_ghi(out["ghi_clear"].values, out["cloud_fc"].values)
    out["pv_lag24"] = out["pv_kw"].shift(24)
    out["demand_lag24"] = out["demand_kw"].shift(24)
    out["demand_lag168"] = out["demand_kw"].shift(168)
    out["balance_kw"] = out["pv_kw"] - out["demand_kw"]
    return out.dropna(subset=["pv_lag24", "demand_lag24", "demand_lag168"])
