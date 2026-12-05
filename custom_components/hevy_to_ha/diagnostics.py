"""Diagnostics for Hevy to HA (API key redacted)."""

from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import CONF_API_KEY


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    coordinator = entry.runtime_data
    data = coordinator.data or {}
    return {
        "entry": async_redact_data(entry.as_dict(), {CONF_API_KEY, "unique_id", "title"}),
        "sync": data.get("sync"),
        "workouts_stored": len(coordinator.workouts),
        "first_workout_date": data.get("first_workout_date"),
        "exercise_count": len(data.get("exercises", {})),
        "body_measurements": (data.get("body") or {}).get("count"),
        "units": data.get("units"),
    }
