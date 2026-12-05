"""Inference and Newsvendor prep-quantity recommendation for the FastAPI backend."""

from datetime import datetime
from functools import lru_cache
import json

import lightgbm as lgb
import numpy as np
import pandas as pd

from src.config import (
    DATA_PATH,
    MENU_TYPES,
    META_PATH,
    MODEL_PATH,
    RESIDUALS_PATH,
    SHORTAGE_COST_PER_MEAL,
    WASTE_COST_PER_MEAL,
)
from src.features import FEATURE_COLS, TARGET, build_features, encode_menu_type

CRITICAL_RATIO = SHORTAGE_COST_PER_MEAL / (SHORTAGE_COST_PER_MEAL + WASTE_COST_PER_MEAL)


@lru_cache(maxsize=1)
def _load_artifacts():
    """Load LightGBM booster, validation residuals, metadata, and daily history once."""
    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model file not found: {MODEL_PATH}")
    if not RESIDUALS_PATH.exists():
        raise FileNotFoundError(f"Residuals file not found: {RESIDUALS_PATH}")
    if not META_PATH.exists():
        raise FileNotFoundError(f"Metadata file not found: {META_PATH}")
    if not DATA_PATH.exists():
        raise FileNotFoundError(f"Data file not found: {DATA_PATH}")

    booster = lgb.Booster(model_file=str(MODEL_PATH))
    with RESIDUALS_PATH.open("r", encoding="utf-8") as fh:
        residuals = np.asarray(json.load(fh)["residuals"], dtype=float)
    with META_PATH.open("r", encoding="utf-8") as fh:
        meta = json.load(fh)
    history_df = pd.read_csv(DATA_PATH).sort_values("date").reset_index(drop=True)
    return booster, residuals, meta, history_df


def compute_recommendation_metrics(
    forecast: float, baseline_forecast: float, residuals: np.ndarray
) -> dict:
    """Compute interval bounds, Newsvendor prep quantity, expected waste and saving."""
    q10, q90, q_crit = np.quantile(residuals, [0.10, 0.90, CRITICAL_RATIO])
    low = max(float(forecast + q10), 0.0)
    high = max(float(forecast + q90), low)
    prep_quantity = int(round(max(float(forecast + q_crit), 0.0)))

    simulated_demand = np.maximum(forecast + residuals, 0.0)
    expected_waste = float(np.mean(np.maximum(prep_quantity - simulated_demand, 0.0)))

    def _expected_cost(qty: int) -> float:
        waste = np.maximum(qty - simulated_demand, 0.0)
        shortage = np.maximum(simulated_demand - qty, 0.0)
        return float(np.mean(WASTE_COST_PER_MEAL * waste + SHORTAGE_COST_PER_MEAL * shortage))

    baseline_prep = int(round(baseline_forecast))
    expected_saving = float(_expected_cost(baseline_prep) - _expected_cost(prep_quantity))

    return {
        "forecast": round(float(forecast), 1),
        "low": round(low, 1),
        "high": round(high, 1),
        "baseline_forecast": round(float(baseline_forecast), 1),
        "prep_quantity": int(prep_quantity),
        "expected_waste": round(expected_waste, 1),
        "expected_saving": round(expected_saving, 1),
    }


def _build_context_features(
    context: dict, history_df: pd.DataFrame, feature_cols: list[str]
) -> tuple[pd.DataFrame, float]:
    """Construct single-row feature DataFrame from strictly prior history."""
    date_str = context.get("date", "")
    try:
        target_dt = datetime.strptime(date_str, "%Y-%m-%d")
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid date '{date_str}'; expected YYYY-MM-DD.") from exc

    menu_type = context.get("menu_type")
    if menu_type not in MENU_TYPES:
        raise ValueError(f"Unknown menu_type '{menu_type}'; expected one of {MENU_TYPES}.")

    try:
        is_holiday = int(context["is_holiday"])
        is_exam_week = int(context["is_exam_week"])
        is_event = int(context["is_event"])
        temp_c = float(context["temp_c"])
        rain_mm = float(context["rain_mm"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError(f"Invalid context payload: {exc}") from exc

    if is_holiday not in (0, 1) or is_exam_week not in (0, 1) or is_event not in (0, 1):
        raise ValueError("is_holiday, is_exam_week, and is_event must be 0 or 1.")
    if rain_mm < 0:
        raise ValueError("rain_mm must be >= 0.")

    hist = history_df[history_df["date"] < date_str].copy()
    if len(hist) < 7:
        raise ValueError(
            f"Not enough historical days before {date_str} (need at least 7, found {len(hist)})."
        )

    last_hist_dt = datetime.strptime(str(hist["date"].iloc[-1]), "%Y-%m-%d")
    gap_days = (target_dt - last_hist_dt).days

    if gap_days == 1:
        target_row = pd.DataFrame(
            [
                {
                    "date": date_str,
                    TARGET: np.nan,
                    "meals_prepared": 0,
                    "weekday": target_dt.weekday(),
                    "is_holiday": is_holiday,
                    "is_exam_week": is_exam_week,
                    "is_event": is_event,
                    "menu_type": menu_type,
                    "temp_c": temp_c,
                    "rain_mm": rain_mm,
                }
            ]
        )
        combined = pd.concat([hist.tail(14), target_row], ignore_index=True)
        featured = build_features(combined).iloc[[-1]]
        X = featured[feature_cols]
        baseline_forecast = float(X["lag_7"].iloc[0])
        return X, baseline_forecast

    # When predicting more than 1 day past last history, use latest available proxies.
    same_weekday = hist[hist["weekday"] == target_dt.weekday()]
    lag_7_val = (
        float(same_weekday[TARGET].iloc[-1])
        if not same_weekday.empty
        else float(hist[TARGET].iloc[-7])
    )
    row = {
        "lag_1": float(hist[TARGET].iloc[-1]),
        "lag_7": lag_7_val,
        "roll_mean_7": float(hist[TARGET].tail(7).mean()),
        "weekday": target_dt.weekday(),
        "month": target_dt.month,
        "is_holiday": is_holiday,
        "is_exam_week": is_exam_week,
        "is_event": is_event,
        "menu_type": encode_menu_type(menu_type),
        "temp_c": temp_c,
        "rain_mm": rain_mm,
    }
    X = pd.DataFrame([row])[feature_cols]
    return X, lag_7_val


def recommend(context: dict) -> dict:
    """Predict next-day demand and return prep recommendation matching API contract."""
    booster, residuals, meta, history_df = _load_artifacts()
    feature_cols = meta.get("feature_cols", FEATURE_COLS)

    X, baseline_forecast = _build_context_features(context, history_df, feature_cols)
    forecast = float(booster.predict(X)[0])

    result = compute_recommendation_metrics(forecast, baseline_forecast, residuals)

    warnings = []
    if int(context["is_holiday"]) == 1:
        warnings.append("Holiday flagged: expect substantially lower campus footfall.")
    if int(context["is_event"]) == 1:
        warnings.append("Campus event flagged: expect elevated demand and variance.")
    if float(context["rain_mm"]) >= 20.0:
        warnings.append("Heavy rainfall (>=20 mm) may reduce canteen walk-ins.")
    result["warning"] = " ".join(warnings) if warnings else None
    return result


def get_meta() -> dict:
    """Return model and dataset metadata matching /api/meta contract."""
    _, _, meta, history_df = _load_artifacts()
    return {
        "last_history_date": str(history_df["date"].max()),
        "menu_types": list(meta.get("menu_types", MENU_TYPES)),
        "model_trained_until": str(meta["train_end"]),
        "lightgbm_version": str(meta["lightgbm_version"]),
    }
