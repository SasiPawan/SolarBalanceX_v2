"""Central configuration for SolarBalance-X."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
ARTIFACT_DIR = ROOT / "artifacts"
DATA_DIR.mkdir(exist_ok=True)
ARTIFACT_DIR.mkdir(exist_ok=True)


def _read_dotenv() -> dict[str, str]:
    env_path = ROOT / ".env"
    parsed: dict[str, str] = {}
    if not env_path.exists():
        return parsed
    for line in env_path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k:
            parsed[k] = v
    return parsed


def get_env(name: str, default: str = "") -> str:
    """Read from process env first, falling back to SolarBalanceX/.env (supports live edits)."""
    val = (os.getenv(name) or "").strip()
    if val:
        return val
    return _read_dotenv().get(name, default).strip()

# Site (default: a Bengaluru campus)
LATITUDE = 12.97
LONGITUDE = 77.59
TZ_OFFSET_HOURS = 5.5

# Synthetic campus parameters
PV_CAPACITY_KW = 1400.0         # installed rooftop PV (kWp)
BASE_LOAD_KW = 260.0            # always-on load (servers, hostels, street lights)
SIM_START = "2023-01-01"
SIM_END = "2026-12-31 23:00"
TEST_START = "2026-01-01"       # chronological hold-out: all of 2026 (Jan-Dec), trained on 2023-2025

# Probabilistic forecasting
QUANTILES = [0.05, 0.10, 0.25, 0.50, 0.75, 0.90, 0.95]
N_FOLDS_OOF = 5                 # contiguous time folds for out-of-fold residuals
N_SCENARIOS = 300               # Monte-Carlo balance scenarios per hour
RANDOM_SEED = 42

LGB_PARAMS = dict(
    n_estimators=250,
    learning_rate=0.05,
    num_leaves=31,
    min_child_samples=20,
    subsample=0.9,
    subsample_freq=1,
    colsample_bytree=0.9,
    verbose=-1,
)

# Decision costs (Rs per kWh) used for value-oriented evaluation
COST_DEFICIT = 12.0   # short-notice grid / diesel top-up when we under-plan a deficit
COST_SURPLUS = 4.0    # over-committed purchase / wasted flexibility when we over-plan

# Feature groups used to make explanations readable
FEATURE_GROUPS = {
    "cloud_fc": "Cloud cover",
    "ghi_clear": "Sun position (clear-sky)",
    "ghi_fc": "Forecast irradiance",
    "temp_fc": "Temperature",
    "humidity_fc": "Humidity",
    "rain_fc": "Rain",
    "hour_sin": "Time of day",
    "hour_cos": "Time of day",
    "hour": "Time of day",
    "dow": "Weekday / weekend",
    "is_weekend": "Weekday / weekend",
    "is_holiday": "Holiday / semester break",
    "doy_sin": "Season",
    "doy_cos": "Season",
    "pv_lag24": "Yesterday's pattern",
    "demand_lag24": "Yesterday's pattern",
    "demand_lag168": "Last week's pattern",
    "pv_lag168": "Last week's pattern",
}
