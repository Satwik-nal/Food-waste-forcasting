"""Pydantic v2 request and response schemas for the canteen forecasting API."""

from typing import Literal, Optional
from pydantic import BaseModel, Field

MenuType = Literal["Biryani", "Dal-Rice", "Chapati-Curry", "Special"]


class RecommendRequest(BaseModel):
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_holiday: Literal[0, 1]
    is_exam_week: Literal[0, 1]
    is_event: Literal[0, 1]
    menu_type: MenuType
    temp_c: float
    rain_mm: float = Field(..., ge=0.0)


class RecommendResponse(BaseModel):
    forecast: float
    low: float
    high: float
    baseline_forecast: float
    prep_quantity: int
    expected_waste: float
    expected_saving: float
    warning: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    mode: Literal["real", "stub"]


class MetaResponse(BaseModel):
    last_history_date: str
    menu_types: list[str]
    model_trained_until: str
    lightgbm_version: str


class StaffSheetRequest(BaseModel):
    prep_quantity: int = Field(..., ge=0)
    menu_type: MenuType


class StaffSheetItem(BaseModel):
    ingredient: str
    kg: float


class StaffSheetResponse(BaseModel):
    items: list[StaffSheetItem]
    plain_text: str
    assumptions_note: str
