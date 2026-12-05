from datetime import datetime, timezone
import json
import lightgbm
import pandas as pd

from src.baselines import mae, mape, moving_avg_7, naive_last_week
from src.config import DATA_PATH, MENU_TYPES, META_PATH, MODEL_PATH, RESIDUALS_PATH
from src.features import FEATURE_COLS, TARGET, build_features, time_split


def main() -> None:
    raw = pd.read_csv(DATA_PATH)
    feat = build_features(raw)
    train, val, test = time_split(feat)

    model = lightgbm.LGBMRegressor(
        n_estimators=300,
        learning_rate=0.05,
        num_leaves=15,
        min_child_samples=10,
        random_state=42,
        verbose=-1,
    )
    model.fit(train[FEATURE_COLS], train[TARGET])

    val_pred = model.predict(val[FEATURE_COLS])
    residuals = [float(x) for x in (val[TARGET].to_numpy() - val_pred)]

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    model.booster_.save_model(str(MODEL_PATH))

    with open(RESIDUALS_PATH, "w", encoding="utf-8") as f:
        json.dump({"residuals": residuals}, f, indent=2)

    meta = {
        "feature_cols": FEATURE_COLS,
        "menu_types": MENU_TYPES,
        "train_end": str(train["date"].max()),
        "val_end": str(val["date"].max()),
        "lightgbm_version": lightgbm.__version__,
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }
    with open(META_PATH, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    y_test = test[TARGET]
    results = [
        ("naive_last_week", naive_last_week(feat).loc[test.index]),
        ("moving_avg_7", moving_avg_7(feat).loc[test.index]),
        ("lightgbm", model.predict(test[FEATURE_COLS])),
    ]

    print(f"Test evaluation ({test['date'].min()} to {test['date'].max()}, n={len(test)}):")
    print(f"{'Model':<18} {'MAE':>8} {'MAPE (%)':>10}")
    print("-" * 38)
    scores = {}
    for name, pred in results:
        m_mae = mae(y_test, pred)
        m_mape = mape(y_test, pred)
        scores[name] = (m_mae, m_mape)
        print(f"{name:<18} {m_mae:>8.2f} {m_mape:>10.2f}")

    best_base_mae = min(scores["naive_last_week"][0], scores["moving_avg_7"][0])
    best_base_mape = min(scores["naive_last_week"][1], scores["moving_avg_7"][1])
    if scores["lightgbm"][0] >= best_base_mae or scores["lightgbm"][1] >= best_base_mape:
        print(
            "\nNote: LightGBM did not beat both baselines on MAE and MAPE. "
            "Likely causes: high synthetic demand noise (~5%), sparse event/holiday counts in train, "
            "or tree splits underfitting smooth weather/lag relationships."
        )


if __name__ == "__main__":
    main()
