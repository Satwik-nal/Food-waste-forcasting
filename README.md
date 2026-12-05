# Canteen Food Waste Forecasting (Neural Nexus, PS 05)

## Problem
Campus canteens face daily meal demand fluctuations that lead to food waste when too much is prepared or unmet student demand when too little is cooked. Simple rules of thumb based on recent averages miss the impact of holidays, exam weeks, campus events, menu choices, and weather. This project predicts next-day meal demand with an uncertainty range and recommends an actionable preparation quantity that balances waste and shortage costs.

## Approach
The system follows a five-stage pipeline documented in [ARCHITECTURE.md](ARCHITECTURE.md):

1. **Synthetic data (`src/data_gen.py`)**: Generates daily canteen demand and current-practice preparation counts (`data/canteen_daily.csv`) from weekday, academic calendar, event, menu, and weather signals.
2. **Feature engineering & time split (`src/features.py`)**: Builds lag, rolling-mean, calendar, and context features without leakage, using strictly chronological train/validation/test splits.
3. **Baselines & LightGBM (`src/baselines.py`, `src/model.py`)**: Compares `naive_last_week` and `moving_avg_7` baselines against a LightGBM regressor (`models/lgbm_model.txt`) and records validation residuals (`models/val_residuals.json`).
4. **Newsvendor recommendation (`src/recommend.py`)**: Computes the point forecast, an 80% prediction interval, and a cost-aware preparation quantity using the critical ratio of shortage vs. waste cost.
5. **FastAPI + React app (`api/`, `frontend/`)**: Serves the recommendation, kitchen ingredient staff sheet, and model evaluation tabs from a single FastAPI server (`api/main.py`). *Status: the FastAPI API and React UI are implemented and currently run in `stub` demo mode (`api/stub_recommend.py`) until the ML pipeline in `src/` and artifacts in `models/` and `results/` are generated.*

## How to run
Run all commands from the repository root.

### 1. Setup
```bash
python3.11 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd frontend && npm ci && cd ..
```

### 2. Run the ML pipeline (once `src/` is implemented)
```bash
python -m src.data_gen
python -m src.model
python -m src.evaluate
python -m src.simulate
```

### 3. Run the web application
Production / single-server mode:
```bash
cd frontend && npm run build && cd ..
uvicorn api.main:app --host 0.0.0.0 --port 8000
```
Then open `http://localhost:8000`.

Development mode (two terminals):
```bash
uvicorn api.main:app --reload --port 8000      # terminal 1
cd frontend && npm run dev                      # terminal 2 -> http://localhost:5173
```

## Results
`results/metrics.json` and `results/impact.json` have not been generated yet. All figures below will be populated from those files once available.

### Model vs. Baselines (`results/metrics.json`)
- Test period: TBD (`start` to `end`, TBD days)
- 80% interval coverage: TBD

| Model | MAE (meals) | MAPE (%) |
|---|---|---|
| Naive last week | TBD | TBD |
| 7-day moving average | TBD | TBD |
| LightGBM | TBD | TBD |

### Simulated Impact (`results/impact.json`)
- Cost assumptions: waste = TBD / meal, shortage = TBD / meal
- Current rule wasted meals: TBD | short meals: TBD | total cost: TBD
- Recommended wasted meals: TBD | short meals: TBD | total cost: TBD
- Waste reduction: TBD
- Total cost saving: TBD
- Cost saving per day: TBD

## Limitations
- **Synthetic data**: `data/canteen_daily.csv` is synthetically generated rather than observed from an actual canteen.
- **Assumed costs and recipes**: Waste/shortage meal costs and per-meal ingredient kg multipliers in `api/staff_sheet.py` are editable placeholder assumptions, not measured operational values.
- **Single canteen scope**: The model and menu structure cover one canteen only.
- **No real-world validation**: Forecast accuracy and cost savings have not been validated in live kitchen operations.

## Disclosures
See [DISCLOSURES.md](DISCLOSURES.md) for full disclosures of AI tools, synthetic data, open-source libraries, and modeling assumptions.
