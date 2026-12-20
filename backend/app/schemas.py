"""Pydantic v2 request and response schemas for the PlateWise API."""

from __future__ import annotations

import re
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Role = Literal["student", "manager"]
MealType = Literal["breakfast", "lunch", "snacks", "dinner"]
DayTag = Literal["normal", "exam_week", "holiday"]
PreferenceStatus = Literal["eating", "skipped"]


def format_paise_rupees(paise: int) -> str:
    """Format integer paise as an exact decimal rupee string without floats."""
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    return f"{sign}{abs_paise // 100}.{abs_paise % 100:02d}"


# --- Auth ---


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=150)
    password: str = Field(min_length=6, max_length=72)
    role: Role = "student"
    hostel_block: str | None = Field(default=None, max_length=30)
    room_no: str | None = Field(default=None, max_length=20)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_RE.match(normalized):
            raise ValueError("Invalid email address format.")
        return normalized

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("password")
    @classmethod
    def check_bcrypt_byte_length(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes.")
        return value


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=150)
    password: str = Field(min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class DemoLoginRequest(BaseModel):
    role: Role


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    role: Role
    hostel_block: str | None
    room_no: str | None
    is_demo: bool
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Meals & Preferences ---


class MealCreateRequest(BaseModel):
    meal_date: date
    meal_type: MealType
    menu_items: str = Field(min_length=1, max_length=1000)
    starts_at: datetime
    ends_at: datetime
    cutoff_at: datetime
    credit_value_paise: int = Field(gt=0)
    guest_price_paise: int = Field(gt=0)
    day_tag: DayTag = "normal"

    @field_validator("starts_at", "ends_at", "cutoff_at")
    @classmethod
    def require_timezone_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Datetime must include timezone offset (e.g. 'Z' or '+05:30').")
        return value.astimezone(timezone.utc)

    @model_validator(mode="after")
    def validate_window(self) -> MealCreateRequest:
        if self.starts_at >= self.ends_at:
            raise ValueError("starts_at must be strictly before ends_at.")
        if self.cutoff_at > self.ends_at:
            raise ValueError("cutoff_at cannot be after ends_at.")
        return self


class MealOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meal_date: date
    meal_type: MealType
    menu_items: str
    starts_at: datetime
    ends_at: datetime
    cutoff_at: datetime
    credit_value_paise: int
    guest_price_paise: int
    day_tag: DayTag


class MealUpdateRequest(BaseModel):
    menu_items: str | None = Field(default=None, min_length=1, max_length=1000)
    credit_value_paise: int | None = Field(default=None, gt=0)
    guest_price_paise: int | None = Field(default=None, gt=0)
    day_tag: DayTag | None = None

    @field_validator("menu_items")
    @classmethod
    def strip_menu(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("menu_items cannot be blank.")
        return cleaned


class UpcomingMealOut(MealOut):
    status: PreferenceStatus
    seconds_until_cutoff: int
    is_locked: bool
    qr_token: str


class PreferenceRequest(BaseModel):
    status: PreferenceStatus


class PreferenceResponse(BaseModel):
    meal_id: int
    status: PreferenceStatus
    previous_status: PreferenceStatus
    changed: bool
    delta_paise: int
    balance_paise: int
    balance_rupees: str
    updated_at: datetime


# --- Wallet & Ledger ---


class LedgerEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meal_id: int | None
    delta_paise: int
    tx_type: str
    note: str | None
    created_at: datetime


class WalletResponse(BaseModel):
    user_id: int
    balance_paise: int
    balance_rupees: str
    skipped_meals_this_month: int
    transactions: list[LedgerEntryOut]


# --- Guest Passes ---


class GuestPassCreateRequest(BaseModel):
    meal_id: int = Field(gt=0)
    guest_name: str = Field(min_length=1, max_length=100)

    @field_validator("guest_name")
    @classmethod
    def strip_guest_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("guest_name cannot be blank.")
        return cleaned


class GuestPassOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    host_user_id: int
    meal_id: int
    guest_name: str
    pass_code: str
    status: str
    created_at: datetime
    used_at: datetime | None


class GuestPassResponse(GuestPassOut):
    charged_paise: int = 0
    refunded_paise: int = 0
    balance_paise: int
    balance_rupees: str


# --- Check-In & Prep ---


class PrepSummaryResponse(BaseModel):
    meal_id: int
    total_students: int
    eating_count: int
    skipped_count: int
    guest_passes_count: int
    used_guest_passes_count: int
    plates_to_cook: int
    checked_in_count: int


class CheckinVerifyRequest(BaseModel):
    meal_id: int = Field(gt=0)
    qr_payload: str = Field(min_length=1, max_length=2048)


class CheckinVerifyResponse(BaseModel):
    outcome: Literal["VERIFIED", "OPTED_OUT_BLOCK", "DUPLICATE_SCAN"]
    allowed: bool
    message: str
    checkin_type: str | None = None
    subject_name: str | None = None
    user_id: int | None = None
    guest_pass_id: int | None = None
    checked_in_at: datetime | None = None
    opted_out_at: datetime | None = None


class EmergencyWalkinRequest(BaseModel):
    meal_id: int = Field(gt=0)
    user_id: int = Field(gt=0)


class EmergencyWalkinResponse(BaseModel):
    outcome: Literal["VERIFIED"] = "VERIFIED"
    checkin_id: int
    meal_id: int
    user_id: int
    penalty_paise: int
    balance_paise: int
    balance_rupees: str
    checked_in_at: datetime


# --- Forecast & Waste Analytics ---


class MealForecastItem(BaseModel):
    meal_id: int
    meal_date: date
    meal_type: MealType
    day_tag: DayTag
    predicted_turnout_pct: float
    estimated_plates: int
    full_capacity: int
    diff_vs_capacity: int
    history_count: int
    data_source: Literal["wma_4week", "partial_wma", "default_baseline"]


class WasteLogRequest(BaseModel):
    meal_id: int = Field(gt=0)
    cooked_kg: Decimal = Field(ge=0, max_digits=6, decimal_places=2)
    leftover_kg: Decimal = Field(ge=0, max_digits=6, decimal_places=2)
    notes: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_leftover(self) -> WasteLogRequest:
        if self.leftover_kg > self.cooked_kg:
            raise ValueError("leftover_kg cannot exceed cooked_kg.")
        return self


class WasteLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meal_id: int
    cooked_kg: Decimal
    leftover_kg: Decimal
    notes: str | None
    logged_by: int | None
    created_at: datetime


class WasteTrendItem(BaseModel):
    meal_id: int
    meal_date: date
    meal_type: MealType
    cooked_kg: float
    leftover_kg: float
    waste_pct: float


class TopSkippedMealItem(BaseModel):
    meal_id: int
    meal_date: date
    meal_type: MealType
    menu_items: str
    skipped_count: int


class AnalyticsResponse(BaseModel):
    waste_trend: list[WasteTrendItem]
    total_rebates_paise: int
    total_rebates_rupees: str
    total_skipped_meals: int
    estimated_food_saved_kg: float
    top_skipped_meals: list[TopSkippedMealItem]
