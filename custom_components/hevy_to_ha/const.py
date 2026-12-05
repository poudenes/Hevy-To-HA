"""Constants for Hevy to HA."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "hevy_to_ha"
NAME: Final = "Hevy"
VERSION: Final = "2.2.0"

API_BASE_URL: Final = "https://api.hevyapp.com/v1"
API_TIMEOUT: Final = 30
API_PAGE_SIZE: Final = 10
API_TEMPLATE_PAGE_SIZE: Final = 100
API_MAX_PAGES: Final = 1000  # safety cap (10,000 workouts)

CONF_API_KEY: Final = "api_key"
CONF_USE_EXISTING_KEY: Final = "use_existing_key"
CONF_UNIT_SYSTEM: Final = "unit_system"
CONF_SCAN_INTERVAL: Final = "scan_interval"
CONF_STATISTICS: Final = "statistics"
# Suffix for this account's statistic IDs ("" for the first account, so its IDs never change).
CONF_STATS_SUFFIX: Final = "statistics_suffix"

UNIT_METRIC: Final = "metric"
UNIT_IMPERIAL: Final = "imperial"

DEFAULT_SCAN_INTERVAL: Final = 15  # minutes
DEFAULT_STATISTICS: Final = True

# How often slow-changing catalogues are refreshed.
TEMPLATES_REFRESH_HOURS: Final = 24
ROUTINES_REFRESH_HOURS: Final = 6
BODY_REFRESH_HOURS: Final = 6

# The legacy integration this one replaces (used to offer its API key).
LEGACY_DOMAIN: Final = "hevy"

STORAGE_VERSION: Final = 1

FRONTEND_URL_BASE: Final = f"/{DOMAIN}"
FRONTEND_CARDS_FILE: Final = "hevy-cards.js"

BODY_MEASUREMENT_FIELDS: Final[dict[str, tuple[str, str, str]]] = {
    # api field: (key, name, kind)
    "weight_kg": ("body_weight", "Body weight", "weight"),
    "lean_mass_kg": ("lean_body_mass", "Lean body mass", "weight"),
    "fat_percent": ("body_fat", "Body fat", "percent"),
    "neck_cm": ("neck", "Neck", "length"),
    "shoulder_cm": ("shoulder", "Shoulder", "length"),
    "chest_cm": ("chest", "Chest", "length"),
    "left_bicep_cm": ("left_bicep", "Left bicep", "length"),
    "right_bicep_cm": ("right_bicep", "Right bicep", "length"),
    "left_forearm_cm": ("left_forearm", "Left forearm", "length"),
    "right_forearm_cm": ("right_forearm", "Right forearm", "length"),
    "abdomen": ("abdomen", "Abdomen", "length"),
    "waist": ("waist", "Waist", "length"),
    "hips": ("hips", "Hips", "length"),
    "left_thigh": ("left_thigh", "Left thigh", "length"),
    "right_thigh": ("right_thigh", "Right thigh", "length"),
    "left_calf": ("left_calf", "Left calf", "length"),
    "right_calf": ("right_calf", "Right calf", "length"),
}
