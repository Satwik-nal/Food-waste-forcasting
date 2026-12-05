# Architecture

## 1. Overview

```mermaid
flowchart LR
    subgraph ML["ML (src/) — Shreyas"]
        G[data_gen.py] --> D[(data/canteen_daily.csv)]
        D --> F[features.py]
        F --> B[baselines.py]
        F --> M[model.py]
        M --> A[(models/lgbm_model.txt<br/>val_residuals.json<br/>model_meta.json)]
        A --> R[recommend.py]
        R --> E[evaluate.py]
        R --> S[simulate.py]
        E --> RES[(results/metrics.json<br/>test_predictions.json)]
        S --> IMP[(results/impact.json)]
    end

    subgraph BE["Backend (api/) — FastAPI"]
        MAIN[main.py] -->|import| R
        MAIN --> SS[staff_sheet.py]
        MAIN -.fallback.-> STUB[stub_recommend.py]
        MAIN -->|read| RES
        MAIN -->|read| IMP
        MAIN -->|read| D
    end

    subgraph FE["Frontend (frontend/) — React + Vite"]
        UI[App.jsx] --> API[api.js fetch /api/*]
    end

    API -->|JSON over HTTP| MAIN
```

Key integration decisions:
1. **The backend imports the ML code; it never reimplements it.** `api/main.py` calls `src.recommend.recommend()`. Feature building lives in exactly one place (`src/features.py`), so training and serving cannot drift apart.
2. **One Python environment, one `requirements.txt`** for ML and backend.
3. **The model is saved in LightGBM's native text format**, not pickle/joblib. A pickle made on Kaggle with one library version can fail to load on a laptop with another; the text format is stable across versions.
4. **Menu types are encoded by a fixed list** (`MENU_TYPES` in `src/config.py`), not by pandas category codes, so the integer for "Biryani" is the same at training and at serving.
5. **The frontend only knows the HTTP contract** in PROJECT_CONTEXT.md. It never reads files from the repo.
6. **Same origin everywhere.** In development, Vite proxies `/api` to FastAPI. In production, FastAPI serves the built frontend. No CORS problems and no hard-coded hosts.
7. **Stub-first.** The backend ships `stub_recommend.py` with the exact output shape, so the frontend and backend can be built and tested before the model exists.

## 2. Pinned versions and compatibility

### Python side (ML + backend) — `requirements.txt`
| Package | Version | Why this version / compatibility notes |
|---|---|---|
| Python | **3.11.x** | Supported by every package below; widest wheel availability on Windows, macOS and Linux. Avoid 3.13 (some wheels lag). |
| numpy | 2.2.6 | Supported by pandas 2.2.3, scipy 1.15.3, scikit-learn 1.6.1 and LightGBM 4.6.0. |
| pandas | 2.2.3 | First pandas 2.2 release with numpy 2.x support and Python 3.13 wheels; stable with numpy 2.2. |
| scipy | 1.15.3 | Required by scikit-learn and LightGBM; built against numpy 2.x. |
| scikit-learn | 1.6.1 | Only used for metrics/helpers; supports numpy 2.x and Python 3.9–3.13. |
| lightgbm | 4.6.0 | Supports numpy 2.x. Model saved as text, so minor version differences on load are tolerated. |
| matplotlib | 3.10.3 | Only for ML notebooks/EDA. The app's charts are drawn by the frontend. |
| fastapi | 0.115.12 | Uses Pydantic v2; pins a compatible Starlette automatically. |
| pydantic | 2.11.5 | Within FastAPI 0.115's supported range (>=1.7.4, <3). Use v2 syntax only. |
| uvicorn[standard] | 0.34.3 | ASGI server for FastAPI. |
| httpx | 0.28.1 | Required by FastAPI's `TestClient` in tests. |
| pytest | 8.3.5 | Tests. |

### Frontend side — `frontend/package.json`
| Package | Version | Compatibility notes |
|---|---|---|
| Node.js | **22 LTS** | Vite 6 supports Node 18, 20 and 22+. Node 20 is past end of life, so use 22. |
| npm | the one bundled with Node 22 | Commit `package-lock.json`; teammates install with `npm ci`. |
| react / react-dom | 18.3.1 | Recharts 2.x is fully compatible with React 18 (React 19 needs extra overrides, so avoid it). |
| recharts | 2.15.3 | Charts for forecast vs actual and model vs baseline. |
| vite | 6.3.5 | Dev server + build. |
| @vitejs/plugin-react | 4.4.1 | Compatible with Vite 6. |

Plain JavaScript (JSX), no TypeScript, to keep setup time near zero. Styling with plain CSS.

`frontend/package.json` (dependencies section):
```json
{
  "name": "canteen-forecast-ui",
  "private": true,
  "type": "module",
  "scripts": { "dev": "vite", "build": "vite build", "preview": "vite preview" },
  "dependencies": { "react": "18.3.1", "react-dom": "18.3.1", "recharts": "2.15.3" },
  "devDependencies": { "vite": "6.3.5", "@vitejs/plugin-react": "4.4.1" }
}
```

`frontend/vite.config.js`:
```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
```
The frontend always calls relative URLs like `fetch("/api/recommend")`. Never `http://localhost:8000/...`.

### Training on Kaggle (optional)
The synthetic dataset is small (~730 rows), so training locally with `python -m src.model` takes seconds and is the default. If you train on Kaggle anyway:
1. First cell: `!pip install -q numpy==2.2.6 pandas==2.2.3 scipy==1.15.3 scikit-learn==1.6.1 lightgbm==4.6.0`, then **restart the kernel**.
2. Use the same `src/` code (upload the repo as a Kaggle dataset or clone it).
3. Download `models/*` and `results/*` and commit them to the repo.

## 3. Components

### ML (`src/`)
- `data_gen.py`: writes `data/canteen_daily.csv` with a fixed seed. Demand = weekday pattern + term/exam/holiday/event effects + menu effect + weather effect + noise. `meals_prepared` = the current rule (e.g. last week's served + a fixed buffer, plus noise).
- `features.py`: lags, rolling mean, calendar, context; chronological split.
- `model.py`: trains LightGBM on train only, saves the three artifacts.
- `recommend.py`: loads artifacts once (module-level cache), builds the feature row from history before the target date, returns the contract dict. Newsvendor rule: `critical_ratio = shortage_cost / (shortage_cost + waste_cost)`; `prep = forecast + quantile(val_residuals, critical_ratio)`.
- `evaluate.py`, `simulate.py`: write the result JSONs.

### Backend (`api/`)
- `main.py`:
  - On startup, try `from src.recommend import recommend, get_meta`. If that fails or artifacts are missing, use `api/stub_recommend.py` and set `mode = "stub"`.
  - Routes exactly as listed in PROJECT_CONTEXT.md, all under `/api`.
  - Pydantic models in `schemas.py` validate requests (`menu_type` restricted to `MENU_TYPES`, flags 0/1, `rain_mm >= 0`) and responses.
  - Converts `ValueError` from `recommend()` into HTTP 422.
  - Result files missing → HTTP 404 with `{"detail": "results not generated yet"}` (never a 500).
  - After all API routes, if `frontend/dist` exists, mount it with `StaticFiles(directory=..., html=True)` at `/`.
  - Add `CORSMiddleware` allowing `http://localhost:5173` only as a safety net; the proxy makes it unnecessary in normal use.
- `staff_sheet.py`: per-meal kg for rice, dal, vegetables, oil, flour, with per-menu adjustments, in a clearly labeled `ASSUMPTIONS` dict.

### Frontend (`frontend/`)
- `src/api.js`: one function per endpoint; all use `fetch("/api/...")`; throw a readable error on non-2xx.
- Screens (tabs):
  1. **Recommendation**: inputs (date defaulting to `last_history_date + 1` from `/api/meta`, holiday, exam week, event, menu type from `/api/meta`, temperature, rainfall) → three cards: forecast with range, recommended prep quantity, expected saving vs baseline (Rs). Show `warning` if not null.
  2. **Staff sheet**: table from `/api/staff-sheet` plus a "Copy for WhatsApp" button using `plain_text`. Label "Assumptions: editable".
  3. **Model vs baseline**: MAE/MAPE table and bar chart from `/api/metrics`; forecast vs actual line chart with shaded low–high band from `/api/test-predictions`; impact headline from `/api/impact`.
- If `/api/health` returns `mode: "stub"`, show a banner "DEMO MODE: placeholder numbers".
- If a results endpoint returns 404, show "Results not generated yet" instead of crashing.

## 4. Running

Run every command from the **repo root**.

Setup (once):
```bash
python3.11 -m venv .venv
# macOS/Linux: source .venv/bin/activate   Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd frontend && npm ci && cd ..
```

ML pipeline:
```bash
python -m src.data_gen
python -m src.model
python -m src.evaluate
python -m src.simulate
```

Development (two terminals):
```bash
uvicorn api.main:app --reload --port 8000      # terminal 1
cd frontend && npm run dev                      # terminal 2 → open http://localhost:5173
```

Production / demo (one process, one URL):
```bash
cd frontend && npm run build && cd ..
uvicorn api.main:app --host 0.0.0.0 --port 8000  # open http://localhost:8000
```

Optional hosting (e.g. Render, one web service):
- Build command: `pip install -r requirements.txt && cd frontend && npm ci && npm run build`
- Start command: `uvicorn api.main:app --host 0.0.0.0 --port $PORT`

Tests:
```bash
pytest -q
```

## 5. Integration timeline (10 hours)
| Time | ML | Backend | Frontend |
|---|---|---|---|
| 0:00–0:30 | Scaffold repo, push this file, PROJECT_CONTEXT.md, requirements.txt | Pull, create venv, install | Pull, `npm create vite` into `frontend/`, pin versions above |
| 0:30–2:00 | data_gen, features | All routes working with the stub; `/api/health` says "stub" | Layout + all three tabs against the stub API |
| 2:00–4:30 | baselines, model, recommend; push artifacts | staff_sheet, tests, 404 handling | Charts (fake JSON shaped like the contract until real files land) |
| **4:30** | **Integration checkpoint 1**: backend switches to real `recommend`; `/api/health` says "real"; `pytest` passes | | |
| 4:30–7:00 | evaluate, simulate; push results JSONs | Static frontend mount; production run | Real metrics/impact/predictions wired in |
| **7:00** | **Integration checkpoint 2**: full demo on one URL from a fresh clone | | |
| 7:00–8:30 | README results, slides numbers | Hosting (optional) | Polish, empty/error states |
| **8:30** | **Code freeze.** Only bug fixes after this. | | |
| 8:30–10:00 | Rehearse demo, record backup video | | |

## 6. Known pitfalls (check these first when something breaks)
- **`ModuleNotFoundError: src`**: you ran uvicorn from inside `api/`. Run from the repo root as `uvicorn api.main:app`.
- **File not found for data/models**: someone used a cwd-relative path. Use `config.ROOT`.
- **Model loads but predictions are nonsense**: menu_type encoding differs between training and serving, or feature column order differs. Always pass `FEATURE_COLS` in the order stored in `model_meta.json`.
- **`Object of type float32 is not JSON serializable`**: `recommend()` returned numpy types. Wrap outputs in `float()`/`int()`.
- **LightGBM install fails on macOS (Apple Silicon)**: run `brew install libomp` first.
- **Frontend gets HTML instead of JSON**: the request missed the `/api` prefix, or the static mount was added before the API routes.
- **Kaggle numpy/pandas errors after pip install**: you didn't restart the kernel.

## 7. Directory structure
```
food-waste-forecasting/
├── PROJECT_CONTEXT.md          shared   the contract (interfaces, API, rules)
├── ARCHITECTURE.md             shared   diagram, versions, run commands
├── README.md                   shared   problem, approach, how to run, results, limitations
├── DISCLOSURES.md              shared   AI tools, datasets, libraries, assumptions
├── requirements.txt            shared   pinned Python deps (ML + backend)
├── .gitignore                  shared
│
├── data/
│   └── canteen_daily.csv       ML       synthetic, generated by src/data_gen.py
│
├── src/                        ML       the whole ML pipeline
│   ├── __init__.py
│   ├── config.py               paths, costs, MENU_TYPES
│   ├── data_gen.py             synthetic data generator
│   ├── features.py             build_features(), time_split()
│   ├── baselines.py            naive_last_week, moving_avg_7, mae, mape
│   ├── model.py                trains LightGBM, saves models/*
│   ├── recommend.py            recommend(), get_meta()  ← the only thing the backend calls
│   ├── evaluate.py             writes metrics.json, test_predictions.json
│   └── simulate.py             writes impact.json
│
├── models/                     ML       committed (the app needs them)
│   ├── lgbm_model.txt
│   ├── val_residuals.json
│   └── model_meta.json
│
├── results/                    ML       committed (the app reads them)
│   ├── metrics.json
│   ├── impact.json
│   └── test_predictions.json
│
├── notebooks/                  ML       optional Kaggle/EDA notebooks
│
├── api/                        Backend  FastAPI
│   ├── __init__.py
│   ├── main.py                 app, routes, serves frontend/dist
│   ├── schemas.py              Pydantic request/response models
│   ├── staff_sheet.py          prep quantity → kg of ingredients (assumptions)
│   └── stub_recommend.py       fake recommend()/get_meta() until models/ exists
│
├── frontend/                   Frontend Vite + React
│   ├── package.json
│   ├── package-lock.json       committed; install with npm ci
│   ├── vite.config.js          proxies /api → :8000 in dev
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx             3 tabs: Recommendation, Staff sheet, Model vs baseline
│       ├── api.js              one fetch function per /api endpoint
│       └── App.css
│
└── tests/
    ├── test_contract.py        shared   recommend() keys/types match PROJECT_CONTEXT.md
    └── test_api.py             Backend  every endpoint returns the documented shape
```
