import json
import numpy as np

from src.config import RESULTS_DIR, SHORTAGE_COST_PER_MEAL, WASTE_COST_PER_MEAL
from src.features import TARGET, build_features, time_split
from src.recommend import _get_cache, newsvendor_quantity


def _summarize_plan(prepared: np.ndarray, served: np.ndarray) -> dict:
    wasted = int(np.sum(np.maximum(prepared - served, 0)))
    short = int(np.sum(np.maximum(served - prepared, 0)))
    total_cost = round(float(WASTE_COST_PER_MEAL * wasted + SHORTAGE_COST_PER_MEAL * short), 1)
    return {
        "wasted_meals": wasted,
        "short_meals": short,
        "total_cost": total_cost,
    }


def main() -> None:
    cache = _get_cache()
    raw = cache["history"]
    booster = cache["booster"]
    residuals = cache["residuals"]
    meta = cache["meta"]

    feat = build_features(raw)
    _, _, test = time_split(feat)

    served = test[TARGET].to_numpy(dtype=int)
    prepared_current = test["meals_prepared"].to_numpy(dtype=int)
    forecasts = np.maximum(booster.predict(test[meta["feature_cols"]]), 0.0)
    prep_recommended = np.array(
        [newsvendor_quantity(float(f), residuals) for f in forecasts],
        dtype=int,
    )

    current_rule = _summarize_plan(prepared_current, served)
    recommended = _summarize_plan(prep_recommended, served)

    if current_rule["wasted_meals"] > 0:
        waste_reduction_pct = round(
            float((current_rule["wasted_meals"] - recommended["wasted_meals"]) / current_rule["wasted_meals"] * 100.0),
            1,
        )
    else:
        waste_reduction_pct = 0.0

    cost_saving_total = round(float(current_rule["total_cost"] - recommended["total_cost"]), 1)
    cost_saving_per_day = round(float(cost_saving_total / len(test)), 1)

    impact = {
        "assumptions": {
            "waste_cost_per_meal": int(WASTE_COST_PER_MEAL),
            "shortage_cost_per_meal": int(SHORTAGE_COST_PER_MEAL),
        },
        "current_rule": current_rule,
        "recommended": recommended,
        "waste_reduction_pct": waste_reduction_pct,
        "cost_saving_total": cost_saving_total,
        "cost_saving_per_day": cost_saving_per_day,
    }

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    with open(RESULTS_DIR / "impact.json", "w", encoding="utf-8") as f:
        json.dump(impact, f, indent=2)

    print(
        f"Cost assumptions: waste={WASTE_COST_PER_MEAL} Rs/meal, "
        f"shortage={SHORTAGE_COST_PER_MEAL} Rs/meal"
    )
    print(f"Current rule ({len(test)} days): {current_rule}")
    print(f"Recommended  ({len(test)} days): {recommended}")
    print(
        f"Waste reduction: {waste_reduction_pct:.1f}% | "
        f"Cost saving total: Rs {cost_saving_total:.1f} | "
        f"Per day: Rs {cost_saving_per_day:.1f}"
    )
    if waste_reduction_pct < 0 or cost_saving_total < 0:
        print("WARNING: Recommended plan resulted in negative waste reduction or negative cost saving.")


if __name__ == "__main__":
    main()
