"""FAKE stub recommender used until ML artifacts in models/ exist."""

from datetime import datetime

MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"]

# FAKE baseline averages per menu type for placeholder demo outputs.
_FAKE_MENU_BASE = {
    "Biryani": 460.0,
    "Dal-Rice": 380.0,
    "Chapati-Curry": 350.0,
    "Special": 490.0,
}


def recommend(context: dict) -> dict:
    """Return FAKE but plausible forecast and prep recommendation matching contract."""
    date_str = context.get("date", "")
    try:
        dt = datetime.strptime(date_str, "%Y-%m-%d")
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid date '{date_str}'; expected YYYY-MM-DD.") from exc

    menu_type = context.get("menu_type")
    if menu_type not in MENU_TYPES:
        raise ValueError(
            f"Unknown menu_type '{menu_type}'; expected one of {MENU_TYPES}."
        )

    is_holiday = int(context.get("is_holiday", 0))
    is_exam_week = int(context.get("is_exam_week", 0))
    is_event = int(context.get("is_event", 0))
    temp_c = float(context.get("temp_c", 26.0))
    rain_mm = float(context.get("rain_mm", 0.0))

    if rain_mm < 0:
        raise ValueError("rain_mm must be >= 0.")

    # FAKE demand calculation for demo purposes only.
    demand = _FAKE_MENU_BASE[menu_type]
    if dt.weekday() >= 5:  # weekend
        demand *= 0.65
    if is_holiday:
        demand *= 0.55
    if is_exam_week:
        demand *= 0.88
    if is_event:
        demand += 85.0
    if rain_mm > 10:
        demand -= min(rain_mm * 1.2, 45.0)
    if temp_c > 34:
        demand -= (temp_c - 34) * 3.0

    forecast = round(max(demand, 60.0), 1)
    spread = round(max(forecast * 0.12, 20.0), 1)
    low = round(max(forecast - spread, 0.0), 1)
    high = round(forecast + spread, 1)

    # FAKE naive last week baseline slightly off from model forecast.
    baseline_forecast = round(forecast * 1.07 + 12.0, 1)
    prep_quantity = int(round(forecast + spread * 0.25))

    expected_waste = round(max(prep_quantity - forecast, 0.0), 1)
    # FAKE saving vs preparing round(baseline_forecast) at Rs 40/meal waste cost.
    baseline_prep = int(round(baseline_forecast))
    expected_saving = round((baseline_prep - prep_quantity) * 40.0, 1)

    warnings = []
    if is_holiday:
        warnings.append("Holiday flagged: demand is typically much lower.")
    if is_event:
        warnings.append("Campus event flagged: expect higher demand variance.")
    if rain_mm >= 20:
        warnings.append("Heavy rainfall may reduce student footfall.")

    warning = " ".join(warnings) if warnings else None

    return {
        "forecast": float(forecast),
        "low": float(low),
        "high": float(high),
        "baseline_forecast": float(baseline_forecast),
        "prep_quantity": int(prep_quantity),
        "expected_waste": float(expected_waste),
        "expected_saving": float(expected_saving),
        "warning": warning,
    }


def get_meta() -> dict:
    """Return FAKE metadata matching src.recommend.get_meta()."""
    return {
        "last_history_date": "2026-12-04",
        "menu_types": list(MENU_TYPES),
        "model_trained_until": "stub",
        "lightgbm_version": "stub",
    }
