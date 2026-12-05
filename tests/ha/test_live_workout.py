"""Live workout session: services, sensors, rest timer events and sending to Hevy."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant.core import HomeAssistant  # noqa: E402
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError  # noqa: E402
from homeassistant.util import dt as dt_util  # noqa: E402
from pytest_homeassistant_custom_component.common import (  # noqa: E402
    MockConfigEntry,
    async_capture_events,
    async_fire_time_changed,
)

from custom_components.hevy_to_ha.api import HevyApiError  # noqa: E402
from custom_components.hevy_to_ha.const import (  # noqa: E402
    CONF_API_KEY,
    CONF_SCAN_INTERVAL,
    CONF_STATISTICS,
    CONF_UNIT_SYSTEM,
    DOMAIN,
)

ROUTINE = {
    "id": "R_TEST", "title": "HA Test", "folder_id": None,
    "exercises": [
        {"title": "Bench Press (Barbell)", "exercise_template_id": "T_BENCH", "rest_seconds": 30,
         "sets": [{"type": "normal", "weight_kg": 60, "reps": 8}, {"type": "normal", "weight_kg": 60, "reps": 8}]},
        {"title": "Squat (Barbell)", "exercise_template_id": "T_SQUAT", "rest_seconds": 60,
         "sets": [{"type": "normal", "weight_kg": 80, "reps": 5}]},
    ],
}
ACTIVE = "sensor.hevy_active_workout"
REST = "sensor.hevy_rest_timer"


@pytest.fixture
async def entry(hass: HomeAssistant, mock_api) -> MockConfigEntry:
    mock_api["get_routines"].return_value = [ROUTINE]
    entry = MockConfigEntry(
        domain=DOMAIN, data={CONF_API_KEY: "key"}, unique_id="user-1",
        options={CONF_UNIT_SYSTEM: "metric", CONF_SCAN_INTERVAL: 15, CONF_STATISTICS: False},
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def call(hass: HomeAssistant, service: str, data: dict | None = None, response: bool = False):
    return await hass.services.async_call(DOMAIN, service, data or {}, blocking=True, return_response=response)


async def test_idle_sensor_lists_routines(hass: HomeAssistant, entry) -> None:
    st = hass.states.get(ACTIVE)
    assert st.state == "idle"
    assert st.attributes["routines"][0]["id"] == "R_TEST"
    assert hass.states.get(REST).state == "unknown"


async def test_full_flow_in_test_mode(hass: HomeAssistant, entry, mock_api) -> None:
    started = async_capture_events(hass, f"{DOMAIN}_workout_started")
    rest_done = async_capture_events(hass, f"{DOMAIN}_rest_finished")
    finished = async_capture_events(hass, f"{DOMAIN}_workout_finished")

    res = await call(hass, "start_workout", {"routine_id": "R_TEST", "test_mode": True}, response=True)
    assert res == {"title": "HA Test", "exercises": 2, "test_mode": True}
    assert len(started) == 1
    st = hass.states.get(ACTIVE)
    assert st.state == "active" and st.attributes["progress"] == {"done": 0, "total": 3}

    await call(hass, "complete_set", {"reps": 10, "rpe": "8.5"})
    st = hass.states.get(ACTIVE)
    assert st.state == "resting"
    first = st.attributes["session"]["exercises"][0]["sets"][0]
    assert first["done"] and first["reps"] == 10 and first["rpe"] == 8.5
    assert hass.states.get(REST).attributes["next"] == "Bench Press (Barbell) · set 2"

    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=31))
    await hass.async_block_till_done()
    assert len(rest_done) == 1 and rest_done[0].data["next"] == "Bench Press (Barbell) · set 2"
    assert hass.states.get(ACTIVE).state == "active"

    await call(hass, "complete_set")
    await call(hass, "skip_rest")
    await call(hass, "update_set", {"exercise": 1, "set": 0, "weight": 85})
    await call(hass, "complete_set", {"exercise": 1, "set": 0})

    create = AsyncMock()
    with patch("custom_components.hevy_to_ha.api.HevyApiClient.create_workout", create):
        res = await call(hass, "finish_workout", response=True)
    create.assert_not_awaited()  # test mode never sends
    assert res["test_mode"] is True and res["sets"] == 3
    assert res["workout"]["exercises"][1]["sets"][0]["weight_kg"] == 85
    assert hass.states.get(ACTIVE).state == "idle"
    assert hass.states.get(ACTIVE).attributes["last_result"]["test_mode"] is True
    assert len(finished) == 1


async def test_finish_sends_to_hevy(hass: HomeAssistant, entry) -> None:
    await call(hass, "start_workout", {"routine_id": "R_TEST"})
    await call(hass, "complete_set")
    created = {"id": "new-1", "title": "HA Test", "start_time": dt_util.now().isoformat(), "end_time": dt_util.now().isoformat(),
               "exercises": [{"title": "Bench Press (Barbell)", "exercise_template_id": "T_BENCH",
                              "sets": [{"type": "normal", "weight_kg": 60, "reps": 8}]}]}
    create = AsyncMock(return_value=created)
    with patch("custom_components.hevy_to_ha.api.HevyApiClient.create_workout", create):
        res = await call(hass, "finish_workout", response=True)
        await hass.async_block_till_done()
    body = create.await_args.args[0]
    assert "routine_id" not in body and len(body["exercises"]) == 1  # squat had no completed sets
    assert res["workout_id"] == "new-1"
    assert hass.states.get("sensor.hevy_last_workout_summary").state == "HA Test"


async def test_failed_submit_keeps_session(hass: HomeAssistant, entry) -> None:
    await call(hass, "start_workout", {"routine_id": "R_TEST"})
    await call(hass, "complete_set")
    with patch("custom_components.hevy_to_ha.api.HevyApiClient.create_workout", AsyncMock(side_effect=HevyApiError("boom"))):
        with pytest.raises(HomeAssistantError):
            await call(hass, "finish_workout")
    st = hass.states.get(ACTIVE)
    assert st.state != "idle" and st.attributes["session"]["last_error"] == "boom"


async def test_errors(hass: HomeAssistant, entry) -> None:
    with pytest.raises(ServiceValidationError):
        await call(hass, "complete_set")  # nothing in progress
    await call(hass, "start_workout", {"routine_id": "R_TEST", "test_mode": True})
    with pytest.raises(ServiceValidationError):
        await call(hass, "start_workout", {"routine_id": "R_TEST"})  # already active
    with pytest.raises(ServiceValidationError):
        await call(hass, "finish_workout")  # nothing done yet
    await call(hass, "cancel_workout")
    assert hass.states.get(ACTIVE).state == "idle"
    with pytest.raises(ServiceValidationError):
        await call(hass, "start_workout", {"routine_id": "nope"})


async def test_session_survives_reload(hass: HomeAssistant, entry) -> None:
    await call(hass, "start_workout", {"routine_id": "R_TEST", "test_mode": True})
    await call(hass, "complete_set")
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    st = hass.states.get(ACTIVE)
    assert st.attributes["progress"]["done"] == 1
    assert st.attributes["session"]["current"] == [0, 1]


async def test_refresh_routines_picks_up_new_routine(hass: HomeAssistant, entry, mock_api) -> None:
    mock_api["get_routines"].return_value = [ROUTINE, {**ROUTINE, "id": "R_NEW", "title": "Brand new"}]
    await call(hass, "refresh_routines")
    await hass.async_block_till_done()
    titles = [r["title"] for r in hass.states.get(ACTIVE).attributes["routines"]]
    assert "Brand new" in titles


async def test_every_change_publishes_a_new_state(hass: HomeAssistant, entry) -> None:
    """The session is mutated in place; each change must still reach the frontend as a state change."""
    await call(hass, "start_workout", {"routine_id": "R_TEST", "test_mode": True})
    changes = async_capture_events(hass, "state_changed")
    await call(hass, "update_set", {"exercise": 0, "set": 0, "rpe": 9})
    await hass.async_block_till_done()
    active = [e for e in changes if e.data["entity_id"] == ACTIVE]
    assert active, "no state_changed event for an RPE change"
    new, old = active[-1].data["new_state"], active[-1].data["old_state"]
    assert new.attributes["session"]["exercises"][0]["sets"][0]["rpe"] == 9
    assert old.attributes["session"]["exercises"][0]["sets"][0]["rpe"] is None


async def test_two_accounts_keep_statistics_and_actions_apart(hass: HomeAssistant, entry, mock_api) -> None:
    from custom_components.hevy_to_ha.const import CONF_STATS_SUFFIX

    assert entry.data[CONF_STATS_SUFFIX] == ""  # first account keeps the original statistic IDs
    second = MockConfigEntry(
        domain=DOMAIN, data={CONF_API_KEY: "key2"}, unique_id="partner-9",
        options={CONF_UNIT_SYSTEM: "metric", CONF_SCAN_INTERVAL: 15, CONF_STATISTICS: False},
    )
    second.add_to_hass(hass)
    assert await hass.config_entries.async_setup(second.entry_id)
    await hass.async_block_till_done()
    assert second.data[CONF_STATS_SUFFIX] == "_partner_9"

    first_active = hass.states.get(ACTIVE)
    assert first_active.attributes["config_entry_id"] == entry.entry_id
    assert hass.states.get("sensor.hevy_bench_press_barbell").attributes["hevy_entry"] == entry.entry_id

    # Without an account the actions are ambiguous; with config_entry_id they work per account.
    with pytest.raises(ServiceValidationError):
        await call(hass, "start_workout", {"routine_id": "R_TEST", "test_mode": True})
    await call(hass, "start_workout", {"config_entry_id": second.entry_id, "routine_id": "R_TEST", "test_mode": True})
    assert hass.states.get(ACTIVE).state == "idle"  # the first account is untouched
    assert second.runtime_data.session.session is not None
