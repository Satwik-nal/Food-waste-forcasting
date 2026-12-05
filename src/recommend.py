from datetime import datetime, timedelta
import json
import math
import lightgbm
import numpy as np
import pandas as pd

import src.config as config
from src.features import TARGET, build_features

_CACHE: dict | None = None


def _get_cache() -> dict:
    global _CACHE
    if _CACHE is None:
        history = pd.read_csv(config.DATA_PATH).sort_values("date").reset_index(drop=True)
        booster = lightgbm.Booster(model_file=str(config.MODEL_PATH))
        with open(config.RESIDUALS_PATH, "r", encoding="utf-8") as f:
            residuals = np.asarray(json.load(f)["residuals"], dtype=float)
        with open(config.META_PATH, "r", encoding="utf-8") as f:
            meta = json.load(f)
        _CACHE = {
            "history": history,
            "booster": booster,
            "residuals": residuals,
            "meta": meta,
        }
    return _CACHE


def newsvendor_quantity(forecast: float, residuals) -> int:
    critical_ratio = config.SHORTAGE_COST_PER_MEAL / (
        config.SHORTAGE_COST_PER_MEAL + config.WASTE_COST_PER_MEAL
    )
    q = float(forecast) + float(np.quantile(residuals, critical_ratio))
    return int(round(max(q, 0.0)))


def expected_cost(q: float, forecast: float, residuals) -> float:
    demand_samples = float(forecast) + np.asarray(residuals, dtype=float)
    waste = np.maximum(float(q) - demand_samples, 0.0)
    shortage = np.maximum(demand_samples - float(q), 0.0)
    cost = config.WASTE_COST_PER_MEAL * waste + config.SHORTAGE_COST_PER_MEAL * shortage
    return float(np.mean(cost))


def get_meta() -> dict:
    cache = _get_cache()
    history = cache["history"]
    meta = cache["meta"]
    return {
        "last_history_date": str(history["date"].iloc[-1]),
        "menu_types": [str(m) for m in meta["menu_types"]],
        "model_trained_until": str(meta["val_end"]),
        "lightgbm_version": str(meta["lightgbm_version"]),
    }


def recommend(context: dict) -> dict:
    date_str = context.get("date")
    if not isinstance(date_str, str):
        raise ValueError(f"Invalid date '{date_str}'; expected YYYY-MM-DD.")
    try:
        target_dt = datetime.strptime(date_str, "%Y-%m-%d").date()
    except ValueError as exc:
        raise ValueError(f"Invalid date '{date_str}'; expected YYYY-MM-DD.") from exc

    menu_type = context.get("menu_type")
    if menu_type not in config.MENU_TYPES:
        raise ValueError(f"Unknown menu_type '{menu_type}'; expected one of {config.MENU_TYPES}.")

    flags = {}
    for key in ("is_holiday", "is_exam_week", "is_event"):
        val = context.get(key)
        if isinstance(val, bool) or not isinstance(val, (int, np.integer)) or int(val) not in (0, 1):
            raise ValueError(f"Invalid {key} '{val}'; expected 0 or 1.")
        flags[key] = int(val)

    try:
        temp_c = float(context["temp_c"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid or missing temp_c; expected float.") from exc
    if not math.isfinite(temp_c):
        raise ValueError("Invalid temp_c; must be finite.")

    try:
        rain_mm = float(context["rain_mm"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid or missing rain_mm; expected float >= 0.") from exc
    if not math.isfinite(rain_mm) or rain_mm < 0.0:
        raise ValueError("Invalid rain_mm; must be >= 0.")

    cache = _get_cache()
    history = cache["history"]
    booster = cache["booster"]
    residuals = cache["residuals"]
    meta = cache["meta"]

    second_date = datetime.strptime(str(history["date"].iloc[1]), "%Y-%m-%d").date()
    if target_dt < second_date:
        raise ValueError(f"Date '{date_str}' is before the second row of history ({second_date}).")

    last_history_str = str(history["date"].iloc[-1])
    last_history_dt = datetime.strptime(last_history_str, "%Y-%m-%d").date()
    warning = None

    target_row = {
        "date": date_str,
        TARGET: np.nan,
        "weekday": target_dt.weekday(),
        "is_holiday": flags["is_holiday"],
        "is_exam_week": flags["is_exam_week"],
        "is_event": flags["is_event"],
        "menu_type": menu_type,
        "temp_c": temp_c,
        "rain_mm": rain_mm,
    }

    if target_dt <= last_history_dt + timedelta(days=1):
        prior = history[history["date"] < date_str]
        if len(prior) >= 7:
            combined = pd.concat([prior.tail(7), pd.DataFrame([target_row])], ignore_index=True)
            feature_df = build_features(combined)
        else:
            last_val = float(prior[TARGET].iloc[-1])
            row_dict = {
                **target_row,
                "lag_1": last_val,
                "lag_7": last_val,
                "roll_mean_7": float(prior[TARGET].mean()),
                "month": target_dt.month,
                "menu_type": config.MENU_TYPES.index(menu_type),
            }
            feature_df = pd.DataFrame([row_dict])
    else:
        warning = f"Forecast is based on data up to {last_history_str}."
        lag_7_date = (target_dt - timedelta(days=7)).isoformat()
        exact_lag7 = history.loc[history["date"] == lag_7_date, TARGET]
        if not exact_lag7.empty:
            lag_7_val = float(exact_lag7.iloc[0])
        else:
            weekday_matches = history.loc[history["weekday"] == target_dt.weekday(), TARGET]
            lag_7_val = float(weekday_matches.iloc[-1]) if not weekday_matches.empty else float(history[TARGET].iloc[-1])

        row_dict = {
            **target_row,
            "lag_1": float(history[TARGET].iloc[-1]),
            "lag_7": lag_7_val,
            "roll_mean_7": float(history[TARGET].tail(7).mean()),
            "month": target_dt.month,
            "menu_type": config.MENU_TYPES.index(menu_type),
        }
        feature_df = pd.DataFrame([row_dict])

    X = feature_df[meta["feature_cols"]]
    forecast = max(float(booster.predict(X)[0]), 0.0)
    low = max(float(forecast + np.quantile(residuals, 0.1)), 0.0)
    high = max(float(forecast + np.quantile(residuals, 0.9)), 0.0)

    baseline_date = (target_dt - timedelta(days=7)).isoformat()
    baseline_match = history.loc[history["date"] == baseline_date, TARGET]
    if not baseline_match.empty:
        baseline_forecast = float(baseline_match.iloc[0])
    else:
        baseline_forecast = float(history[TARGET].tail(7).mean())

    prep_quantity = newsvendor_quantity(forecast, residuals)
    expected_waste = float(np.mean(np.maximum(prep_quantity - (forecast + residuals), 0.0)))
    expected_saving = float(
        expected_cost(round(baseline_forecast), forecast, residuals)
        - expected_cost(prep_quantity, forecast, residuals)
    )

    return {
        "forecast": float(forecast),
        "low": float(low),
        "high": float(high),
        "baseline_forecast": float(baseline_forecast),
        "prep_quantity": int(prep_quantity),
        "expected_waste": float(expected_waste),
        "expected_saving": float(expected_saving),
        "warning": warning,
    }
