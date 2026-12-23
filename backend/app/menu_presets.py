"""Canonical Odisha + Gen Z fusion menu presets (Regular, Exam Week, Festive / Campus Special)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class PresetSlot:
    menu_items: str
    dietary_options: str
    is_poll_slot: bool = False
    default_poll_title: str | None = None
    default_poll_options: tuple[tuple[str, str], ...] = ()  # (label, diet_tag)


# Weekday index: 0=Monday .. 6=Sunday
REGULAR_WEEKLY_MENU: dict[int, dict[str, PresetSlot]] = {
    0: {  # Monday
        "breakfast": PresetSlot(
            "Chuda Upma with Roasted Peanuts + Paneer Bhurji / Boiled Eggs",
            "Veg / Egg",
        ),
        "lunch": PresetSlot(
            "Steamed Rice, Dalma, Seasonal Bhaja, Curd & Salad",
            "Veg",
        ),
        "snacks": PresetSlot(
            "Mudhi Mixture / Jhalmuri with Sprouts & Chana + Masala Chai",
            "Veg",
        ),
        "dinner": PresetSlot(
            "Phulka, Palak Paneer / Tadka Dal & Salad",
            "Veg",
        ),
    },
    1: {  # Tuesday
        "breakfast": PresetSlot(
            "Chakuli Pitha + Dalma / Ghuguni",
            "Veg",
        ),
        "lunch": PresetSlot(
            "Rajma Masala, Jeera Rice, Cucumber Raita & Kachumber",
            "Veg",
        ),
        "snacks": PresetSlot(
            "Sweet Corn & Roasted Peanut Chaat + Ginger Tea",
            "Veg",
        ),
        "dinner": PresetSlot(
            "Whole-Wheat Paneer / Egg Bhurji Kathi Roll + Mint Dip",
            "Veg / Egg",
        ),
    },
    2: {  # Wednesday
        "breakfast": PresetSlot(
            "Masala Oats with Sprouts & Peanuts + Banana",
            "Veg",
        ),
        "lunch": PresetSlot(
            "Soya Chunks Pulao, Thick Yellow Dal, Raita & Salad",
            "Veg",
        ),
        "snacks": PresetSlot(
            "Grilled Paneer Sandwich",
            "Veg",
            is_poll_slot=True,
            default_poll_title="Wednesday Evening Snacks — Student's Choice",
            default_poll_options=(
                ("Grilled Paneer Sandwich", "veg"),
                ("Light Bara & Ghuguni", "veg"),
                ("Peri-Peri Makhana Bowl", "veg"),
            ),
        ),
        "dinner": PresetSlot(
            "Moong Dal Khichdi, Curd & Roasted Papad",
            "Veg",
        ),
    },
    3: {  # Thursday
        "breakfast": PresetSlot(
            "Moong Dal Chilla + Mint Chutney & Curd",
            "Veg",
        ),
        "lunch": PresetSlot(
            "Steamed Rice, Dal, Santula + Paneer Masala / Egg Curry",
            "Veg / Egg",
        ),
        "snacks": PresetSlot(
            "Sattu Masala Cooler + Roasted Makhana",
            "Veg",
        ),
        "dinner": PresetSlot(
            "Phulka, Soya Keema / Aloo Matar & Light Kheer",
            "Veg",
        ),
    },
    4: {  # Friday
        "breakfast": PresetSlot(
            "Poha with Sprouts & Peanuts + Paneer Cubes / Boiled Eggs",
            "Veg / Egg",
        ),
        "lunch": PresetSlot(
            "Dahi Pakhala, Aloo Bharta, Badi Chura & Roasted Veg",
            "Veg",
        ),
        "snacks": PresetSlot(
            "Veg Cutlet / Bread Omelette + Tea / Cold Coffee",
            "Veg / Egg",
        ),
        "dinner": PresetSlot(
            "Light Veg Pulao / Chicken Pulao + Cucumber Raita",
            "Veg / Non-Veg",
        ),
    },
    5: {  # Saturday
        "breakfast": PresetSlot(
            "Whole-Wheat Aloo / Paneer Paratha + Thick Curd & Pickle",
            "Veg",
        ),
        "lunch": PresetSlot(
            "Chole Bowl, Jeera Rice, 2 Phulka, Boondi Raita & Salad",
            "Veg",
        ),
        "snacks": PresetSlot(
            "Sprouts & Chana Bhel + Light Mint Cooler",
            "Veg",
        ),
        "dinner": PresetSlot(
            "Phulka, Tadka Dal, Mix Veg Sabzi & Buttermilk",
            "Veg",
        ),
    },
    6: {  # Sunday
        "breakfast": PresetSlot(
            "Idli, Sambar, Coconut Chutney & Milk / Coffee",
            "Veg",
        ),
        "lunch": PresetSlot(
            "Steamed Rice, Dal + Mushroom/Paneer Masala or Fish/Chicken Curry + Salad",
            "Veg / Non-Veg",
        ),
        "snacks": PresetSlot(
            "Grilled Corn-Spinach Sandwich + Low-Sugar Cold Coffee",
            "Veg",
        ),
        "dinner": PresetSlot(
            "Veg Biryani + Raita",
            "Veg / Non-Veg",
            is_poll_slot=True,
            default_poll_title="Sunday Special Dinner — Student's Choice",
            default_poll_options=(
                ("Veg Biryani + Raita", "veg"),
                ("Paneer Butter Masala + Phulka", "veg"),
                ("Light Chole Bhature · Optional Chicken Add-on", "veg_non_veg"),
            ),
        ),
    },
}

EXAM_WEEK_MENU: dict[str, PresetSlot] = {
    "breakfast": PresetSlot(
        "Overnight Dahi Oats with Banana/Dates, Moong Dal Chilla or Boiled Eggs + Whole-Wheat Toast & Warm Milk",
        "Veg / Egg",
    ),
    "lunch": PresetSlot(
        "Light Rice + Yellow Dal + Santula / Palak Paneer + Fresh Salad & Buttermilk",
        "Veg",
    ),
    "snacks": PresetSlot(
        "Roasted Chana/Peanuts/Makhana, Sattu Lemon Cooler or Banana + Peanut Butter",
        "Veg",
    ),
    "dinner": PresetSlot(
        "Moong Dal Khichdi + Curd, Clear Veg/Chicken Soup + Soft Phulkas & Light Sabzi",
        "Veg / Non-Veg",
    ),
}

FESTIVE_SPECIAL_MENU: dict[str, PresetSlot] = {
    "breakfast": PresetSlot(
        "Pitha Platter (Chakuli / Kakara) + Light Ghuguni + Filter Coffee / Milk",
        "Veg",
    ),
    "lunch": PresetSlot(
        "Veg Pulao + Paneer Butter Masala + Dal Fry + Salad & Sweet Curd (Separate Chicken/Egg Counter)",
        "Veg / Non-Veg",
    ),
    "snacks": PresetSlot(
        "Baked Veg Puff + Roasted Dry-Fruit Chivda + Saffron Milk / Iced Tea",
        "Veg",
    ),
    "dinner": PresetSlot(
        "Hyderabadi Veg Biryani + Mirchi ka Salan + Chenna Poda / Kheer (Optional Chicken/Egg Special Counter)",
        "Veg / Non-Veg",
        is_poll_slot=True,
        default_poll_title="Festive Special Dinner — Student's Choice",
        default_poll_options=(
            ("Hyderabadi Veg Biryani + Mirchi ka Salan + Chenna Poda", "veg"),
            ("Kashmiri Pulao + Paneer Lababdar + Kheer", "veg"),
            ("Jeera Pulao + Mushroom Masala · Optional Chicken Curry Counter", "veg_non_veg"),
        ),
    ),
}


def get_preset_slot(meal_date: date, meal_type: str, mode: str = "normal") -> PresetSlot:
    """Return canonical preset meal slot for a date, meal_type, and menu mode."""
    if mode == "exam_week":
        return EXAM_WEEK_MENU[meal_type]
    if mode in ("festive_special", "campus_special", "holiday"):
        return FESTIVE_SPECIAL_MENU[meal_type]
    return REGULAR_WEEKLY_MENU[meal_date.weekday()][meal_type]


_WEEKDAY_NAMES: tuple[str, ...] = (
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
)


def _serialize_slot(slot: PresetSlot) -> dict[str, object]:
    return {
        "menu_items": slot.menu_items,
        "dietary_options": slot.dietary_options,
        "is_poll_slot": bool(slot.is_poll_slot),
        "default_poll_title": slot.default_poll_title,
        "default_poll_options": [
            {"label": label, "diet_tag": diet_tag}
            for label, diet_tag in slot.default_poll_options
        ],
    }


def get_weekly_routine_payload() -> dict[str, object]:
    """Return canonical Mon-Sun routine alongside Exam Week and Festive Special presets."""
    slot_order = ("breakfast", "lunch", "snacks", "dinner")
    return {
        "regular": [
            {
                "weekday": wd,
                "day_name": _WEEKDAY_NAMES[wd],
                "slots": {mt: _serialize_slot(REGULAR_WEEKLY_MENU[wd][mt]) for mt in slot_order},
            }
            for wd in range(7)
        ],
        "exam_week": {mt: _serialize_slot(EXAM_WEEK_MENU[mt]) for mt in slot_order},
        "festive_special": {mt: _serialize_slot(FESTIVE_SPECIAL_MENU[mt]) for mt in slot_order},
    }
