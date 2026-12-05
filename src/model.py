"""Train LightGBM demand forecaster on chronological split and save artifacts."""

from datetime import datetime, timezone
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
)
from src.features import FEATURE_COLS, TARGET, build_features, time_split

SEED = 42


def train_and_save() -> dict:
    """Train LightGBM on train split, compute val residuals, and write artifacts."""
    df = pd.read_csv(DATA_PATH)
    featured = build_features(df)
    train_df, val_df, test_df = time_split(featured, val_days=60, test_days=90)

    train_clean = train_df.dropna(subset=FEATURE_COLS + [TARGET]).reset_index(drop=True)
    val_clean = val_df.dropna(subset=FEATURE_COLS + [TARGET]).reset_index(drop=True)

    X_train = train_clean[FEATURE_COLS]
    y_train = train_clean[TARGET].to_numpy(dtype=float)
    X_val = val_clean[FEATURE_COLS]
    y_val = val_clean[TARGET].to_numpy(dtype=float)

    model = lgb.LGBMRegressor(
        objective="regression",
        n_estimators=500,
        learning_rate=0.05,
        num_leaves=31,
        min_child_samples=15,
        subsample=0.9,
        subsample_freq=1,
        colsample_bytree=0.9,
        random_state=SEED,
        verbose=-1,
    )
    model.fit(
        X_train,
        y_train,
        eval_set=[(X_val, y_val)],
        eval_metric="l1",
        callbacks=[lgb.early_stopping(stopping_rounds=30, verbose=False)],
    )

    val_preds = model.predict(X_val)
    residuals = [float(r) for r in (y_val - val_preds)]

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    model.booster_.save_model(str(MODEL_PATH))

    with RESIDUALS_PATH.open("w", encoding="utf-8") as fh:
        json.dump({"residuals": residuals}, fh, indent=2)

    meta = {
        "feature_cols": list(FEATURE_COLS),
        "menu_types": list(MENU_TYPES),
        "train_end": str(train_clean["date"].max()),
        "val_end": str(val_clean["date"].max()),
        "test_start": str(test_df["date"].min()),
        "test_end": str(test_df["date"].max()),
        "lightgbm_version": str(lgb.__version__),
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }
    with META_PATH.open("w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)

    val_mae = float(np.mean(np.abs(np.asarray(residuals))))
    print(f"Saved model to {MODEL_PATH} (best_iteration={model.best_iteration_})")
    print(f"Saved {len(residuals)} validation residuals to {RESIDUALS_PATH} (val MAE={val_mae:.2f})")
    print(f"Saved metadata to {META_PATH}")
    return meta


def main() -> None:
    train_and_save()


if __name__ == "__main__":
    main()
