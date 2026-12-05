import json
import numpy as np

from src.baselines import mae, mape, moving_avg_7, naive_last_week
from src.config import RESULTS_DIR
from src.features import TARGET, build_features, time_split
from src.recommend import _get_cache, newsvendor_quantity


def main() -> None:
    cache = _get_cache()
    raw = cache["history"]
    booster = cache["booster"]
    residuals = cache["residuals"]
    meta = cache["meta"]

    feat = build_features(raw)
    _, _, test = time_split(feat)

    y_test = test[TARGET]
    naive_pred = naive_last_week(feat).loc[test.index]
    ma7_pred = moving_avg_7(feat).loc[test.index]
    lgbm_pred = np.maximum(booster.predict(test[meta["feature_cols"]]), 0.0)

    q10 = float(np.quantile(residuals, 0.1))
    q90 = float(np.quantile(residuals, 0.9))
    low = np.maximum(lgbm_pred + q10, 0.0)
    high = np.maximum(lgbm_pred + q90, 0.0)

    y_arr = y_test.to_numpy(dtype=float)
    coverage = float(np.mean((y_arr >= (lgbm_pred + q10)) & (y_arr <= (lgbm_pred + q90))))

    metrics = {
        "test_period": {
            "start": str(test["date"].iloc[0]),
            "end": str(test["date"].iloc[-1]),
            "days": int(len(test)),
        },
        "models": {
            "naive_last_week": {
                "mae": round(mae(y_test, naive_pred), 1),
                "mape": round(mape(y_test, naive_pred), 1),
            },
            "moving_avg_7": {
                "mae": round(mae(y_test, ma7_pred), 1),
                "mape": round(mape(y_test, ma7_pred), 1),
            },
            "lightgbm": {
                "mae": round(mae(y_test, lgbm_pred), 1),
                "mape": round(mape(y_test, lgbm_pred), 1),
            },
        },
        "interval_coverage_80": round(coverage, 1),
    }

    predictions = []
    for idx, (_, row) in enumerate(test.iterrows()):
        f_val = float(lgbm_pred[idx])
        predictions.append(
            {
                "date": str(row["date"]),
                "actual": int(row[TARGET]),
                "lightgbm": round(f_val, 1),
                "low": round(float(low[idx]), 1),
                "high": round(float(high[idx]), 1),
                "naive_last_week": round(float(naive_pred.iloc[idx]), 1),
                "moving_avg_7": round(float(ma7_pred.iloc[idx]), 1),
                "prepared_current": int(row["meals_prepared"]),
                "prep_recommended": int(newsvendor_quantity(f_val, residuals)),
            }
        )

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    with open(RESULTS_DIR / "metrics.json", "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)
    with open(RESULTS_DIR / "test_predictions.json", "w", encoding="utf-8") as f:
        json.dump(predictions, f, indent=2)

    print(
        f"Evaluated {len(test)} test days ({metrics['test_period']['start']} to {metrics['test_period']['end']}):"
    )
    for name, vals in metrics["models"].items():
        print(f"  {name:<16} MAE={vals['mae']:.1f}  MAPE={vals['mape']:.1f}%")
    print(f"  interval_coverage_80={metrics['interval_coverage_80']:.1f} (raw={coverage:.3f})")


if __name__ == "__main__":
    main()
