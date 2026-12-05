"""Build data/canteen_daily.csv from REAL Genpact weekly totals + SIMULATED daily context.

Real:      weekly total demand (data/raw/genpact_weekly.csv, centre 11, 145 weeks).
Simulated: calendar flags, menu, weather, the split of each week into days,
           and meals_prepared (the canteen's current rule).

Run from the repo root:  python -m src.data_gen
"""
import numpy as np
import pandas as pd

from src.config import MENU_TYPES, RAW_WEEKLY_PATH

SEED = 42
START_DATE = "2024-01-01"  # a Monday; Genpact week 1 starts here

# ---- Task 2: calendar and context -------------------------------------------

# Single-day holidays (national, Karnataka, and approximate festival dates).
HOLIDAYS = [
    # 2024
    "2024-01-15", "2024-01-26", "2024-03-08", "2024-03-29", "2024-04-09", "2024-05-01",
    "2024-08-15", "2024-09-07", "2024-10-02", "2024-10-11", "2024-10-31", "2024-11-01",
    "2024-12-25",
    # 2025
    "2025-01-14", "2025-01-26", "2025-02-26", "2025-03-30", "2025-04-18", "2025-05-01",
    "2025-08-15", "2025-08-27", "2025-10-01", "2025-10-02", "2025-10-20", "2025-11-01",
    "2025-12-25",
    # 2026
    "2026-01-14", "2026-01-26", "2026-02-15", "2026-03-19", "2026-04-03", "2026-05-01",
    "2026-08-15", "2026-09-14", "2026-10-02",
]

# Exam periods: two weeks each, twice a year (start dates are Mondays).
EXAM_STARTS = ["2024-02-05", "2024-07-08", "2025-02-03", "2025-07-07", "2026-02-02", "2026-07-06"]
EXAM_DAYS = 14

EVENTS_PER_MONTH = 1.5                       # fests, sports days, guest lectures (weekdays only)
MENU_PROBS = [0.25, 0.35, 0.30, 0.10]        # same order as MENU_TYPES
MONSOON_MONTHS = {6, 7, 8, 9, 10}


def load_weekly() -> pd.DataFrame:
    weekly = pd.read_csv(RAW_WEEKLY_PATH)
    assert list(weekly.columns) == ["week", "num_orders"], weekly.columns
    weekly = weekly.sort_values("week").reset_index(drop=True)
    assert (weekly["week"].diff().dropna() == 1).all(), "weeks must be consecutive"
    return weekly


def make_calendar(weekly: pd.DataFrame) -> pd.DataFrame:
    """One row per day; Genpact week w covers 7 days starting Monday."""
    n_days = len(weekly) * 7
    dates = pd.date_range(START_DATE, periods=n_days, freq="D")
    cal = pd.DataFrame({"date": dates})
    cal["week"] = weekly["week"].iloc[0] + np.arange(n_days) // 7
    cal["weekday"] = cal["date"].dt.weekday          # 0 = Monday
    cal["month"] = cal["date"].dt.month
    assert (cal.groupby("week")["weekday"].first() == 0).all()
    return cal


def add_context(cal: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    df = cal.copy()
    n = len(df)

    df["is_holiday"] = df["date"].isin(pd.to_datetime(HOLIDAYS)).astype(int)

    exam = np.zeros(n, dtype=int)
    for start in pd.to_datetime(EXAM_STARTS):
        exam |= ((df["date"] >= start) & (df["date"] < start + pd.Timedelta(days=EXAM_DAYS))).to_numpy()
    df["is_exam_week"] = exam

    # Events: random weekdays that are not holidays or exam days.
    eligible = (df["weekday"] < 5) & (df["is_holiday"] == 0) & (df["is_exam_week"] == 0)
    p_event = EVENTS_PER_MONTH / 21.7                 # ~21.7 weekdays per month
    df["is_event"] = (eligible & (rng.random(n) < p_event)).astype(int)

    # Menu: random daily rotation; event days get the Special menu.
    df["menu_type"] = rng.choice(MENU_TYPES, size=n, p=MENU_PROBS)
    df.loc[df["is_event"] == 1, "menu_type"] = "Special"

    # Weather (Bangalore-like): warmest around mid-April, monsoon rain Jun-Oct.
    doy = df["date"].dt.dayofyear.to_numpy()
    temp = 24.5 + 4.0 * np.cos(2 * np.pi * (doy - 105) / 365) + rng.normal(0, 1.5, n)
    df["temp_c"] = temp.round(1)
    monsoon = df["month"].isin(MONSOON_MONTHS).to_numpy()
    rains = rng.random(n) < np.where(monsoon, 0.55, 0.10)
    df["rain_mm"] = np.where(rains, rng.gamma(1.5, 8.0, n), 0.0).round(1)
    return df


def main() -> None:
    rng = np.random.default_rng(SEED)
    weekly = load_weekly()
    df = add_context(make_calendar(weekly), rng)

    print(f"{len(df)} days: {df['date'].min().date()} -> {df['date'].max().date()}")
    print(df[["is_holiday", "is_exam_week", "is_event"]].sum().rename("days flagged"))
    print(df["menu_type"].value_counts())
    print(df.groupby("month")[["temp_c", "rain_mm"]].mean().round(1).T)
    print(df.head(10).to_string(index=False))
    # Tasks 3-4 (daily split, meals_prepared, writing the CSV) come next.


if __name__ == "__main__":
    main()