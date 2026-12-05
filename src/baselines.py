"""Simple demand forecasting baselines and evaluation metrics."""

import numpy as np
import pandas as pd


def naive_last_week(df: pd.DataFrame) -> np.ndarray:
    """Predict today's demand as the demand 7 days ago."""
    if "lag_7" in df.columns:
        return df["lag_7"].to_numpy(dtype=float)
    return df["meals_served"].astype(float).shift(7).to_numpy(dtype=float)


def moving_avg_7(df: pd.DataFrame) -> np.ndarray:
    """Predict today's demand as the mean of the preceding 7 days."""
    if "roll_mean_7" in df.columns:
        return df["roll_mean_7"].to_numpy(dtype=float)
    return (
        df["meals_served"]
        .astype(float)
        .shift(1)
        .rolling(window=7, min_periods=7)
        .mean()
        .to_numpy(dtype=float)
    )


def mae(y_true, y_pred) -> float:
    """Mean Absolute Error in meals."""
    yt = np.asarray(y_true, dtype=float)
    yp = np.asarray(y_pred, dtype=float)
    return float(np.mean(np.abs(yt - yp)))


def mape(y_true, y_pred) -> float:
    """Mean Absolute Percentage Error as a percentage (e.g. 7.4 means 7.4%)."""
    yt = np.asarray(y_true, dtype=float)
    yp = np.asarray(y_pred, dtype=float)
    mask = yt != 0
    if not np.any(mask):
        return 0.0
    return float(np.mean(np.abs((yt[mask] - yp[mask]) / yt[mask])) * 100.0)
