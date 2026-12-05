"""Synthetic daily canteen demand generator.

Assumptions (all synthetic, fixed seed 42):
- Date span: 730 consecutive days ending 2026-12-04 (2024-12-05 to 2026-12-04).
- Base weekday demand: 420 meals/day.
- Weekday multipliers: Mon-Fri 1.00, Sat 0.65, Sun 0.45.
- Holidays (hard-coded list of 17 Indian/campus holidays): 0.50x multiplier.
- Exam weeks (two fixed 14-day windows/year: May 5-18 and Nov 17-30): 0.88x multiplier.
- Events (~5% of non-holiday, non-exam days): +60 to +120 meals (uniform).
- Menu pattern: weekly rotation (Mon Dal-Rice, Tue Chapati-Curry, Wed Biryani,
  Thu Dal-Rice, Fri Special, Sat Chapati-Curry, Sun Dal-Rice) with 15% weekday
  variation across MENU_TYPES and 20% weekend swap between Dal-Rice and Chapati-Curry.
- Menu multipliers: Biryani 1.10 (+10%), Special 1.15 (+15%), Chapati-Curry 0.92 (-8%), Dal-Rice 1.00.
- Weather (Bengaluru-like): monthly mean temps 21.5-31.0 C + Normal(0, 1.4) noise, clipped [18, 36] C.
  Rain mostly Jun-Sep (55% rainy days, Gamma(1.8, 10.0) mm); other months 8% rainy days, Gamma(1.2, 4.0) mm.
- Weather effects on demand:
  - Rain > 10 mm: linear reduction 0.4% per mm above 10, floored at 0.75x.
  - Temp > 30 C: linear reduction 1.0% per C above 30, floored at 0.90x.
- Demand noise: multiplicative Normal(1.0, 0.05), clipped to >= 50 and cast to int.
- Current canteen rule (meals_prepared): meals_served from 7 days prior (or first week's
  mean for days 0-6) * 1.10 + Normal(0, 8.0), clipped to >= 0 and cast to int.
"""

from datetime import date, timedelta
import numpy as np
import pandas as pd

from src.config import DATA_PATH, MENU_TYPES

SEED = 42
NUM_DAYS = 730
END_DATE = date(2026, 12, 4)

BASE_DEMAND = 420.0
WEEKDAY_MULT = {0: 1.00, 1: 1.00, 2: 1.00, 3: 1.00, 4: 1.00, 5: 0.65, 6: 0.45}
HOLIDAY_MULT = 0.50
EXAM_MULT = 0.88
EVENT_BOOST_RANGE = (60.0, 120.0)
EVENT_PROB = 0.05
DEMAND_NOISE_STD = 0.05
MIN_DEMAND = 50

MENU_MULT = {
    "Biryani": 1.10,
    "Dal-Rice": 1.00,
    "Chapati-Curry": 0.92,
    "Special": 1.15,
}
WEEKLY_MENU = {
    0: "Dal-Rice",
    1: "Chapati-Curry",
    2: "Biryani",
    3: "Dal-Rice",
    4: "Special",
    5: "Chapati-Curry",
    6: "Dal-Rice",
}
WEEKEND_MENUS = ["Dal-Rice", "Chapati-Curry"]

# ASSUMPTION: hard-coded campus/public holidays within 2024-12-05 .. 2026-12-04
HOLIDAY_DATES = {
    "2024-12-25",
    "2025-01-01",
    "2025-01-26",
    "2025-03-14",
    "2025-03-31",
    "2025-05-01",
    "2025-08-15",
    "2025-10-02",
    "2025-10-20",
    "2025-12-25",
    "2026-01-01",
    "2026-01-26",
    "2026-03-04",
    "2026-05-01",
    "2026-08-15",
    "2026-10-02",
    "2026-11-08",
}

# ASSUMPTION: Bengaluru-like monthly mean daytime temperatures (C)
MONTHLY_TEMP_C = {
    1: 22.0,
    2: 24.5,
    3: 28.0,
    4: 31.0,
    5: 30.5,
    6: 26.5,
    7: 25.0,
    8: 25.0,
    9: 25.5,
    10: 25.0,
    11: 23.0,
    12: 21.5,
}

PREP_BUFFER = 1.10
PREP_NOISE_STD = 8.0


def _is_exam_window(d: date) -> int:
    if (d.month == 5 and 5 <= d.day <= 18) or (d.month == 11 and 17 <= d.day <= 30):
        return 1
    return 0


def generate_data() -> pd.DataFrame:
    rng = np.random.default_rng(SEED)
    start_date = END_DATE - timedelta(days=NUM_DAYS - 1)
    dates = [start_date + timedelta(days=i) for i in range(NUM_DAYS)]

    rows = []
    for d in dates:
        date_str = d.isoformat()
        weekday = d.weekday()
        is_holiday = 1 if date_str in HOLIDAY_DATES else 0
        is_exam_week = _is_exam_window(d)
        is_event = 1 if (not is_holiday and not is_exam_week and rng.random() < EVENT_PROB) else 0

        base_menu = WEEKLY_MENU[weekday]
        if weekday >= 5:
            if rng.random() < 0.20:
                menu_type = WEEKEND_MENUS[1] if base_menu == WEEKEND_MENUS[0] else WEEKEND_MENUS[0]
            else:
                menu_type = base_menu
        else:
            if rng.random() < 0.15:
                menu_type = str(rng.choice([m for m in MENU_TYPES if m != base_menu]))
            else:
                menu_type = base_menu

        temp_c = round(float(np.clip(MONTHLY_TEMP_C[d.month] + rng.normal(0.0, 1.4), 18.0, 36.0)), 1)
        if d.month in (6, 7, 8, 9):
            rain_mm = round(float(rng.gamma(1.8, 10.0)) if rng.random() < 0.55 else 0.0, 1)
        else:
            rain_mm = round(float(rng.gamma(1.2, 4.0)) if rng.random() < 0.08 else 0.0, 1)

        demand = BASE_DEMAND * WEEKDAY_MULT[weekday]
        if is_holiday:
            demand *= HOLIDAY_MULT
        if is_exam_week:
            demand *= EXAM_MULT
        demand *= MENU_MULT[menu_type]
        if rain_mm > 10.0:
            demand *= max(0.75, 1.0 - 0.004 * (rain_mm - 10.0))
        if temp_c > 30.0:
            demand *= max(0.90, 1.0 - 0.01 * (temp_c - 30.0))
        if is_event:
            demand += rng.uniform(*EVENT_BOOST_RANGE)

        demand *= rng.normal(1.0, DEMAND_NOISE_STD)
        meals_served = max(MIN_DEMAND, int(round(demand)))

        rows.append(
            {
                "date": date_str,
                "meals_served": meals_served,
                "meals_prepared": 0,
                "weekday": weekday,
                "is_holiday": is_holiday,
                "is_exam_week": is_exam_week,
                "is_event": is_event,
                "menu_type": menu_type,
                "temp_c": temp_c,
                "rain_mm": rain_mm,
            }
        )

    df = pd.DataFrame(rows)
    first_week_mean = float(df["meals_served"].iloc[:7].mean())
    prepared = []
    for i in range(NUM_DAYS):
        ref = first_week_mean if i < 7 else float(df["meals_served"].iloc[i - 7])
        val = ref * PREP_BUFFER + rng.normal(0.0, PREP_NOISE_STD)
        prepared.append(max(0, int(round(val))))
    df["meals_prepared"] = prepared

    cols = [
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
    return df[cols]


def main() -> None:
    DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    df = generate_data()
    df.to_csv(DATA_PATH, index=False)

    waste = (df["meals_prepared"] - df["meals_served"]).clip(lower=0)
    shortage = (df["meals_served"] - df["meals_prepared"]).clip(lower=0)
    weekday_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    by_weekday = df.groupby("weekday")["meals_served"].mean()

    print(f"Wrote {len(df)} rows to {DATA_PATH}")
    print(f"Date range: {df['date'].iloc[0]} to {df['date'].iloc[-1]}")
    print("Mean meals_served by weekday:")
    for wd, mean_val in by_weekday.items():
        print(f"  {wd} ({weekday_names[wd]}): {mean_val:.1f}")
    print(f"Mean waste (current rule): {waste.mean():.2f} meals/day")
    print(f"Mean shortage (current rule): {shortage.mean():.2f} meals/day")


if __name__ == "__main__":
    main()
