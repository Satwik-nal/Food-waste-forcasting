import json
import pytest

from src.recommend import get_meta, recommend

EXPECTED_RECOMMEND_KEYS = {
    "forecast",
    "low",
    "high",
    "baseline_forecast",
    "prep_quantity",
    "expected_waste",
    "expected_saving",
    "warning",
}

VALID_CONTEXT = {
    "date": "2026-12-05",
    "is_holiday": 0,
    "is_exam_week": 0,
    "is_event": 0,
    "menu_type": "Dal-Rice",
    "temp_c": 26.0,
    "rain_mm": 0.0,
}


def test_recommend_contract_keys_types_and_bounds():
    result = recommend(VALID_CONTEXT)

    assert set(result.keys()) == EXPECTED_RECOMMEND_KEYS
    for key in ("forecast", "low", "high", "baseline_forecast", "expected_waste", "expected_saving"):
        assert type(result[key]) is float, f"{key} must be plain Python float"
    assert type(result["prep_quantity"]) is int, "prep_quantity must be plain Python int"
    assert result["warning"] is None or type(result["warning"]) is str

    assert result["low"] <= result["forecast"] <= result["high"]
    assert result["prep_quantity"] >= 0
    json.dumps(result)


def test_recommend_future_date_sets_warning():
    result = recommend({**VALID_CONTEXT, "date": "2026-12-15"})
    assert set(result.keys()) == EXPECTED_RECOMMEND_KEYS
    assert type(result["warning"]) is str and len(result["warning"]) > 0
    json.dumps(result)


def test_recommend_invalid_inputs_raise_value_error():
    with pytest.raises(ValueError):
        recommend({**VALID_CONTEXT, "menu_type": "InvalidMenu"})

    with pytest.raises(ValueError):
        recommend({**VALID_CONTEXT, "date": "not-a-date"})


def test_get_meta_contract():
    meta = get_meta()
    assert set(meta.keys()) == {
        "last_history_date",
        "menu_types",
        "model_trained_until",
        "lightgbm_version",
    }
    assert type(meta["last_history_date"]) is str
    assert type(meta["menu_types"]) is list
    assert all(type(item) is str for item in meta["menu_types"])
    assert type(meta["model_trained_until"]) is str
    assert type(meta["lightgbm_version"]) is str
    json.dumps(meta)
