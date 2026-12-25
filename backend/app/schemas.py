"""Pydantic v2 request and response schemas for the PlateWise API."""

from __future__ import annotations

import re
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[+\d\s\-()]{7,25}$")

Role = Literal["student", "day_scholar", "manager", "dean"]
StudentAccountRole = Literal["student", "day_scholar"]
MealType = Literal["breakfast", "lunch", "snacks", "dinner"]
DayTag = Literal["normal", "exam_week", "festive_special", "campus_special", "holiday"]
DietPreference = Literal["veg", "non_veg", "eggetarian", "jain"]
PreferenceStatus = Literal["eating", "skipped"]


def format_paise_rupees(paise: int) -> str:
    """Format integer paise as an exact decimal rupee string without floats."""
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    return f"{sign}{abs_paise // 100}.{abs_paise % 100:02d}"


# --- Auth ---


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=150)
    password: str = Field(min_length=6, max_length=72)
    confirm_password: str | None = Field(default=None, min_length=1, max_length=72)
    role: Role = "student"
    hostel_block: str | None = Field(default=None, max_length=30)
    room_no: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=30)

    @field_validator("phone")
    @classmethod
    def validate_register_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_RE.match(cleaned):
            raise ValueError("Enter a valid phone number (7-25 digits/symbols).")
        return cleaned

    @model_validator(mode="after")
    def validate_password_confirmation(self) -> RegisterRequest:
        if self.confirm_password is not None and self.password != self.confirm_password:
            raise ValueError("Passwords do not match.")
        return self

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
    identifier: str | None = Field(default=None, min_length=1, max_length=150)
    email: str | None = Field(default=None, min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=72)
    expected_role: Role | None = None

    @field_validator("identifier", "email")
    @classmethod
    def strip_identifier(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def require_identifier_or_email(self) -> LoginRequest:
        if not self.identifier and not self.email:
            raise ValueError("Please enter your ID or email.")
        return self

    @property
    def resolved_identifier(self) -> str:
        return (self.identifier or self.email or "").strip()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    student_id: str | None = None
    name: str
    email: str
    role: Role
    hostel_block: str | None
    room_no: str | None
    phone: str | None = None
    diet_preference: DietPreference | None = None
    canteen_balance_paise: int = 0
    wallet_balance_paise: int = 0
    canteen_frozen: bool = False
    must_change_password: bool = False
    created_at: datetime


class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    hostel_block: str | None = Field(default=None, max_length=30)
    room_no: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=30)
    diet_preference: DietPreference | None = None

    @field_validator("phone")
    @classmethod
    def validate_profile_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_RE.match(cleaned):
            raise ValueError("Enter a valid phone number (7-25 digits/symbols).")
        return cleaned

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("hostel_block", "room_no")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=6, max_length=72)
    confirm_new_password: str = Field(min_length=1, max_length=72)

    @field_validator("new_password")
    @classmethod
    def check_new_bcrypt_len(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("New password must be at most 72 UTF-8 bytes.")
        return value

    @model_validator(mode="after")
    def match_new_passwords(self) -> ChangePasswordRequest:
        if self.new_password != self.confirm_new_password:
            raise ValueError("New passwords do not match.")
        if self.current_password == self.new_password:
            raise ValueError("New password must be different from current password.")
        return self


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
    dietary_options: str | None = Field(default=None, max_length=120)
    allergens: str | None = Field(default=None, max_length=120)
    is_poll_slot: bool = False

    @field_validator("dietary_options")
    @classmethod
    def strip_dietary_options(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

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
    dietary_options: str | None = None
    allergens: str | None = None
    is_poll_slot: bool = False


class ManagerMealOut(MealOut):
    is_locked: bool = False
    is_ended: bool = False
    confirmed_eating_count: int = 0
    confirmed_skipped_count: int = 0
    not_responded_count: int = 0
    active_guest_passes_count: int = 0
    plates_to_prepare: int = 0
    checked_in_count: int = 0
    poll_status: str | None = None


class MealUpdateRequest(BaseModel):
    menu_items: str | None = Field(default=None, min_length=1, max_length=1000)
    credit_value_paise: int | None = Field(default=None, gt=0)
    guest_price_paise: int | None = Field(default=None, gt=0)
    day_tag: DayTag | None = None
    dietary_options: str | None = Field(default=None, max_length=120)
    allergens: str | None = Field(default=None, max_length=120)
    is_poll_slot: bool | None = None

    @field_validator("dietary_options")
    @classmethod
    def strip_upd_dietary_options(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("menu_items")
    @classmethod
    def strip_menu(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("menu_items cannot be blank.")
        return cleaned


SkipReason = Literal[
    "going_home",
    "eating_out",
    "fasting",
    "unwell_sick",
    "exam_study",
    "late_class_lab",
    "menu_preference",
    "other",
]
CareRequestKind = Literal[
    "food_shortage",
    "late_arrival_valid",
    "sick_care_meal",
    "first_aid_referral",
]
CareRequestStatus = Literal["pending", "approved_fulfilled", "compensated", "declined"]


class UpcomingMealOut(MealOut):
    status: PreferenceStatus
    skip_reason: SkipReason | None = None
    skip_note: str | None = None
    seconds_until_cutoff: int
    is_locked: bool
    has_checked_in: bool = False
    checked_in_at: datetime | None = None
    is_ended: bool = False
    has_explicit_response: bool = False
    pending_nudge: bool = False
    active_transfer_id: int | None = None
    active_transfer_code: str | None = None
    active_transfer_to_name: str | None = None
    active_transfer_status: str | None = None
    qr_token: str
    pass_code: str = ""
    pass_code_used: bool = False


class PreferenceRequest(BaseModel):
    status: PreferenceStatus
    skip_reason: SkipReason | None = None
    skip_note: str | None = Field(default=None, max_length=300)

    @field_validator("skip_note")
    @classmethod
    def clean_skip_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class PreferenceResponse(BaseModel):
    meal_id: int
    status: PreferenceStatus
    previous_status: PreferenceStatus
    skip_reason: SkipReason | None = None
    skip_note: str | None = None
    changed: bool
    delta_paise: int
    balance_paise: int
    balance_rupees: str
    removed_poll_votes: int = 0
    updated_at: datetime


# --- Wallet & Ledger ---


class LedgerEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meal_id: int | None
    delta_paise: int
    tx_type: str
    note: str | None
    actor_label: str | None = None
    previous_balance_paise: int | None = None
    new_balance_paise: int | None = None
    created_at: datetime


class BulkSkipRequest(BaseModel):
    meal_ids: list[int] = Field(min_length=1, max_length=16)
    skip_reason: SkipReason = "going_home"
    skip_note: str | None = Field(default=None, max_length=300)


class BulkSkipResponse(BaseModel):
    skipped_count: int
    already_skipped_count: int
    locked_count: int
    total_credited_paise: int
    balance_paise: int
    balance_rupees: str
    skipped_meal_ids: list[int]


class PollApplyWinnerResponse(BaseModel):
    poll_id: int
    meal_id: int | None = None
    meal_date: date
    meal_type: MealType
    menu_items: str
    message: str


class WalletResponse(BaseModel):
    user_id: int
    balance_paise: int
    balance_rupees: str
    skipped_meals_this_month: int
    no_show_count_this_month: int = 0
    estimated_no_show_waste_kg: float = 0.0
    no_show_nudge: str = ""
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


class GuestPassRangeCreateRequest(BaseModel):
    meal_type: MealType
    from_date: date
    to_date: date
    guest_name: str = Field(min_length=1, max_length=100)
    quantity: int = Field(default=1, ge=1, le=3)

    @field_validator("guest_name")
    @classmethod
    def strip_range_guest_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("guest_name cannot be blank.")
        return cleaned

    @model_validator(mode="after")
    def validate_range(self) -> GuestPassRangeCreateRequest:
        if self.from_date > self.to_date:
            raise ValueError("From date must be on or before To date.")
        if (self.to_date - self.from_date).days > 6:
            raise ValueError("Date range cannot exceed 7 days.")
        return self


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
    confirmed_eating_count: int = 0
    not_responded_count: int = 0
    skipped_count: int
    guest_passes_count: int
    used_guest_passes_count: int
    active_transfers_count: int = 0
    used_transfers_count: int = 0
    plates_to_cook: int
    confirmed_plates_to_prepare: int = 0
    cooking_formula_note: str = ""
    checked_in_count: int
    unclaimed_plates: int = 0
    seconds_until_end: int = 0
    in_last_30_mins: bool = False
    is_meal_ended: bool = False
    dietary_counts: dict[str, int] = Field(default_factory=dict)


class CheckinVerifyRequest(BaseModel):
    meal_id: int = Field(gt=0)
    qr_payload: str = Field(min_length=1, max_length=2048)


class CheckinVerifyResponse(BaseModel):
    outcome: Literal["VERIFIED", "OPTED_OUT_BLOCK", "DUPLICATE_SCAN"]
    allowed: bool
    message: str
    checkin_type: str | None = None
    subject_name: str | None = None
    subject_student_id: str | None = None
    user_id: int | None = None
    guest_pass_id: int | None = None
    checked_in_at: datetime | None = None
    opted_out_at: datetime | None = None
    attendance_marked: bool = False
    bill_updated: bool = False
    monthly_bill_payable_paise: int | None = None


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
    historical_no_show_pct: float = 0.0
    recommended_buffer_pct: float = 0.0
    booked_baseline_plates: int = 0
    safe_prep_plates: int = 0
    plates_saved_by_buffer: int = 0
    buffer_suggestion: str = ""


# --- Last-Minute Meal Transfers, Surplus Alerts & Gentle No-Show Nudge ---


TransferPurpose = Literal["friend_eating", "friend_guest"]
SurplusTargetGroup = Literal["staff_guards", "ngo_volunteers", "both"]
SurplusAlertStatus = Literal["alerted", "claimed", "distributed", "expired"]


class MealTransferCreateRequest(BaseModel):
    meal_id: int = Field(gt=0)
    recipient_email: str = Field(min_length=3, max_length=255)
    purpose: TransferPurpose = "friend_eating"
    note: str | None = Field(default=None, max_length=200)

    @field_validator("recipient_email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned:
            raise ValueError("Enter a valid friend email address.")
        return cleaned


class MealTransferOut(BaseModel):
    id: int
    meal_id: int
    meal_date: date
    meal_type: MealType
    menu_items: str
    starts_at: datetime
    ends_at: datetime
    from_user_id: int
    from_user_name: str
    to_user_id: int
    to_user_name: str
    to_user_email: str
    transfer_code: str
    purpose: TransferPurpose
    note: str | None
    status: Literal["active", "used", "cancelled"]
    created_at: datetime
    used_at: datetime | None


class MealTransferListResponse(BaseModel):
    sent: list[MealTransferOut]
    received: list[MealTransferOut]


class NoShowStatsResponse(BaseModel):
    month_label: str
    no_show_count: int
    estimated_waste_kg: float
    nudge_message: str


class SurplusAlertCreateRequest(BaseModel):
    meal_id: int = Field(gt=0)
    target_group: SurplusTargetGroup = "both"
    available_plates: int = Field(gt=0, le=5000)
    contact_name: str | None = Field(default=None, max_length=100)
    contact_phone: str | None = Field(default=None, max_length=30)
    pickup_note: str | None = Field(default=None, max_length=500)
    food_safety_checked: bool = False
    handover_note: str | None = Field(default=None, max_length=500)


class SurplusAlertUpdateRequest(BaseModel):
    status: Literal["claimed", "distributed", "expired"]


class SurplusAlertOut(BaseModel):
    id: int
    meal_id: int
    meal_date: date
    meal_type: MealType
    menu_items: str
    target_group: SurplusTargetGroup
    available_plates: int
    contact_name: str | None
    contact_phone: str | None
    pickup_note: str | None
    food_safety_checked: bool = False
    handover_note: str | None = None
    status: SurplusAlertStatus
    share_message: str
    created_at: datetime
    updated_at: datetime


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


class ActualVsPredictedItem(BaseModel):
    meal_id: int
    meal_date: date
    meal_type: MealType
    booked_plates: int
    checked_in_plates: int
    no_show_plates: int
    no_show_pct: float


class WasteByMealTypeItem(BaseModel):
    meal_type: MealType
    logs_count: int
    avg_waste_pct: float
    total_leftover_kg: float


class AnalyticsResponse(BaseModel):
    waste_trend: list[WasteTrendItem]
    total_rebates_paise: int
    total_rebates_rupees: str
    total_skipped_meals: int
    estimated_food_saved_kg: float
    top_skipped_meals: list[TopSkippedMealItem]
    actual_vs_predicted: list[ActualVsPredictedItem] = Field(default_factory=list)
    waste_by_meal_type: list[WasteByMealTypeItem] = Field(default_factory=list)
    avg_no_show_pct: float = 0.0


class ServerTimeResponse(BaseModel):
    now_utc: datetime
    today_ist: date
    tomorrow_ist: date
    display_ist: str


# --- Standard Hostel Schedule ---


class StandardSlotScheduleOut(BaseModel):
    meal_type: MealType
    display_name: str
    serving_summary: str
    cutoff_summary: str
    poll_window_summary: str
    poll_duration_hours: float
    weekday_start_time: str
    weekday_end_time: str
    weekend_start_time: str
    weekend_end_time: str
    cutoff_day_offset: int
    cutoff_time: str
    poll_open_day_offset: int
    poll_open_time: str
    poll_close_day_offset: int
    poll_close_time: str
    credit_value_paise: int
    guest_price_paise: int


# --- Daily Meal Polls ---


class ApplyMenuPresetRequest(BaseModel):
    mode: DayTag
    scope: Literal["day", "week"] = "day"
    target_date: date


class PollOptionItemInput(BaseModel):
    label: str = Field(min_length=1, max_length=150)
    diet_tag: str | None = Field(default=None, max_length=20)


class PollCreateRequest(BaseModel):
    meal_date: date
    meal_type: MealType
    title: str = Field(min_length=3, max_length=160)
    opens_at: datetime | None = None
    closes_at: datetime | None = None
    options: list[str | PollOptionItemInput] = Field(min_length=2, max_length=6)
    auto_apply_winner: bool = True
    is_flex_slot: bool = False
    poll_kind: Literal["slot", "weekly_swap"] = "slot"

    @field_validator("opens_at", "closes_at")
    @classmethod
    def require_tz_aware_poll_time(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError(
                "Poll timestamps must include timezone offset (e.g. 'Z' or '+05:30')."
            )
        return value.astimezone(timezone.utc)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Poll title must be at least 3 characters.")
        return cleaned

    @field_validator("options")
    @classmethod
    def clean_unique_options(
        cls, values: list[str | PollOptionItemInput]
    ) -> list[PollOptionItemInput]:
        cleaned: list[PollOptionItemInput] = []
        seen: set[str] = set()
        for raw in values:
            if isinstance(raw, str):
                item = raw.strip()
                tag = None
            else:
                item = raw.label.strip()
                tag = raw.diet_tag.strip().lower() if raw.diet_tag and raw.diet_tag.strip() else None
            if not item:
                raise ValueError("Poll options cannot be blank.")
            key = item.lower()
            if key in seen:
                raise ValueError(f"Duplicate poll option: '{item}'.")
            seen.add(key)
            cleaned.append(PollOptionItemInput(label=item, diet_tag=tag))
        if len(cleaned) < 2:
            raise ValueError("Provide at least 2 distinct poll options.")
        return cleaned


class PollUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    opens_at: datetime | None = None
    closes_at: datetime | None = None
    auto_apply_winner: bool | None = None
    options: list[str | PollOptionItemInput] | None = Field(default=None, min_length=2, max_length=6)

    @field_validator("opens_at", "closes_at")
    @classmethod
    def require_tz_aware_upd_time(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Poll timestamps must include timezone offset.")
        return value.astimezone(timezone.utc)

    @field_validator("options")
    @classmethod
    def clean_upd_options(
        cls, values: list[str | PollOptionItemInput] | None
    ) -> list[PollOptionItemInput] | None:
        if values is None:
            return None
        cleaned: list[PollOptionItemInput] = []
        seen: set[str] = set()
        for raw in values:
            if isinstance(raw, str):
                item = raw.strip()
                tag = None
            else:
                item = raw.label.strip()
                tag = raw.diet_tag.strip().lower() if raw.diet_tag and raw.diet_tag.strip() else None
            if not item:
                raise ValueError("Poll options cannot be blank.")
            key = item.lower()
            if key in seen:
                raise ValueError(f"Duplicate poll option: '{item}'.")
            seen.add(key)
            cleaned.append(PollOptionItemInput(label=item, diet_tag=tag))
        return cleaned


class PollVoteRequest(BaseModel):
    option_id: int = Field(gt=0)


class PollCloseRequest(BaseModel):
    winning_option_id: int | None = Field(default=None, gt=0)


class PollOptionOut(BaseModel):
    id: int
    label: str
    diet_tag: str | None = None
    votes: int
    percentage: float
    is_winner: bool


class PollOut(BaseModel):
    id: int
    meal_date: date
    poll_date: date
    meal_type: MealType
    title: str
    opens_at: datetime
    closes_at: datetime
    serving_starts_at: datetime
    serving_ends_at: datetime
    duration_hours: float
    status: Literal["open", "closed"]
    window_state: Literal["upcoming", "open", "closed_time", "finalized"]
    is_not_open_yet: bool
    is_locked: bool
    is_user_skipping: bool = False
    winning_option_id: int | None
    winning_label: str | None
    auto_closed: bool = False
    auto_apply_winner: bool = True
    applied_to_menu: bool = False
    closed_early: bool = False
    poll_kind: str = "slot"
    is_flex_slot: bool = False
    server_now: datetime | None = None
    total_votes: int
    my_option_id: int | None
    has_tie: bool
    options: list[PollOptionOut]
    created_at: datetime
    closed_at: datetime | None


# --- Special Meal Requests ---


class SpecialRequestCreate(BaseModel):
    dish_name: str = Field(min_length=2, max_length=150)
    meal_date: date
    meal_type: MealType
    notes: str | None = Field(default=None, max_length=600)

    @field_validator("dish_name")
    @classmethod
    def strip_dish_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Dish name must be at least 2 characters.")
        return cleaned


class SpecialRequestDecisionRequest(BaseModel):
    decision: Literal["accept", "reject"]
    price_paise: int | None = Field(default=None, gt=0)
    manager_note: str | None = Field(default=None, max_length=500)
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_decision(self) -> SpecialRequestDecisionRequest:
        if self.decision == "accept" and self.price_paise is None:
            raise ValueError("price_paise is required when accepting a special request.")
        if self.decision == "reject" and (not self.reason or not self.reason.strip()):
            raise ValueError("A rejection reason is required when rejecting a request.")
        return self


class SpecialRequestFulfillRequest(BaseModel):
    action: Literal["preparing", "prepared", "not_prepared"]
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_reason(self) -> SpecialRequestFulfillRequest:
        if self.action == "not_prepared" and (not self.reason or not self.reason.strip()):
            raise ValueError("Please explain why the meal was not prepared before refunding.")
        return self


class SpecialRequestOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    dish_name: str
    meal_date: date
    meal_type: MealType
    notes: str | None
    status: Literal[
        "pending_approval",
        "awaiting_payment",
        "paid",
        "preparing",
        "prepared",
        "rejected",
        "refunded",
        "cancelled",
    ]
    price_paise: int | None
    price_rupees: str | None
    manager_note: str | None
    rejection_reason: str | None
    not_prepared_reason: str | None
    created_at: datetime
    decided_at: datetime | None
    paid_at: datetime | None
    prepared_at: datetime | None
    refunded_at: datetime | None
    updated_at: datetime


# --- In-App Notifications ---


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notif_type: str
    title: str
    message: str
    is_read: bool
    related_id: int | None
    created_at: datetime
    is_expired: bool = False


class NotificationListResponse(BaseModel):
    unread_count: int
    items: list[NotificationOut]


# --- Complaints & Escalation Contacts ---

ComplaintCategory = Literal[
    "hygiene",
    "food_quality",
    "quantity",
    "billing_refund",
    "staff_behavior",
    "other",
]
ComplaintSeverity = Literal["normal", "high", "urgent"]
ComplaintStatus = Literal[
    "open",
    "in_review",
    "action_taken",
    "resolved",
    "escalated_overdue",
    "escalated_warden",
    "escalated_fscw",
]


class EscalationContactsOut(BaseModel):
    chief_warden_name: str
    chief_warden_phone: str | None
    chief_warden_email: str | None
    campus_doctor_name: str
    campus_doctor_phone: str | None
    campus_doctor_email: str | None
    infirmary_location: str | None
    portal_name: str
    portal_url: str
    escalation_hours: int
    mess_name: str = "Main Hostel Mess"
    default_pickup_gate: str = "Dining Hall Gate 1"
    notify_7day_escalations: bool = True
    notify_new_complaints: bool = True
    notify_topup_requests: bool = True
    updated_at: datetime


class EscalationContactsUpdateRequest(BaseModel):
    chief_warden_name: str | None = Field(default=None, min_length=2, max_length=120)
    chief_warden_phone: str | None = Field(default=None, max_length=40)
    chief_warden_email: str | None = Field(default=None, max_length=150)
    campus_doctor_name: str | None = Field(default=None, min_length=2, max_length=120)
    campus_doctor_phone: str | None = Field(default=None, max_length=40)
    campus_doctor_email: str | None = Field(default=None, max_length=150)
    infirmary_location: str | None = Field(default=None, max_length=160)
    portal_name: str | None = Field(default=None, min_length=3, max_length=200)
    portal_url: str | None = Field(default=None, max_length=300)
    escalation_hours: int | None = Field(default=None, ge=1, le=720)
    mess_name: str | None = Field(default=None, min_length=2, max_length=120)
    default_pickup_gate: str | None = Field(default=None, min_length=2, max_length=160)
    notify_7day_escalations: bool | None = None
    notify_new_complaints: bool | None = None
    notify_topup_requests: bool | None = None

    @field_validator("chief_warden_phone", "campus_doctor_phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_RE.match(cleaned):
            raise ValueError("Enter a valid phone number (7-25 digits/symbols).")
        return cleaned

    @field_validator("chief_warden_email", "campus_doctor_email")
    @classmethod
    def validate_warden_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not cleaned:
            return None
        if not EMAIL_RE.match(cleaned):
            raise ValueError("Enter a valid email address.")
        return cleaned

    @field_validator("portal_url")
    @classmethod
    def validate_portal_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned.startswith("https://"):
            raise ValueError("Escalation portal URL must start with https://.")
        return cleaned


class ComplaintCreateRequest(BaseModel):
    category: ComplaintCategory
    severity: ComplaintSeverity = "normal"
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(min_length=10, max_length=2000)
    meal_id: int | None = Field(default=None, gt=0)

    @field_validator("title", "description")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned


class ComplaintRespondRequest(BaseModel):
    status: Literal["in_review", "action_taken"]
    manager_response: str = Field(min_length=3, max_length=2000)

    @field_validator("manager_response")
    @classmethod
    def strip_response(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Response must be at least 3 characters.")
        return cleaned


class ComplaintStudentResolveRequest(BaseModel):
    action: Literal["confirm_resolve", "follow_up"]
    note: str | None = Field(default=None, max_length=1000)
    resolution_rating: int | None = Field(default=None, ge=1, le=5)


class ComplaintEscalationLogOut(BaseModel):
    id: int
    trigger_type: Literal["auto_7day_sla", "student_warden", "student_fscw"]
    previous_status: str
    new_status: str
    message: str
    created_at: datetime


class ComplaintEscalateRequest(BaseModel):
    target: Literal["warden", "fscw"]
    note: str | None = Field(default=None, max_length=1000)


class ComplaintOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    meal_id: int | None
    category: ComplaintCategory
    severity: ComplaintSeverity
    title: str
    description: str
    status: ComplaintStatus
    manager_response: str | None
    escalation_note: str | None
    resolution_rating: int | None = None
    hours_open: int
    days_open: int = 0
    sla_days_remaining: int = 7
    is_overdue: bool = False
    escalation_recommended: bool
    escalation_logs: list[ComplaintEscalationLogOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None
    escalated_at: datetime | None


# --- Missed-Meal Care, Medical Referral & Strict Mess Charter ---


class CareRequestCreate(BaseModel):
    meal_id: int | None = Field(default=None, gt=0)
    request_kind: CareRequestKind
    reason: str = Field(min_length=10, max_length=1500)
    needs_backup_food: bool = True
    needs_medical_assistance: bool = False

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 10:
            raise ValueError("Please explain your situation in at least 10 characters.")
        return cleaned


class CareRequestResolveRequest(BaseModel):
    action: Literal["fulfill", "compensate", "decline"]
    manager_response: str = Field(min_length=3, max_length=1500)
    compensation_paise: int | None = Field(default=None, gt=0)

    @field_validator("manager_response")
    @classmethod
    def strip_mgr_resp(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Please include a brief response for the student.")
        return cleaned


class CareRequestOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    meal_id: int | None
    request_kind: CareRequestKind
    reason: str
    needs_backup_food: bool
    needs_medical_assistance: bool
    status: CareRequestStatus
    manager_response: str | None
    compensation_paise: int | None
    compensation_rupees: str | None
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None


class CharterRuleOut(BaseModel):
    code: str
    title: str
    requirement: str
    accountability: str


class WelfareCharterOut(BaseModel):
    title: str
    medical_disclaimer: str
    emergency_ambulance_note: str
    sick_care_provisions: list[str]
    rules: list[CharterRuleOut]


class SkipReasonSummaryItem(BaseModel):
    reason: str
    count: int


class WelfareSummaryOut(BaseModel):
    skip_reasons: list[SkipReasonSummaryItem]
    pending_care_requests: int
    urgent_medical_requests: int
    total_compensated_paise: int
    total_compensated_rupees: str


class EmergencyHelplineOut(BaseModel):
    number: str
    label: str
    description: str


class FoodIllnessGuideItemOut(BaseModel):
    id: str
    issue: str
    basic_support: str
    food_advice: str
    caution: str


class MedicalGuideOut(BaseModel):
    title: str
    disclaimer: str
    helplines: list[EmergencyHelplineOut]
    red_flags: list[str]
    items: list[FoodIllnessGuideItemOut]


# --- Wallet Top-Ups (Add Balance) ---

TopupMethod = Literal["upi", "cash", "bank_transfer"]
TopupStatus = Literal["pending", "approved", "rejected", "cancelled"]


class WalletTopupCreateRequest(BaseModel):
    amount_paise: int = Field(ge=1000, le=1000000)  # ₹10.00 to ₹10,000.00
    payment_method: TopupMethod = "upi"
    reference_note: str | None = Field(default=None, max_length=160)

    @field_validator("reference_note")
    @classmethod
    def strip_ref(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class WalletTopupReviewRequest(BaseModel):
    decision: Literal["approve", "reject"]
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def require_reject_reason(self) -> WalletTopupReviewRequest:
        if self.decision == "reject" and (not self.reason or not self.reason.strip()):
            raise ValueError("A reason is required when rejecting a top-up request.")
        return self


class WalletTopupOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    student_code: str | None = None
    student_role: str | None = None
    amount_paise: int
    amount_rupees: str
    payment_method: str
    reference_note: str | None
    status: TopupStatus
    rejection_reason: str | None
    reviewed_by_label: str | None = None
    created_at: datetime
    reviewed_at: datetime | None
    balance_paise: int | None = None
    balance_rupees: str | None = None


# --- Today's Live Meal Headcount & Unresponsive Student Confirmations ---


NudgeChannel = Literal["message", "call"]


class TodayPrepSlotOut(BaseModel):
    meal_id: int
    meal_date: date
    meal_type: MealType
    menu_items: str
    starts_at: datetime
    ends_at: datetime
    cutoff_at: datetime
    is_locked: bool
    total_students: int
    confirmed_eating: int
    confirmed_skipped: int
    not_responded_count: int
    active_guest_passes: int
    used_guest_passes: int = 0
    plates_to_prepare: int
    estimated_plates_incl_default: int = 0
    cooking_formula_note: str = ""
    checked_in_count: int = 0
    pending_nudged_recently_count: int = 0
    unresponsive_ready_count: int = 0
    dietary_counts: dict[str, int] = Field(default_factory=dict)


class UnresponsiveStudentOut(BaseModel):
    id: int
    student_id: str | None = None
    name: str
    hostel_block: str | None
    room_no: str | None
    phone: str | None
    last_nudged_at: datetime | None
    last_nudge_channel: NudgeChannel | None
    cooldown_active: bool = False
    cooldown_seconds_left: int = 0


class MealNudgeRequest(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=200)
    channel: NudgeChannel = "message"


class MealNudgeDispatchOut(BaseModel):
    user_id: int
    name: str
    phone: str | None
    channel: NudgeChannel
    message_text: str
    tel_link: str | None
    sms_link: str | None
    whatsapp_link: str | None
    created_at: datetime


class MealNudgeResponse(BaseModel):
    meal_id: int
    channel: NudgeChannel
    sent_count: int
    skipped_cooldown_count: int
    skipped_responded_count: int
    dispatches: list[MealNudgeDispatchOut]


class MarkStudentResponseRequest(BaseModel):
    user_id: int = Field(gt=0)
    status: PreferenceStatus
    skip_reason: SkipReason | None = None
    skip_note: str | None = Field(default=None, max_length=300)


class MarkStudentResponseOut(PreferenceResponse):
    user_id: int
    prep_slot: TodayPrepSlotOut | None = None


# --- Admin/Manager Account Provisioning ---


class ProvisionUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=150)
    password: str = Field(min_length=6, max_length=72)
    role: StudentAccountRole = "student"
    hostel_block: str | None = Field(default=None, max_length=30)
    room_no: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=30)
    diet_preference: DietPreference | None = None
    initial_canteen_balance_paise: int = Field(default=0, ge=0, le=500000)

    @field_validator("student_id", "name")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_RE.match(normalized):
            raise ValueError("Invalid email address format.")
        return normalized

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_RE.match(cleaned):
            raise ValueError("Enter a valid phone number (7-25 digits/symbols).")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_pw_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes.")
        return value


class ManagerUpdateUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str | None = Field(default=None, min_length=2, max_length=40)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, min_length=3, max_length=150)
    role: StudentAccountRole | None = None
    canteen_frozen: bool | None = None
    hostel_block: str | None = Field(default=None, max_length=30)
    room_no: str | None = Field(default=None, max_length=20)
    phone: str | None = Field(default=None, max_length=30)
    diet_preference: DietPreference | None = None

    @field_validator("student_id")
    @classmethod
    def normalize_student_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if len(cleaned) < 2:
            raise ValueError("Student ID must be at least 2 characters.")
        return cleaned

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip().lower()
        if not EMAIL_RE.match(normalized):
            raise ValueError("Invalid email address format.")
        return normalized

    @field_validator("hostel_block", "room_no")
    @classmethod
    def strip_optional_location(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_RE.match(cleaned):
            raise ValueError("Enter a valid phone number (7-25 digits/symbols).")
        return cleaned


class ManagerResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    new_password: str = Field(min_length=6, max_length=72)
    confirm_new_password: str | None = Field(default=None, min_length=1, max_length=72)

    @field_validator("new_password")
    @classmethod
    def check_bcrypt_byte_length(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes.")
        return value

    @model_validator(mode="after")
    def match_confirmation(self) -> ManagerResetPasswordRequest:
        if self.confirm_new_password is not None and self.new_password != self.confirm_new_password:
            raise ValueError("Passwords do not match.")
        return self


class CsvImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    csv_text: str = Field(min_length=5, max_length=200000)


class CsvImportSkippedRow(BaseModel):
    row: int
    student_id: str = ""
    reason: str


class CsvImportResponse(BaseModel):
    created_count: int
    skipped_count: int
    created: list[UserOut]
    skipped: list[CsvImportSkippedRow]


class DeleteUserResponse(BaseModel):
    deleted_user_id: int
    email: str
    name: str
    message: str


# --- Day Scholar Canteen QR Pass & Shared Pass ---


CanteenPassStatus = Literal["active", "low_balance", "frozen", "empty"]
CanteenTxType = Literal["topup", "canteen_scan", "shared_scan", "refund"]
SharedPassStatus = Literal["active", "used", "expired", "revoked"]


class CanteenTransactionOut(BaseModel):
    id: int
    user_id: int
    student_name: str | None = None
    shared_pass_id: int | None
    share_code: str | None = None
    delta_paise: int
    delta_rupees: str
    previous_balance_paise: int | None = None
    balance_after_paise: int
    balance_after_rupees: str
    tx_type: CanteenTxType
    note: str | None
    actor_label: str | None = None
    created_at: datetime


class CanteenSharedPassOut(BaseModel):
    id: int
    owner_user_id: int
    share_code: str
    recipient_label: str | None
    max_amount_paise: int
    max_amount_rupees: str
    spent_paise: int
    spent_rupees: str
    remaining_paise: int
    remaining_rupees: str
    single_use: bool
    status: SharedPassStatus
    expires_at: datetime
    created_at: datetime
    used_at: datetime | None
    revoked_at: datetime | None


class CanteenPassOut(BaseModel):
    user_id: int
    student_id: str | None
    name: str
    email: str
    balance_paise: int
    balance_rupees: str
    is_frozen: bool
    pass_status: CanteenPassStatus
    qr_token: str
    pass_code: str = ""
    qr_version: int
    low_balance_threshold_paise: int
    shared_passes: list[CanteenSharedPassOut]
    transactions: list[CanteenTransactionOut]
    server_now: datetime


class CanteenTopupRequest(BaseModel):
    amount_paise: int = Field(ge=100, le=500000)
    note: str | None = Field(default=None, max_length=160)


class CanteenFreezeRequest(BaseModel):
    frozen: bool


class CanteenShareCreateRequest(BaseModel):
    recipient_label: str | None = Field(default=None, max_length=100)
    max_amount_paise: int = Field(ge=100, le=500000)
    expires_in_minutes: int = Field(ge=5, le=1440)
    single_use: bool = True


class CanteenRedeemRequest(BaseModel):
    code: str = Field(min_length=4, max_length=2048)
    amount_paise: int = Field(ge=100, le=500000)
    note: str | None = Field(default=None, max_length=200)


class CanteenRedeemOut(BaseModel):
    tx_id: int
    owner_user_id: int
    owner_name: str
    owner_student_id: str | None
    amount_paise: int
    amount_rupees: str
    balance_after_paise: int
    balance_after_rupees: str
    tx_type: CanteenTxType
    shared_pass_code: str | None = None
    shared_pass_status: SharedPassStatus | None = None
    code_rotated: bool = False
    bill_updated: bool = False
    message: str
    created_at: datetime
