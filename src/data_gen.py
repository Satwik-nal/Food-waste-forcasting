"""Build data/canteen_daily.csv from REAL Genpact weekly totals + SIMULATED daily context.

Real:      weekly total demand (data/raw/genpact_weekly.csv, centre 11, 145 weeks).
Simulated: calendar flags, menu, weather, the split of each week into days,
           and meals_prepared (the canteen's current rule).

Run from the repo root:  python -m src.data_gen
"""
import numpy as np
import pandas as pd

from src.config import DATA_PATH, MENU_TYPES, RAW_WEEKLY_PATH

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


# ---- Tasks 3-4: daily split, meals_prepared, and CSV output ------------------

# Base weekday demand profile (Mon..Sun): weekdays higher, weekends lower.
WEEKDAY_WEIGHTS = np.array([1.06, 1.08, 1.10, 1.07, 1.04, 0.72, 0.58])
MENU_MULTIPLIERS = {
    "Biryani": 1.16,
    "Dal-Rice": 0.96,
    "Chapati-Curry": 0.90,
    "Special": 1.22,
}
OUTPUT_COLS = [
    "date",
    "meals_served",
    "meals_prepared",
    "weekday",
    "is_holiday",
    "is_exam_week",
    "is_event",
    "menu_type",
    "temp_c",
    "rain_mm",
]


def _allocate_integers(total: int, probs: np.ndarray) -> np.ndarray:
    """Split integer total across buckets using largest-remainder rounding."""
    exact = total * probs
    floors = np.floor(exact).astype(int)
    remainder = int(total - floors.sum())
    if remainder > 0:
        order = np.argsort(-(exact - floors))
        floors[order[:remainder]] += 1
    return floors


def split_weekly_demand(
    df: pd.DataFrame, weekly: pd.DataFrame, rng: np.random.Generator
) -> pd.DataFrame:
    """Allocate each week's real Genpact total orders across its 7 days."""
    out = df.merge(weekly[["week", "num_orders"]], on="week", how="left")
    assert out["num_orders"].notna().all(), "missing weekly totals"

    weights = WEEKDAY_WEIGHTS[out["weekday"].to_numpy()].copy()
    weights *= out["menu_type"].map(MENU_MULTIPLIERS).to_numpy()
    weights *= np.where(out["is_holiday"] == 1, 0.45, 1.0)
    weights *= np.where(out["is_exam_week"] == 1, 0.84, 1.0)
    weights *= np.where(out["is_event"] == 1, 1.24, 1.0)

    # Weather effects: heavy rain or high heat slightly dampens footfall.
    rain_factor = np.clip(1.0 - 0.005 * out["rain_mm"].to_numpy(), 0.78, 1.0)
    heat_factor = np.clip(1.0 - 0.012 * np.maximum(out["temp_c"].to_numpy() - 28.0, 0.0), 0.88, 1.0)
    weights *= rain_factor * heat_factor

    # Daily idiosyncratic variation.
    weights *= np.clip(rng.normal(1.0, 0.035, size=len(out)), 0.75, 1.25)

    meals_served = np.zeros(len(out), dtype=int)
    for _, idx in out.groupby("week").groups.items():
        pos = np.asarray(list(idx), dtype=int)
        week_total = int(out["num_orders"].iloc[pos[0]])
        w = weights[pos]
        probs = w / w.sum()
        meals_served[pos] = _allocate_integers(week_total, probs)

    out["meals_served"] = meals_served
    return out


def add_meals_prepared(df: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """Simulate the canteen's current practice: last week's same-day served + buffer."""
    out = df.copy()
    lag7 = out["meals_served"].shift(7)
    # For the first 7 days, fall back to a rough expanding weekday-adjusted average.
    fallback = out["meals_served"].expanding().mean().shift(1).fillna(out["meals_served"].iloc[0])
    base_rule = lag7.fillna(fallback)
    noise = rng.normal(0.0, 40.0, size=len(out))
    prepared = np.round(base_rule * 1.08 + noise).astype(int)
    out["meals_prepared"] = np.maximum(prepared, 0)
    return out


def main() -> None:
    rng = np.random.default_rng(SEED)
    weekly = load_weekly()
    df = add_context(make_calendar(weekly), rng)
    df = split_weekly_demand(df, weekly, rng)
    df = add_meals_prepared(df, rng)

    out = df[OUTPUT_COLS].copy()
    out["date"] = out["date"].dt.strftime("%Y-%m-%d")

    DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(DATA_PATH, index=False)

    print(f"Written {len(out)} rows ({out['date'].min()} -> {out['date'].max()}) to {DATA_PATH}")
    print(f"meals_served mean={out['meals_served'].mean():.1f}, min={out['meals_served'].min()}, max={out['meals_served'].max()}")
    print(f"meals_prepared mean={out['meals_prepared'].mean():.1f}")
    print(out.head(10).to_string(index=False))


if __name__ == "__main__":
    main()