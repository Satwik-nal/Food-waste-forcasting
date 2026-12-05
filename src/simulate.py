"""Simulate waste and shortage cost impact on the held-out test split."""

import json

import numpy as np
import pandas as pd

from src.baselines import naive_last_week
from src.config import (
    DATA_PATH,
    RESULTS_DIR,
    SHORTAGE_COST_PER_MEAL,
    WASTE_COST_PER_MEAL,
)
from src.features import FEATURE_COLS, TARGET, build_features, time_split
from src.recommend import _load_artifacts, compute_recommendation_metrics


def _summarize_rule(actual: np.ndarray, prepared: np.ndarray) -> dict:
    wasted = int(np.sum(np.maximum(prepared - actual, 0)))
    short = int(np.sum(np.maximum(actual - prepared, 0)))
    total_cost = float(wasted * WASTE_COST_PER_MEAL + short * SHORTAGE_COST_PER_MEAL)
    return {
        "wasted_meals": wasted,
        "short_meals": short,
        "total_cost": round(total_cost, 1),
    }


def simulate() -> dict:
    """Compare current canteen rule vs Newsvendor recommendation on test split."""
    booster, residuals, meta, _ = _load_artifacts()
    feature_cols = meta.get("feature_cols", FEATURE_COLS)

    df = pd.read_csv(DATA_PATH)
    featured = build_features(df)
    _, _, test_df = time_split(featured, val_days=60, test_days=90)

    actual = test_df[TARGET].to_numpy(dtype=int)
    prepared_current = test_df["meals_prepared"].to_numpy(dtype=int)
    y_lgbm = booster.predict(test_df[feature_cols])
    y_naive = naive_last_week(test_df)

    prepared_rec = np.array(
        [
            compute_recommendation_metrics(float(pred), float(base), residuals)["prep_quantity"]
            for pred, base in zip(y_lgbm, y_naive)
        ],
        dtype=int,
    )

    current_stats = _summarize_rule(actual, prepared_current)
    rec_stats = _summarize_rule(actual, prepared_rec)

    current_waste = current_stats["wasted_meals"]
    waste_reduction_pct = (
        round(((current_waste - rec_stats["wasted_meals"]) / current_waste) * 100.0, 1)
        if current_waste > 0
        else 0.0
    )
    cost_saving_total = round(current_stats["total_cost"] - rec_stats["total_cost"], 1)
    cost_saving_per_day = round(cost_saving_total / len(test_df), 1)

    impact = {
        "assumptions": {
            "waste_cost_per_meal": int(WASTE_COST_PER_MEAL),
            "shortage_cost_per_meal": int(SHORTAGE_COST_PER_MEAL),
        },
        "current_rule": current_stats,
        "recommended": rec_stats,
        "waste_reduction_pct": float(waste_reduction_pct),
        "cost_saving_total": float(cost_saving_total),
        "cost_saving_per_day": float(cost_saving_per_day),
    }

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    with (RESULTS_DIR / "impact.json").open("w", encoding="utf-8") as fh:
        json.dump(impact, fh, indent=2)

    print(f"Written {RESULTS_DIR / 'impact.json'}")
    print(json.dumps(impact, indent=2))
    return impact


def main() -> None:
    simulate()


if __name__ == "__main__":
    main()
