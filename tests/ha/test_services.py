"""Tests for the Hevy to HA actions (services), with a mocked Hevy API."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from freezegun.api import FrozenDateTimeFactory  # noqa: E402
from homeassistant.core import HomeAssistant  # noqa: E402
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402
import voluptuous as vol  # noqa: E402

from custom_components.hevy_to_ha.api import HevyApiError  # noqa: E402
from custom_components.hevy_to_ha.const import (  # noqa: E402
    CONF_API_KEY,
    CONF_SCAN_INTERVAL,
    CONF_STATISTICS,
    CONF_UNIT_SYSTEM,
    DOMAIN,
)

from ..helpers import _set, workout  # noqa: E402

NOW = datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)
ROUTINES_FULL = [
    {
        "id": "R_A",
        "title": "Push",
        "folder_id": None,
        "exercises": [
            {"title": "Bench Press (Barbell)", "exercise_template_id": "T_BENCH", "superset_id": None, "notes": "",
             "sets": [{"type": "warmup", "weight_kg": 40, "reps": 10}, {"type": "normal", "weight_kg": 100, "reps": 5}]},
            {"title": "Running", "exercise_template_id": "T_RUN", "sets": [{"type": "normal", "distance_meters": 5000}]},
        ],
    }
]


def _options(units: str = "metric") -> dict:
    return {CONF_UNIT_SYSTEM: units, CONF_SCAN_INTERVAL: 15, CONF_STATISTICS: False}


async def _setup(hass: HomeAssistant, units: str = "metric", unique_id: str = "user-1") -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_API_KEY: "key"}, options=_options(units), unique_id=unique_id)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _call(hass: HomeAssistant, service: str, data: dict | None = None, response: bool = True):
    return await hass.services.async_call(DOMAIN, service, data or {}, blocking=True, return_response=response)


@pytest.fixture(autouse=True)
def _frozen(freezer: FrozenDateTimeFactory) -> None:
    freezer.move_to(NOW)


@pytest.fixture
def create_workout():
    mock = AsyncMock()
    with patch("custom_components.hevy_to_ha.api.HevyApiClient.create_workout", mock):
        yield mock


# ------------------------------------------------------------ registration


async def test_services_registered(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    for name in ("get_workout_history", "get_exercise_catalog", "get_routines", "log_workout"):
        assert hass.services.has_service(DOMAIN, name)


async def test_no_entry_loaded(hass: HomeAssistant, mock_api) -> None:
    entry = await _setup(hass)
    await hass.config_entries.async_unload(entry.entry_id)
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "get_exercise_catalog")
    assert err.value.translation_key == "no_entries"


async def test_unknown_entry_id(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "get_exercise_catalog", {"config_entry_id": "nope"})
    assert err.value.translation_key == "entry_not_found"


async def test_multiple_entries_need_an_id(hass: HomeAssistant, mock_api) -> None:
    first = await _setup(hass)
    await _setup(hass, unique_id="user-2")
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "get_exercise_catalog")
    assert err.value.translation_key == "entry_required"
    result = await _call(hass, "get_exercise_catalog", {"config_entry_id": first.entry_id})
    assert result["count"] == 4


# ------------------------------------------------------------ queries


async def test_get_workout_history(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    result = await _call(hass, "get_workout_history", {"days": 7})
    summary = result["summary"]
    # Synthetic history: a workout every 3 days, the newest 2 days ago -> days 2 and 5 fall inside 7 days.
    assert summary["total_workouts"] == 2
    assert summary["weight_unit"] == "kg"
    assert len(summary["workout_days"]) == 2

    newest = result["workouts"][0]
    assert newest["id"] == "w0" and newest["title"] == "Push"
    assert newest["duration_minutes"] == 60
    assert newest["muscle_groups"] == ["chest", "upper_back"]
    bench = newest["exercises"][0]
    assert bench["name"] == "Bench Press (Barbell)"
    assert bench["exercise_template_id"] == "T_BENCH"
    assert bench["muscle_group"] == "chest"
    assert [s["type"] for s in bench["sets"]] == ["warmup", "normal", "normal"]
    assert bench["sets"][1] == {
        "type": "normal", "weight": 84.0, "weight_unit": "kg", "reps": 8, "duration_seconds": None,
        "distance": None, "distance_unit": "km", "rpe": None,
    }
    # 20*10 + 84*8 + 60*8 + 50*12 + 50*10
    assert newest["total_volume"] == 2452.0


async def test_get_workout_history_default_and_limits(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    result = await _call(hass, "get_workout_history")
    assert result["summary"]["days"] == 30
    assert result["summary"]["total_workouts"] == 10
    everything = await _call(hass, "get_workout_history", {"days": 3650})
    assert everything["summary"]["total_workouts"] == 80
    with pytest.raises(vol.Invalid):
        await _call(hass, "get_workout_history", {"days": 0})


async def test_get_workout_history_imperial(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass, units="imperial")
    result = await _call(hass, "get_workout_history", {"days": 3})
    bench_set = result["workouts"][0]["exercises"][0]["sets"][1]
    assert bench_set["weight_unit"] == "lbs"
    assert bench_set["weight"] == round(84 * 2.20462, 2)


async def test_get_exercise_catalog(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    calls = mock_api["get_exercise_templates"].await_count
    result = await _call(hass, "get_exercise_catalog")
    assert mock_api["get_exercise_templates"].await_count == calls  # served from the cache
    assert result["count"] == 4
    assert [e["title"] for e in result["exercises"]] == [
        "Bench Press (Barbell)", "Running", "Seated Row (Cable)", "Squat (Barbell)",
    ]
    assert result["exercises"][0] == {
        "id": "T_BENCH", "title": "Bench Press (Barbell)", "muscle_group": "chest",
        "secondary_muscle_groups": ["triceps", "shoulders"], "equipment": "barbell", "type": "weight_reps", "is_custom": False,
    }


async def test_get_routines(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass, units="imperial")
    mock_api["get_routines"].return_value = ROUTINES_FULL
    result = await _call(hass, "get_routines")
    assert result["count"] == 1
    assert result["weight_unit"] == "lbs" and result["distance_unit"] == "mi"
    routine = result["routines"][0]
    assert routine["id"] == "R_A" and routine["title"] == "Push"
    bench, run = routine["exercises"]
    assert bench["name"] == "Bench Press (Barbell)" and bench["exercise_template_id"] == "T_BENCH"
    assert bench["sets"] == [
        {"type": "warmup", "weight": round(40 * 2.20462, 2), "reps": 10},
        {"type": "normal", "weight": round(100 * 2.20462, 2), "reps": 5},
    ]
    assert run["sets"] == [{"type": "normal", "distance": round(5000 * 0.000621371, 2)}]


async def test_get_routines_api_error(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    mock_api["get_routines"].side_effect = HevyApiError("boom")
    with pytest.raises(HomeAssistantError) as err:
        await _call(hass, "get_routines")
    assert err.value.translation_key == "api_error"


# ------------------------------------------------------------ log_workout


async def test_log_workout(hass: HomeAssistant, mock_api, create_workout) -> None:
    await _setup(hass)
    created = workout(
        "new-1", datetime(2026, 12, 5, 7, 0, tzinfo=timezone.utc), "Morning push", None,
        [{"title": "Bench Press (Barbell)", "template": "T_BENCH", "sets": [_set(100, 5)]}],
    )
    create_workout.return_value = created
    events_before = mock_api["get_workout_events"].await_count

    result = await _call(
        hass,
        "log_workout",
        {
            "title": "Morning push",
            "end_time": "2026-12-05T08:00:00+00:00",
            "duration_minutes": 60,
            "description": "Felt strong",
            "exercises": [
                {"name": "bench press (barbell)", "notes": "Paused reps",
                 "sets": [{"type": "warmup", "weight": 40, "reps": 10}, {"weight": 100, "reps": 5, "rpe": 8.5}]},
                {"exercise_template_id": "T_RUN", "sets": [{"distance": 3.2, "duration_seconds": 1000}]},
            ],
        },
    )

    payload = create_workout.await_args.args[0]
    assert payload["title"] == "Morning push"
    assert payload["description"] == "Felt strong"
    assert payload["is_private"] is False
    assert datetime.fromisoformat(payload["start_time"]) == datetime(2026, 12, 5, 7, 0, tzinfo=timezone.utc)
    assert datetime.fromisoformat(payload["end_time"]) == datetime(2026, 12, 5, 8, 0, tzinfo=timezone.utc)
    bench, run = payload["exercises"]
    assert bench["exercise_template_id"] == "T_BENCH"
    assert bench["notes"] == "Paused reps"
    assert bench["sets"] == [
        {"type": "warmup", "weight_kg": 40.0, "reps": 10, "distance_meters": None, "duration_seconds": None, "rpe": None},
        {"type": "normal", "weight_kg": 100.0, "reps": 5, "distance_meters": None, "duration_seconds": None, "rpe": 8.5},
    ]
    assert run["exercise_template_id"] == "T_RUN"
    assert run["sets"][0]["distance_meters"] == 3200
    assert run["sets"][0]["duration_seconds"] == 1000

    assert result["workout_id"] == "new-1"
    assert result["title"] == "Morning push"

    # The new workout is stored at once and a sync was triggered.
    await hass.async_block_till_done()
    assert mock_api["get_workout_events"].await_count > events_before
    history = await _call(hass, "get_workout_history", {"days": 1})
    assert history["workouts"][0]["id"] == "new-1"


async def test_log_workout_imperial_and_defaults(hass: HomeAssistant, mock_api, create_workout) -> None:
    await _setup(hass, units="imperial")
    create_workout.return_value = {}
    result = await _call(
        hass,
        "log_workout",
        {
            "title": "Quick",
            "is_private": True,
            "exercises": [
                {"name": "Running", "sets": [{"distance": 1}]},
                {"name": "Squat (Barbell)", "sets": [{"weight": 225, "reps": 5}]},
            ],
        },
    )
    payload = create_workout.await_args.args[0]
    assert payload["is_private"] is True
    assert payload["start_time"] == payload["end_time"]
    assert datetime.fromisoformat(payload["end_time"]) == NOW
    assert payload["exercises"][0]["sets"][0]["distance_meters"] == 1609
    assert payload["exercises"][1]["sets"][0]["weight_kg"] == round(225 / 2.20462, 2)
    assert result["workout_id"] is None


async def test_log_workout_start_plus_duration(hass: HomeAssistant, mock_api, create_workout) -> None:
    await _setup(hass)
    create_workout.return_value = {}
    await _call(
        hass,
        "log_workout",
        {"title": "T", "start_time": "2026-12-04T18:00:00+00:00", "duration_minutes": 45,
         "exercises": [{"name": "Running", "sets": [{"duration_seconds": 600}]}]},
        response=False,
    )
    payload = create_workout.await_args.args[0]
    assert datetime.fromisoformat(payload["end_time"]) == datetime(2026, 12, 4, 18, 45, tzinfo=timezone.utc)


async def test_log_workout_naive_times_are_local(hass: HomeAssistant, mock_api, create_workout) -> None:
    await hass.config.async_set_time_zone("Europe/Amsterdam")
    await _setup(hass)
    create_workout.return_value = {}
    await _call(
        hass,
        "log_workout",
        {"title": "T", "end_time": "2026-12-05 08:00:00", "duration_minutes": 30,
         "exercises": [{"name": "Running", "sets": [{"duration_seconds": 600}]}]},
        response=False,
    )
    payload = create_workout.await_args.args[0]
    assert payload["end_time"] == "2026-12-05T08:00:00+01:00"
    assert payload["start_time"] == "2026-12-05T07:30:00+01:00"


async def test_log_workout_unknown_exercise(hass: HomeAssistant, mock_api, create_workout) -> None:
    await _setup(hass)
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "log_workout", {"title": "T", "exercises": [{"name": "Bench", "sets": [{"reps": 5}]}]})
    assert err.value.translation_key == "unknown_exercise_suggest"
    assert "Bench Press (Barbell)" in err.value.translation_placeholders["suggestions"]
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "log_workout", {"title": "T", "exercises": [{"name": "Deadlift", "sets": [{"reps": 5}]}]})
    assert err.value.translation_key == "unknown_exercise"
    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "log_workout", {"title": "T", "exercises": [{"exercise_template_id": "T_NOPE", "sets": [{"reps": 5}]}]})
    assert err.value.translation_key == "unknown_template_id"
    create_workout.assert_not_awaited()


@pytest.mark.parametrize(
    "data",
    [
        {"title": "T", "exercises": []},
        {"title": "T", "exercises": [{"name": "Running", "sets": []}]},
        {"title": "T", "exercises": [{"name": "Running", "sets": [{"type": "normal"}]}]},
        {"title": "T", "exercises": [{"sets": [{"reps": 5}]}]},
        {"title": "T", "exercises": [{"name": "Running", "sets": [{"reps": 5, "type": "superset"}]}]},
        {"title": "T", "exercises": [{"name": "Running", "sets": [{"reps": 5, "rpe": 3}]}]},
        {"title": "T", "start_time": "2026-12-05T09:00:00+00:00", "end_time": "2026-12-05T08:00:00+00:00",
         "exercises": [{"name": "Running", "sets": [{"reps": 5}]}]},
    ],
)
async def test_log_workout_invalid_input(hass: HomeAssistant, mock_api, create_workout, data) -> None:
    await _setup(hass)
    with pytest.raises(vol.Invalid):
        await _call(hass, "log_workout", data)
    create_workout.assert_not_awaited()


async def test_log_workout_api_error(hass: HomeAssistant, mock_api, create_workout) -> None:
    await _setup(hass)
    create_workout.side_effect = HevyApiError("/workouts returned HTTP 400: bad set")
    with pytest.raises(HomeAssistantError) as err:
        await _call(hass, "log_workout", {"title": "T", "exercises": [{"name": "Running", "sets": [{"distance": 1}]}]})
    assert err.value.translation_key == "log_failed"
    assert "bad set" in err.value.translation_placeholders["error"]


async def test_log_workout_accepts_routine_output(hass: HomeAssistant, mock_api, create_workout) -> None:
    """The exercises of get_routines can be passed straight to log_workout."""
    await _setup(hass)
    mock_api["get_routines"].return_value = ROUTINES_FULL
    create_workout.return_value = {}
    routine = (await _call(hass, "get_routines"))["routines"][0]
    await _call(hass, "log_workout", {"title": routine["title"], "routine_id": routine["id"], "exercises": routine["exercises"]},
                response=False)
    payload = create_workout.await_args.args[0]
    assert payload["routine_id"] == "R_A"
    assert [e["exercise_template_id"] for e in payload["exercises"]] == ["T_BENCH", "T_RUN"]
    assert payload["exercises"][0]["sets"][1]["weight_kg"] == 100.0


# ------------------------------------------------------------ API client


async def test_api_create_workout(hass: HomeAssistant, aioclient_mock) -> None:
    from homeassistant.helpers.aiohttp_client import async_get_clientsession

    from custom_components.hevy_to_ha.api import HevyApiClient

    url = "https://api.hevyapp.com/v1/workouts"
    aioclient_mock.post(url, json={"workout": [{"id": "new-1", "title": "T"}]})
    client = HevyApiClient("key", async_get_clientsession(hass))
    assert await client.create_workout({"title": "T"}) == {"id": "new-1", "title": "T"}
    method, _, body, headers = aioclient_mock.mock_calls[0]
    assert method == "POST" and body == {"workout": {"title": "T"}} and headers["api-key"] == "key"

    aioclient_mock.clear_requests()
    aioclient_mock.post(url, status=400, json={"error": "Invalid exercise template id"})
    with pytest.raises(HevyApiError, match="Invalid exercise template id"):
        await client.create_workout({"title": "T"})

    aioclient_mock.clear_requests()
    aioclient_mock.post(url, status=500)
    with pytest.raises(HevyApiError):
        await client.create_workout({"title": "T"})
    assert aioclient_mock.call_count == 1  # a POST is never retried
