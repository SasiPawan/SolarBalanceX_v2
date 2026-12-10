# SolarBalance-X

Balance-aware, uncertainty-calibrated and explainable forecasting of solar generation vs electricity demand, with an interactive what-if dashboard.

## Run in VS Code
1. Unzip the project and open the `SolarBalanceX` folder in VS Code.
2. In the terminal, create an environment (recommended) and install the packages:
   ```
   python -m venv .venv
   .venv\Scripts\activate        # Windows   (macOS/Linux: source .venv/bin/activate)
   pip install -r requirements.txt
   ```
3. Open `run_app.py` and press ▶ **Run**, or use the **Run and Debug** panel and pick "SolarBalance-X dashboard (Streamlit)", or run `streamlit run app.py`.
4. The dashboard opens at http://localhost:8501. The first launch trains the models (about 1 minute). After that, the models load from `artifacts/` instantly.

`python report.py` prints every results table to the terminal, which is handy for your report.

## Tabs
- **Day-ahead balance**: balance fan chart, P(deficit) per hour, coverage KPIs with uncertainty bands, regime label, evening-ramp alert.
- **Why?**: balance attribution (SHAP_PV − SHAP_demand) per hour, a waterfall for a single hour, and fidelity and stability tests.
- **Recommendations**: risk-graded action plan (JSON) → plain-language briefing, with a validator that rejects invented numbers. An LLM is optional: set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`.
- **What-if lab**: solar size, battery, demand growth, load shifting, and heatwave or cloud shocks (re-forecast with the probabilistic models), plus a sizing heatmap.
- **Coverage & regimes**: hourly vs aggregate coverage (gap index) and the learned day types.
- **Model evaluation**: accuracy, naive vs independent vs copula balance uncertainty, surplus/deficit F1, cost-based value, Diebold–Mariano tests, copula correlations, PIT histograms.

## Your own data
In the sidebar choose "Upload my CSV". Hourly CSV with columns:
`timestamp, pv_kw, demand_kw, temp, cloud` (cloud 0–1 or %). Optional columns: `humidity, rain, is_holiday, temp_fc, cloud_fc, humidity_fc, rain_fc`. If the forecast columns are missing, the actual weather is used as the forecast. The last 25% of the data is held out for testing.

## Default data
A synthetic 3-year Bengaluru campus (1400 kWp rooftop solar) generated from solar geometry, monsoon cloud cover, campus occupancy and calendar, cooling and lighting loads, and NWP-style forecast errors in which cloud and temperature errors are physically linked. State this clearly in your report, and swap in real data if you can.

## Code map
`src/data.py` data and features · `src/forecasting.py` quantile models, copula, scenarios · `src/metrics.py` · `src/coverage.py` · `src/explain.py` · `src/regimes.py` · `src/recommend.py` · `src/whatif.py` · `src/pipeline.py` · `app.py` dashboard

## Liquid Glass frontend (Next.js)
A second front-end lives in `../frontend` and reads the same models through a small JSON API.
1. Here: `pip install -r requirements.txt`, then run `run_api.py` (or `uvicorn api:app --port 8000`).
2. In `../frontend`: `npm install`, then `npm run dev`, and open http://localhost:3000.
See `../frontend/README.md` for details. The Streamlit dashboard above keeps working unchanged.

## Forecast window
`src/config.py` trains on 2023-2025 and forecasts every day of 2026 (`TEST_START = "2026-01-01"`,
`SIM_END = "2026-12-31 23:00"`). Changing these retrains the models automatically on the next launch.
