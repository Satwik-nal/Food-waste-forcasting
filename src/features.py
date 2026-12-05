"""Feature engineering and strict chronological train/val/test splitting."""

import pandas as pd

from src.config import MENU_TYPES

TARGET = "meals_served"
FEATURE_COLS = [
    "lag_1",
    "lag_7",
    "roll_mean_7",
    "weekday",
    "month",
    "is_holiday",
    "is_exam_week",
    "is_event",
    "menu_type",
    "temp_c",
    "rain_mm",
]

_MENU_TO_CODE = {name: idx for idx, name in enumerate(MENU_TYPES)}


def encode_menu_type(value: str) -> int:
    """Encode menu_type using fixed MENU_TYPES list index."""
    if value not in _MENU_TO_CODE:
        raise ValueError(f"Unknown menu_type '{value}'; expected one of {MENU_TYPES}.")
    return _MENU_TO_CODE[value]


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Add leakage-free lag, rolling, calendar, and encoded context features."""
    out = df.copy()
    dates = pd.to_datetime(out["date"], format="%Y-%m-%d", errors="raise")
    out["_sort_date"] = dates
    out = out.sort_values("_sort_date").reset_index(drop=True)

    # Strictly past target values only (shifted by >= 1 day).
    served = out[TARGET].astype(float)
    out["lag_1"] = served.shift(1)
    out["lag_7"] = served.shift(7)
    out["roll_mean_7"] = served.shift(1).rolling(window=7, min_periods=7).mean()

    out["weekday"] = out["_sort_date"].dt.weekday.astype(int)
    out["month"] = out["_sort_date"].dt.month.astype(int)

    out["menu_type"] = out["menu_type"].map(encode_menu_type).astype(int)
    for col in ("is_holiday", "is_exam_week", "is_event"):
        out[col] = out[col].astype(int)
    for col in ("temp_c", "rain_mm"):
        out[col] = out[col].astype(float)

    return out.drop(columns=["_sort_date"])


def time_split(
    df: pd.DataFrame, val_days: int = 60, test_days: int = 90
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split DataFrame strictly chronologically into (train, val, test)."""
    if val_days <= 0 or test_days <= 0:
        raise ValueError("val_days and test_days must be positive integers.")
    ordered = df.sort_values("date").reset_index(drop=True)
    n = len(ordered)
    if n <= val_days + test_days:
        raise ValueError(
            f"Not enough rows ({n}) for val_days={val_days} and test_days={test_days}."
        )
    test_start = n - test_days
    val_start = test_start - val_days
    train = ordered.iloc[:val_start].copy().reset_index(drop=True)
    val = ordered.iloc[val_start:test_start].copy().reset_index(drop=True)
    test = ordered.iloc[test_start:].copy().reset_index(drop=True)
    return train, val, test
