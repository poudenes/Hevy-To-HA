"""Services (actions) for Hevy to HA: query the history and log workouts."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
import logging
from typing import TYPE_CHECKING, Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util

from . import workout_session as ws
from .api import HevyApiError
from .const import DOMAIN
from .processing import (
    KG_TO_LBS,
    M_TO_KM,
    M_TO_MI,
    Units,
    exercise_summary,
    parse_dt,
    workout_duration_minutes,
    workout_volume_kg,
)

if TYPE_CHECKING:
    from .coordinator import HevyCoordinator

_LOGGER = logging.getLogger(__name__)

SERVICE_GET_WORKOUT_HISTORY = "get_workout_history"
SERVICE_GET_EXERCISE_CATALOG = "get_exercise_catalog"
SERVICE_GET_ROUTINES = "get_routines"
SERVICE_LOG_WORKOUT = "log_workout"
SERVICE_START_WORKOUT = "start_workout"
SERVICE_UPDATE_SET = "update_set"
SERVICE_COMPLETE_SET = "complete_set"
SERVICE_UNCOMPLETE_SET = "uncomplete_set"
SERVICE_SELECT_SET = "select_set"
SERVICE_ADD_SET = "add_set"
SERVICE_REMOVE_SET = "remove_set"
SERVICE_ADJUST_REST = "adjust_rest"
SERVICE_SKIP_REST = "skip_rest"
SERVICE_FINISH_WORKOUT = "finish_workout"
SERVICE_CANCEL_WORKOUT = "cancel_workout"
SERVICE_REFRESH_ROUTINES = "refresh_routines"

ATTR_CONFIG_ENTRY_ID = "config_entry_id"
SET_TYPES = ["warmup", "normal", "failure", "dropset"]
RPE_VALUES = [6.0, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0]
MEASUREMENT_FIELDS = ("weight", "reps", "duration_seconds", "distance")
MAX_HISTORY_DAYS = 3650
MAX_NAME_SUGGESTIONS = 3


def _set_has_measurement(value: dict[str, Any]) -> dict[str, Any]:
    if not any(value.get(field) is not None for field in MEASUREMENT_FIELDS):
        raise vol.Invalid("Each set needs at least one of weight, reps, duration_seconds or distance")
    return value


def _exercise_has_reference(value: dict[str, Any]) -> dict[str, Any]:
    if not value.get("name") and not value.get("exercise_template_id"):
        raise vol.Invalid("Each exercise needs a name or an exercise_template_id")
    return value


def _times_are_ordered(value: dict[str, Any]) -> dict[str, Any]:
    start, end = value.get("start_time"), value.get("end_time")
    if start and end and dt_util.as_utc(start) > dt_util.as_utc(end):
        raise vol.Invalid("start_time must be before end_time")
    return value


ENTRY_SCHEMA = {vol.Optional(ATTR_CONFIG_ENTRY_ID): cv.string}

HISTORY_SCHEMA = vol.Schema(
    {**ENTRY_SCHEMA, vol.Optional("days", default=30): vol.All(vol.Coerce(int), vol.Range(min=1, max=MAX_HISTORY_DAYS))}
)

ENTRY_ONLY_SCHEMA = vol.Schema(ENTRY_SCHEMA)

SET_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("type", default="normal"): vol.In(SET_TYPES),
            vol.Optional("weight"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0))),
            vol.Optional("reps"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
            vol.Optional("duration_seconds"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
            vol.Optional("distance"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0))),
            vol.Optional("rpe"): vol.Any(None, vol.All(vol.Coerce(float), vol.In(RPE_VALUES))),
        },
        extra=vol.REMOVE_EXTRA,  # e.g. weight_unit from get_workout_history output
    ),
    _set_has_measurement,
)

EXERCISE_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("name"): cv.string,
            vol.Optional("exercise_template_id"): cv.string,
            vol.Optional("notes"): vol.Any(None, cv.string),
            vol.Optional("superset_id"): vol.Any(None, vol.Coerce(int)),
            vol.Required("sets"): vol.All(cv.ensure_list, vol.Length(min=1), [SET_SCHEMA]),
        },
        extra=vol.REMOVE_EXTRA,
    ),
    _exercise_has_reference,
)

LOG_WORKOUT_SCHEMA = vol.All(
    vol.Schema(
        {
            **ENTRY_SCHEMA,
            vol.Required("title"): vol.All(cv.string, vol.Length(min=1)),
            vol.Required("exercises"): vol.All(cv.ensure_list, vol.Length(min=1), [EXERCISE_SCHEMA]),
            vol.Optional("start_time"): cv.datetime,
            vol.Optional("end_time"): cv.datetime,
            vol.Optional("duration_minutes"): vol.All(vol.Coerce(int), vol.Range(min=1, max=1440)),
            vol.Optional("description"): cv.string,
            vol.Optional("routine_id"): cv.string,
            vol.Optional("is_private", default=False): cv.boolean,
        }
    ),
    _times_are_ordered,
)


INDEX = vol.All(vol.Coerce(int), vol.Range(min=0))
SET_VALUES = {
    vol.Optional("type"): vol.In(SET_TYPES),
    vol.Optional("weight"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0))),
    vol.Optional("reps"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
    vol.Optional("duration_seconds"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
    vol.Optional("distance"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0))),
    vol.Optional("rpe"): vol.Any(None, vol.All(vol.Coerce(float), vol.In(RPE_VALUES))),
}
START_SCHEMA = vol.Schema(
    {
        **ENTRY_SCHEMA,
        vol.Required("routine_id"): cv.string,
        vol.Optional("test_mode", default=False): cv.boolean,
        vol.Optional("replace", default=False): cv.boolean,
    }
)
SET_REF_SCHEMA = vol.Schema({**ENTRY_SCHEMA, vol.Required("exercise"): INDEX, vol.Required("set"): INDEX})
UPDATE_SET_SCHEMA = vol.Schema({**ENTRY_SCHEMA, vol.Required("exercise"): INDEX, vol.Required("set"): INDEX, **SET_VALUES})
def _both_or_neither(value: dict[str, Any]) -> dict[str, Any]:
    if ("exercise" in value) != ("set" in value):
        raise vol.Invalid("Give both exercise and set, or neither to complete the current set")
    return value


COMPLETE_SET_SCHEMA = vol.All(
    vol.Schema({**ENTRY_SCHEMA, vol.Optional("exercise"): INDEX, vol.Optional("set"): INDEX, **SET_VALUES}),
    _both_or_neither,
)
EXERCISE_REF_SCHEMA = vol.Schema({**ENTRY_SCHEMA, vol.Required("exercise"): INDEX})
ADJUST_REST_SCHEMA = vol.Schema(
    {**ENTRY_SCHEMA, vol.Required("seconds"): vol.All(vol.Coerce(int), vol.Range(min=-3600, max=3600))}
)


# ------------------------------------------------------------- helpers


def _get_coordinator(hass: HomeAssistant, call: ServiceCall) -> HevyCoordinator:
    """The coordinator of the requested entry, or of the only loaded one."""
    entry_id = call.data.get(ATTR_CONFIG_ENTRY_ID)
    if entry_id:
        entry = hass.config_entries.async_get_entry(entry_id)
        if entry is None or entry.domain != DOMAIN:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="entry_not_found", translation_placeholders={"entry_id": entry_id}
            )
        if entry.state is not ConfigEntryState.LOADED:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="entry_not_loaded", translation_placeholders={"title": entry.title}
            )
        return entry.runtime_data
    loaded = [e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED]
    if not loaded:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_entries")
    if len(loaded) > 1:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="entry_required")
    return loaded[0].runtime_data


def _to_kg(units: Units, weight: float | None) -> float | None:
    if weight is None:
        return None
    return round(weight if units.metric else weight / KG_TO_LBS, 2)


def _to_meters(units: Units, distance: float | None) -> int | None:
    if distance is None:
        return None
    return round(distance / (M_TO_KM if units.metric else M_TO_MI))


def _resolve_template_id(templates: dict[str, dict[str, Any]], exercise: dict[str, Any]) -> str:
    """Map an exercise (by template id or name) to a Hevy exercise template id."""
    template_id = exercise.get("exercise_template_id")
    if template_id:
        if templates and template_id not in templates:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="unknown_template_id", translation_placeholders={"id": template_id}
            )
        return template_id

    name = exercise["name"].strip()
    lowered = name.lower()
    for tid, template in templates.items():
        if template.get("title") == name:
            return tid
    for tid, template in templates.items():
        if (template.get("title") or "").lower() == lowered:
            return tid

    suggestions = sorted(t["title"] for t in templates.values() if t.get("title") and lowered in t["title"].lower())
    if suggestions:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="unknown_exercise_suggest",
            translation_placeholders={"name": name, "suggestions": ", ".join(suggestions[:MAX_NAME_SUGGESTIONS])},
        )
    raise ServiceValidationError(
        translation_domain=DOMAIN, translation_key="unknown_exercise", translation_placeholders={"name": name}
    )


def _history_response(coordinator: HevyCoordinator, days: int) -> dict[str, Any]:
    units = coordinator.units
    templates = coordinator.templates
    now = dt_util.now()
    workouts = coordinator.workouts_between(now - timedelta(days=days), now + timedelta(days=1))

    out: list[dict[str, Any]] = []
    total_volume = total_minutes = 0.0
    workout_days: list[str] = []
    for w in workouts:
        start = parse_dt(w["start_time"])
        day = dt_util.as_local(start).date().isoformat() if start else None
        if day and day not in workout_days:
            workout_days.append(day)
        minutes = workout_duration_minutes(w)
        total_minutes += minutes or 0
        volume_kg = workout_volume_kg(w)
        total_volume += volume_kg

        muscle_groups: list[str] = []
        exercises = []
        for ex in w["exercises"]:
            summary = exercise_summary(ex, units)
            group = templates.get(ex.get("template_id") or "", {}).get("muscle_group")
            summary["muscle_group"] = group
            if group and group not in muscle_groups:
                muscle_groups.append(group)
            exercises.append(summary)

        out.append(
            {
                "id": w["id"],
                "title": w["title"],
                "description": w.get("description") or None,
                "start_time": w["start_time"],
                "end_time": w.get("end_time"),
                "duration_minutes": minutes,
                "total_volume": units.weight(volume_kg, 1),
                "routine_id": w.get("routine_id"),
                "muscle_groups": muscle_groups,
                "exercises": exercises,
            }
        )

    count = len(out)
    return {
        "summary": {
            "days": days,
            "total_workouts": count,
            "total_volume": units.weight(total_volume, 1),
            "weight_unit": units.weight_unit,
            "distance_unit": units.distance_unit,
            "workout_days": workout_days,
            "avg_duration_minutes": round(total_minutes / count, 1) if count else 0,
            "avg_volume_per_workout": units.weight(total_volume / count, 1) if count else 0,
        },
        "workouts": out,
    }


def _routine_response(raw: dict[str, Any], units: Units) -> dict[str, Any]:
    exercises = []
    for ex in raw.get("exercises") or []:
        if not isinstance(ex, dict):
            continue
        sets = []
        for s in ex.get("sets") or []:
            if not isinstance(s, dict):
                continue
            item: dict[str, Any] = {"type": s.get("type") or "normal"}
            for key, value in (
                ("weight", units.weight(s.get("weight_kg"))),
                ("reps", s.get("reps")),
                ("duration_seconds", s.get("duration_seconds")),
                ("distance", units.distance(s.get("distance_meters"))),
            ):
                if value is not None:
                    item[key] = value
            sets.append(item)
        exercises.append(
            {
                "name": ex.get("title"),
                "exercise_template_id": ex.get("exercise_template_id"),
                "notes": ex.get("notes") or None,
                "superset_id": ex.get("superset_id"),
                "sets": sets,
            }
        )
    return {
        "id": raw.get("id"),
        "title": raw.get("title"),
        "folder_id": raw.get("folder_id"),
        "notes": raw.get("notes") or None,
        "exercises": exercises,
    }


# ------------------------------------------------------------- services


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Register the Hevy actions (once, for all config entries)."""

    async def get_workout_history(call: ServiceCall) -> ServiceResponse:
        return _history_response(_get_coordinator(hass, call), call.data["days"])

    async def get_exercise_catalog(call: ServiceCall) -> ServiceResponse:
        coordinator = _get_coordinator(hass, call)
        try:
            await coordinator.async_ensure_templates()
        except HevyApiError as err:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="api_error", translation_placeholders={"error": str(err)}
            ) from err
        exercises = [
            {
                "id": tid,
                "title": t.get("title"),
                "muscle_group": t.get("muscle_group"),
                "secondary_muscle_groups": t.get("secondary_muscle_groups", []),
                "equipment": t.get("equipment"),
                "type": t.get("type"),
                "is_custom": t.get("is_custom", False),
            }
            for tid, t in coordinator.templates.items()
        ]
        exercises.sort(key=lambda e: (e["title"] or "").lower())
        return {"count": len(exercises), "exercises": exercises}

    async def get_routines(call: ServiceCall) -> ServiceResponse:
        coordinator = _get_coordinator(hass, call)
        try:
            raw = await coordinator.client.get_routines()
        except HevyApiError as err:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="api_error", translation_placeholders={"error": str(err)}
            ) from err
        routines = [_routine_response(r, coordinator.units) for r in raw]
        return {
            "count": len(routines),
            "weight_unit": coordinator.units.weight_unit,
            "distance_unit": coordinator.units.distance_unit,
            "routines": routines,
        }

    async def log_workout(call: ServiceCall) -> ServiceResponse:
        coordinator = _get_coordinator(hass, call)
        units = coordinator.units
        if any(not ex.get("exercise_template_id") for ex in call.data["exercises"]):
            try:
                await coordinator.async_ensure_templates()
            except HevyApiError as err:
                raise HomeAssistantError(
                    translation_domain=DOMAIN, translation_key="api_error", translation_placeholders={"error": str(err)}
                ) from err
        templates = coordinator.templates

        exercises = []
        for ex in call.data["exercises"]:
            exercises.append(
                {
                    "exercise_template_id": _resolve_template_id(templates, ex),
                    "superset_id": ex.get("superset_id"),
                    "notes": ex.get("notes"),
                    "sets": [
                        {
                            "type": s["type"],
                            "weight_kg": _to_kg(units, s.get("weight")),
                            "reps": s.get("reps"),
                            "distance_meters": _to_meters(units, s.get("distance")),
                            "duration_seconds": s.get("duration_seconds"),
                            "rpe": s.get("rpe"),
                        }
                        for s in ex["sets"]
                    ],
                }
            )

        end = call.data.get("end_time")
        start = call.data.get("start_time")
        minutes = call.data.get("duration_minutes")
        if end is None:
            end = start + timedelta(minutes=minutes) if start and minutes else dt_util.now()
        if start is None:
            start = end - timedelta(minutes=minutes) if minutes else end
        start, end = dt_util.as_local(start), dt_util.as_local(end)

        workout: dict[str, Any] = {
            "title": call.data["title"],
            "description": call.data.get("description") or "",
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "is_private": call.data["is_private"],
            "exercises": exercises,
        }
        if call.data.get("routine_id"):
            workout["routine_id"] = call.data["routine_id"]

        try:
            created = await coordinator.client.create_workout(workout)
        except HevyApiError as err:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="log_failed", translation_placeholders={"error": str(err)}
            ) from err

        _LOGGER.info("Hevy: logged workout %s (%s)", created.get("id"), call.data["title"])
        coordinator.add_workout(created)
        await coordinator.async_request_refresh()
        return {
            "workout_id": created.get("id"),
            "title": created.get("title", call.data["title"]),
            "start_time": created.get("start_time", workout["start_time"]),
            "end_time": created.get("end_time", workout["end_time"]),
        }

    # ---------------------------------------------------- live workout

    def _session_error(err: ws.SessionError) -> HomeAssistantError:
        key = err.args[0] if err.args else "session_error"
        detail = err.args[1] if len(err.args) > 1 else ""
        if key in ("api_error", "log_failed"):
            return HomeAssistantError(
                translation_domain=DOMAIN, translation_key=key, translation_placeholders={"error": detail}
            )
        return ServiceValidationError(translation_domain=DOMAIN, translation_key=f"session_{key}")

    def _values(data: dict[str, Any]) -> dict[str, Any]:
        return {k: data[k] for k in ws.EDITABLE if k in data}

    async def start_workout(call: ServiceCall) -> ServiceResponse:
        manager = _get_coordinator(hass, call).session
        try:
            session = await manager.async_start(call.data["routine_id"], call.data["test_mode"], call.data["replace"])
        except ws.SessionError as err:
            raise _session_error(err) from err
        return {"title": session["title"], "exercises": len(session["exercises"]), "test_mode": session["test_mode"]}

    async def refresh_routines(call: ServiceCall) -> None:
        coordinator = _get_coordinator(hass, call)
        try:
            await coordinator.async_refresh_routines()
        except HevyApiError as err:
            raise HomeAssistantError(
                translation_domain=DOMAIN, translation_key="api_error", translation_placeholders={"error": str(err)}
            ) from err
        coordinator.session._changed()  # refresh the routine list on the Active workout sensor

    async def finish_workout(call: ServiceCall) -> ServiceResponse:
        manager = _get_coordinator(hass, call).session
        try:
            return await manager.async_finish()
        except ws.SessionError as err:
            raise _session_error(err) from err

    def _sync(action: Callable[[Any, dict[str, Any]], Any]) -> Callable[[ServiceCall], Any]:
        async def handler(call: ServiceCall) -> None:
            manager = _get_coordinator(hass, call).session
            try:
                action(manager, call.data)
            except ws.SessionError as err:
                raise _session_error(err) from err

        return handler

    session_services = (
        (SERVICE_UPDATE_SET, lambda m, d: m.update_set(d["exercise"], d["set"], _values(d)), UPDATE_SET_SCHEMA),
        (SERVICE_COMPLETE_SET, lambda m, d: m.complete_set(d.get("exercise"), d.get("set"), _values(d)), COMPLETE_SET_SCHEMA),
        (SERVICE_UNCOMPLETE_SET, lambda m, d: m.uncomplete_set(d["exercise"], d["set"]), SET_REF_SCHEMA),
        (SERVICE_SELECT_SET, lambda m, d: m.set_current(d["exercise"], d["set"]), SET_REF_SCHEMA),
        (SERVICE_ADD_SET, lambda m, d: m.add_set(d["exercise"]), EXERCISE_REF_SCHEMA),
        (SERVICE_REMOVE_SET, lambda m, d: m.remove_set(d["exercise"], d["set"]), SET_REF_SCHEMA),
        (SERVICE_ADJUST_REST, lambda m, d: m.adjust_rest(d["seconds"]), ADJUST_REST_SCHEMA),
        (SERVICE_SKIP_REST, lambda m, d: m.skip_rest(), ENTRY_ONLY_SCHEMA),
        (SERVICE_CANCEL_WORKOUT, lambda m, d: m.cancel(), ENTRY_ONLY_SCHEMA),
    )
    hass.services.async_register(DOMAIN, SERVICE_REFRESH_ROUTINES, refresh_routines, schema=ENTRY_ONLY_SCHEMA)
    for name, action, schema in session_services:
        hass.services.async_register(DOMAIN, name, _sync(action), schema=schema)

    for name, handler, schema, response in (
        (SERVICE_GET_WORKOUT_HISTORY, get_workout_history, HISTORY_SCHEMA, SupportsResponse.ONLY),
        (SERVICE_GET_EXERCISE_CATALOG, get_exercise_catalog, ENTRY_ONLY_SCHEMA, SupportsResponse.ONLY),
        (SERVICE_GET_ROUTINES, get_routines, ENTRY_ONLY_SCHEMA, SupportsResponse.ONLY),
        (SERVICE_LOG_WORKOUT, log_workout, LOG_WORKOUT_SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_START_WORKOUT, start_workout, START_SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_FINISH_WORKOUT, finish_workout, ENTRY_ONLY_SCHEMA, SupportsResponse.OPTIONAL),
    ):
        hass.services.async_register(DOMAIN, name, handler, schema=schema, supports_response=response)
