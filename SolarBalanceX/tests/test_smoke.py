"""Quick checks:  python -m pytest -q   (pytest is optional)"""
import numpy as np

from src.data import generate_synthetic, build_features
from src.recommend import validate_numbers
from src.whatif import battery_dispatch


def test_data_shapes():
    f = build_features(generate_synthetic())
    assert len(f) > 20000
    assert (f["pv_kw"] >= 0).all()


def test_battery_never_negative():
    pv = np.array([0, 500, 800, 300, 0.0])
    d = np.array([300, 300, 300, 400, 500.0])
    used, grid, spill, soc = battery_dispatch(pv, d, 500, 250)
    assert (grid >= -1e-9).all() and (soc >= -1e-9).all() and (soc <= 500 + 1e-9).all()
    assert np.allclose(used + grid, d[:, None])


def test_validator_catches_invented_numbers():
    plan = {"solar_coverage_pct": 45.2, "windows": [{"energy_kwh": 300}]}
    assert validate_numbers("Coverage is 45.2% with 300 kWh surplus.", plan)[0]
    assert not validate_numbers("Coverage is 61.7% with 300 kWh surplus.", plan)[0]
