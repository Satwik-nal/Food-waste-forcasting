import pandas as pd


def naive_last_week(df: pd.DataFrame) -> pd.Series:
    ordered = df.sort_values("date")
    pred = ordered["meals_served"].shift(7)
    return pred.reindex(df.index)


def moving_avg_7(df: pd.DataFrame) -> pd.Series:
    ordered = df.sort_values("date")
    pred = ordered["meals_served"].shift(1).rolling(7).mean()
    return pred.reindex(df.index)


def mae(y, pred) -> float:
    y_s = y.astype(float) if isinstance(y, pd.Series) else pd.Series(y, dtype=float)
    p_s = pred.astype(float) if isinstance(pred, pd.Series) else pd.Series(pred, index=y_s.index, dtype=float)
    mask = y_s.notna() & p_s.notna()
    return float((y_s[mask] - p_s[mask]).abs().mean())


def mape(y, pred) -> float:
    y_s = y.astype(float) if isinstance(y, pd.Series) else pd.Series(y, dtype=float)
    p_s = pred.astype(float) if isinstance(pred, pd.Series) else pd.Series(pred, index=y_s.index, dtype=float)
    mask = y_s.notna() & p_s.notna() & (y_s != 0)
    return float((((y_s[mask] - p_s[mask]).abs()) / y_s[mask].abs()).mean() * 100.0)
