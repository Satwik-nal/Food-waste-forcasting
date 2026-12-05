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


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    out = df.sort_values("date").copy()
    dates = pd.to_datetime(out["date"])
    out["lag_1"] = out[TARGET].shift(1)
    out["lag_7"] = out[TARGET].shift(7)
    out["roll_mean_7"] = out[TARGET].shift(1).rolling(7).mean()
    if "weekday" not in out.columns:
        out["weekday"] = dates.dt.weekday
    out["month"] = dates.dt.month
    out["menu_type"] = out["menu_type"].map(MENU_TYPES.index)
    out = out.dropna(subset=["lag_1", "lag_7", "roll_mean_7"]).reset_index(drop=True)
    return out


def time_split(
    df: pd.DataFrame, val_days: int = 60, test_days: int = 90
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    ordered = df.sort_values("date").reset_index(drop=True)
    n = len(ordered)
    if n <= val_days + test_days:
        raise ValueError(f"Not enough rows ({n}) for val_days={val_days} and test_days={test_days}")
    train = ordered.iloc[: n - val_days - test_days].copy()
    val = ordered.iloc[n - val_days - test_days : n - test_days].copy()
    test = ordered.iloc[n - test_days :].copy()
    assert train["date"].max() < val["date"].min() and val["date"].max() < test["date"].min()
    return train, val, test
