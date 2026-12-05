"""FastAPI application serving /api/* routes and built frontend/dist."""

import csv
import json
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.schemas import (  # noqa: E402
    HealthResponse,
    MetaResponse,
    RecommendRequest,
    RecommendResponse,
    StaffSheetRequest,
    StaffSheetResponse,
)
from api.staff_sheet import staff_sheet as build_staff_sheet  # noqa: E402
from api.stub_recommend import (  # noqa: E402
    get_meta as stub_get_meta,
    recommend as stub_recommend,
)

DATA_PATH = ROOT / "data" / "canteen_daily.csv"
MODELS_DIR = ROOT / "models"
RESULTS_DIR = ROOT / "results"
FRONTEND_DIST = ROOT / "frontend" / "dist"

REQUIRED_ARTIFACTS = [
    MODELS_DIR / "lgbm_model.txt",
    MODELS_DIR / "val_residuals.json",
    MODELS_DIR / "model_meta.json",
]


def _load_recommender():
    if not all(path.exists() for path in REQUIRED_ARTIFACTS):
        return stub_recommend, stub_get_meta, "stub"
    try:
        from src.recommend import get_meta as real_get_meta, recommend as real_recommend

        return real_recommend, real_get_meta, "real"
    except Exception:
        return stub_recommend, stub_get_meta, "stub"


_recommend_fn, _get_meta_fn, MODE = _load_recommender()

app = FastAPI(title="Canteen Food Waste Forecasting API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _read_result_json(filename: str):
    path = RESULTS_DIR / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="results not generated yet")
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


@app.get("/api/health", response_model=HealthResponse)
def health():
    return {"status": "ok", "mode": MODE}


@app.get("/api/meta", response_model=MetaResponse)
def meta():
    return _get_meta_fn()


@app.post("/api/recommend", response_model=RecommendResponse)
def recommend(payload: RecommendRequest):
    try:
        return _recommend_fn(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/staff-sheet", response_model=StaffSheetResponse)
def staff_sheet(payload: StaffSheetRequest):
    try:
        return build_staff_sheet(payload.prep_quantity, payload.menu_type)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/metrics")
def metrics():
    return _read_result_json("metrics.json")


@app.get("/api/impact")
def impact():
    return _read_result_json("impact.json")


@app.get("/api/test-predictions")
def test_predictions():
    return _read_result_json("test_predictions.json")


@app.get("/api/history")
def history(days: int = Query(default=60, ge=1, le=1000)):
    if not DATA_PATH.exists():
        raise HTTPException(status_code=404, detail="results not generated yet")
    with DATA_PATH.open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    recent = rows[-days:]
    return [
        {
            "date": row["date"],
            "meals_served": int(row["meals_served"]),
            "meals_prepared": int(row["meals_prepared"]),
        }
        for row in recent
    ]


if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
