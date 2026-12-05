"""Evaluate LightGBM and baselines on the held-out test split."""

import json

import numpy as np
import pandas as pd

from src.baselines import mae, mape, moving_avg_7, naive_last_week
from src.config import DATA_PATH, RESULTS_DIR
from src.features import FEATURE_COLS, TARGET, build_features, time_split
from src.recommend import _load_artifacts, compute_recommendation_metrics


def evaluate() -> tuple[dict, list[dict]]:
    """Compute test metrics and per-day test predictions, writing results JSONs."""
    booster, residuals, meta, _ = _load_artifacts()
    feature_cols = meta.get("feature_cols", FEATURE_COLS)

    df = pd.read_csv(DATA_PATH)
    featured = build_features(df)
    _, _, test_df = time_split(featured, val_days=60, test_days=90)

    y_true = test_df[TARGET].to_numpy(dtype=float)
    y_lgbm = booster.predict(test_df[feature_cols])
    y_naive = naive_last_week(test_df)
    y_ma7 = moving_avg_7(test_df)

    predictions = []
    covered = 0
    for idx, row in test_df.iterrows():
        actual = int(row[TARGET])
        pred = float(y_lgbm[idx])
        naive_pred = float(y_naive[idx])
        ma7_pred = float(y_ma7[idx])
        rec = compute_recommendation_metrics(pred, naive_pred, residuals)
        if rec["low"] <= actual <= rec["high"]:
            covered += 1

        predictions.append(
            {
                "date": str(row["date"]),
                "actual": actual,
                "lightgbm": round(pred, 1),
                "low": rec["low"],
                "high": rec["high"],
                "naive_last_week": round(naive_pred, 1),
                "moving_avg_7": round(ma7_pred, 1),
                "prepared_current": int(row["meals_prepared"]),
                "prep_recommended": int(rec["prep_quantity"]),
            }
        )

    metrics = {
        "test_period": {
            "start": str(test_df["date"].min()),
            "end": str(test_df["date"].max()),
            "days": int(len(test_df)),
        },
        "models": {
            "naive_last_week": {
                "mae": round(mae(y_true, y_naive), 2),
                "mape": round(mape(y_true, y_naive), 2),
            },
            "moving_avg_7": {
                "mae": round(mae(y_true, y_ma7), 2),
                "mape": round(mape(y_true, y_ma7), 2),
            },
            "lightgbm": {
                "mae": round(mae(y_true, y_lgbm), 2),
                "mape": round(mape(y_true, y_lgbm), 2),
            },
        },
        "interval_coverage_80": round((covered / len(test_df)) * 100.0, 1),
    }

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    with (RESULTS_DIR / "metrics.json").open("w", encoding="utf-8") as fh:
        json.dump(metrics, fh, indent=2)
    with (RESULTS_DIR / "test_predictions.json").open("w", encoding="utf-8") as fh:
        json.dump(predictions, fh, indent=2)

    print(f"Written {RESULTS_DIR / 'metrics.json'} and {RESULTS_DIR / 'test_predictions.json'}")
    print(json.dumps(metrics, indent=2))
    return metrics, predictions


def main() -> None:
    evaluate()


if __name__ == "__main__":
    main()
