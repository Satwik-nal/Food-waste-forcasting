"""Contract tests verifying src.recommend, src.features, and FastAPI integration."""

import json
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.main import app
from src.config import MENU_TYPES, RESULTS_DIR
from src.recommend import get_meta, recommend


def test_recommend_contract_types_and_keys():
    meta = get_meta()
    assert set(meta.keys()) == {
        "last_history_date",
        "menu_types",
        "model_trained_until",
        "lightgbm_version",
    }
    assert meta["menu_types"] == MENU_TYPES

    res = recommend(
        {
            "date": "2026-10-12",
            "is_holiday": 0,
            "is_exam_week": 0,
            "is_event": 0,
            "menu_type": "Biryani",
            "temp_c": 26.0,
            "rain_mm": 0.0,
        }
    )

    expected_keys = {
        "forecast",
        "low",
        "high",
        "baseline_forecast",
        "prep_quantity",
        "expected_waste",
        "expected_saving",
        "warning",
    }
    assert set(res.keys()) == expected_keys
    assert type(res["forecast"]) is float
    assert type(res["low"]) is float
    assert type(res["high"]) is float
    assert type(res["baseline_forecast"]) is float
    assert type(res["prep_quantity"]) is int
    assert type(res["expected_waste"]) is float
    assert type(res["expected_saving"]) is float
    assert res["warning"] is None or type(res["warning"]) is str
    assert res["low"] <= res["forecast"] <= res["high"]
    json.dumps(res)


def test_recommend_invalid_inputs_raise_value_error():
    with pytest.raises(ValueError):
        recommend(
            {
                "date": "2026-10-12",
                "is_holiday": 0,
                "is_exam_week": 0,
                "is_event": 0,
                "menu_type": "Pizza",
                "temp_c": 26.0,
                "rain_mm": 0.0,
            }
        )

    with pytest.raises(ValueError):
        recommend(
            {
                "date": "12-10-2026",
                "is_holiday": 0,
                "is_exam_week": 0,
                "is_event": 0,
                "menu_type": "Biryani",
                "temp_c": 26.0,
                "rain_mm": 0.0,
            }
        )


def test_api_real_mode_and_results_endpoints():
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "mode": "real"}

    rec = client.post(
        "/api/recommend",
        json={
            "date": "2026-10-12",
            "is_holiday": 0,
            "is_exam_week": 0,
            "is_event": 1,
            "menu_type": "Special",
            "temp_c": 25.0,
            "rain_mm": 25.0,
        },
    )
    assert rec.status_code == 200
    body = rec.json()
    assert body["warning"] is not None

    for endpoint in ("/api/metrics", "/api/impact", "/api/test-predictions", "/api/history?days=10"):
        resp = client.get(endpoint)
        assert resp.status_code == 200

    assert (RESULTS_DIR / "metrics.json").exists()
    assert (RESULTS_DIR / "impact.json").exists()
    assert (RESULTS_DIR / "test_predictions.json").exists()
