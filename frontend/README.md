# SolarBalance-X · Liquid Glass frontend

Next.js (App Router) + Tailwind CSS v4 + Framer Motion + React Three Fiber.
It reads live forecasts from the Python API in `../SolarBalanceX/api.py`
(the same models as the Streamlit dashboard, which still works as before).

## Run it (two terminals)

**1. Python API** (in `SolarBalanceX`):
```
venv\Scripts\activate
pip install -r requirements.txt        # adds fastapi + uvicorn
python run_api.py                      # or: uvicorn api:app --port 8000
```
The first start trains the models (about a minute); after that they load from `artifacts/`.

**2. Frontend** (in `frontend`, needs Node.js 20+):
```
npm install
npm run dev
```
Open http://localhost:3000. Browser calls to `/api/*` are proxied to the API on port 8000
(change with the `SBX_API_URL` environment variable). If the API is not running, the page
still loads with clearly labelled demo data.

Production build: `npm run build` then `npm start`.

## Components
- `components/LiquidCanvas.tsx` – WebGL void: grid backdrop, chrome headline, three morphing
  glass blobs (`MeshTransmissionMaterial`: transmission 1, IOR 1.52, thickness 2.5,
  chromatic aberration 0.08, roughness 0.05), studio softbox lighting, `dpr={[1, 2]}`.
- `components/GlassCard.tsx` – glass fill + blur/saturate, 1px specular rim, inset depth,
  cursor-tracking glint (`--mouse-x/--mouse-y`, rAF-throttled), SVG turbulence ripple.
- `components/ChromeButton.tsx` – glass CTA with pulsing crimson core and liquid fill.
- `components/Navbar.tsx` – floating pill dock with a magnetic crimson indicator.
- `components/LensCursor.tsx`, `GrainOverlay.tsx`, `LiquidFilters.tsx` – cursor, film grain, SVG filters.
- `components/cards/*` – oscilloscope, chrome rotary knob, refraction lab, deficit bars.
- `components/GlassDatePicker.tsx` – calendar limited to the forecast window (2026).
- `lib/api.ts` – typed API client + demo fallback; `lib/store.tsx` – shared state.
