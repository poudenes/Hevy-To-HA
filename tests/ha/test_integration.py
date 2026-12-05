"""End-to-end tests inside Home Assistant (config flow, setup, sync, statistics)."""

from __future__ import annotations

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant import config_entries  # noqa: E402
from homeassistant.config_entries import ConfigEntryState  # noqa: E402
from homeassistant.core import HomeAssistant  # noqa: E402
from homeassistant.data_entry_flow import FlowResultType  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

from custom_components.hevy_to_ha.api import HevyAuthError  # noqa: E402
from custom_components.hevy_to_ha.const import (  # noqa: E402
    CONF_API_KEY,
    CONF_SCAN_INTERVAL,
    CONF_STATISTICS,
    CONF_UNIT_SYSTEM,
    CONF_USE_EXISTING_KEY,
    DOMAIN,
)

OPTIONS = {CONF_UNIT_SYSTEM: "metric", CONF_SCAN_INTERVAL: 15, CONF_STATISTICS: False}


async def _setup(hass: HomeAssistant, options: dict | None = None) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_API_KEY: "key"}, options=options or OPTIONS, unique_id="user-1")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_config_flow_creates_entry(hass: HomeAssistant, mock_api) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "user"

    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_API_KEY: " my-key "})
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "history"
    assert result["description_placeholders"]["count"] == "80"

    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_UNIT_SYSTEM: "metric", CONF_SCAN_INTERVAL: 30, CONF_STATISTICS: False}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Hevy (Tester)"
    assert result["data"] == {CONF_API_KEY: "my-key"}
    assert result["options"][CONF_SCAN_INTERVAL] == 30
    await hass.async_block_till_done()


async def test_config_flow_invalid_key(hass: HomeAssistant, mock_api) -> None:
    mock_api["get_workout_count"].side_effect = HevyAuthError("nope")
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_API_KEY: "bad"})
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "invalid_auth"}


async def test_config_flow_reuses_legacy_key(hass: HomeAssistant, mock_api) -> None:
    MockConfigEntry(domain="hevy", data={CONF_API_KEY: "legacy-key"}).add_to_hass(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert CONF_USE_EXISTING_KEY in result["data_schema"].schema
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_USE_EXISTING_KEY: True})
    assert result["step_id"] == "history"
    assert "Hevy Workout Tracker" in result["description_placeholders"]["legacy_warning"]
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_UNIT_SYSTEM: "metric", CONF_SCAN_INTERVAL: 15, CONF_STATISTICS: False}
    )
    assert result["data"] == {CONF_API_KEY: "legacy-key"}
    await hass.async_block_till_done()


async def test_setup_creates_entities_with_full_history(hass: HomeAssistant, mock_api) -> None:
    entry = await _setup(hass)
    assert entry.state is ConfigEntryState.LOADED
    mock_api["get_all_workouts"].assert_awaited_once()

    assert hass.states.get("sensor.hevy_workout_count").state == "80"
    last = hass.states.get("sensor.hevy_last_workout_date")
    assert len(last.attributes["workout_dates"]) == 80
    assert last.attributes["first_workout_date"].startswith("2026-04")
    assert hass.states.get("sensor.hevy_last_workout_summary").state == "Push"
    bench = hass.states.get("sensor.hevy_bench_press_barbell")
    assert bench.attributes["personal_record_weight"] == 84.0
    assert bench.attributes["muscle_group"] == "chest"
    assert hass.states.get("sensor.hevy_muscle_group_summary").attributes["days_since_last"]
    assert "muscle_groups" in hass.states.get("sensor.hevy_weekly_muscle_volume").attributes
    assert hass.states.get("sensor.hevy_next_workout").state == "Legs"
    assert hass.states.get("sensor.hevy_body_weight").state == "80.4"
    assert hass.states.get("binary_sensor.hevy_worked_out_this_week") is not None
    assert hass.states.get("calendar.hevy_workouts") is not None
    assert hass.states.get("button.hevy_resync_history") is not None
    assert hass.states.get("sensor.hevy_last_sync") is not None


async def test_incremental_sync_applies_events(hass: HomeAssistant, mock_api) -> None:
    entry = await _setup(hass)
    coordinator = entry.runtime_data
    mock_api["get_workout_events"].return_value = [{"type": "deleted", "id": "w0"}]
    mock_api["get_workout_count"].return_value = 79
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    mock_api["get_all_workouts"].assert_awaited_once()  # no second full download
    assert hass.states.get("sensor.hevy_workout_count").state == "79"
    assert len(hass.states.get("sensor.hevy_last_workout_date").attributes["workout_dates"]) == 79
    assert hass.states.get("sensor.hevy_last_workout_summary").state == "Legs"


async def test_history_survives_restart(hass: HomeAssistant, mock_api) -> None:
    entry = await _setup(hass)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    mock_api["get_all_workouts"].assert_awaited_once()  # loaded from storage, not downloaded again
    assert hass.states.get("sensor.hevy_workout_count").state == "80"


async def test_resync_button(hass: HomeAssistant, mock_api) -> None:
    await _setup(hass)
    await hass.services.async_call("button", "press", {"entity_id": "button.hevy_resync_history"}, blocking=True)
    await hass.async_block_till_done()
    assert mock_api["get_all_workouts"].await_count == 2


async def test_auth_failure_starts_reauth(hass: HomeAssistant, mock_api) -> None:
    mock_api["get_user_info"].side_effect = HevyAuthError("revoked")
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_API_KEY: "key"}, options=OPTIONS, unique_id="user-1")
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    flows = hass.config_entries.flow.async_progress()
    assert any(f["context"]["source"] == config_entries.SOURCE_REAUTH for f in flows)


async def test_options_flow(hass: HomeAssistant, mock_api) -> None:
    entry = await _setup(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_UNIT_SYSTEM: "imperial", CONF_SCAN_INTERVAL: 60, CONF_STATISTICS: False}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    bench = hass.states.get("sensor.hevy_bench_press_barbell")
    assert bench.attributes["weight_unit"] == "lbs"


async def test_statistics_are_backfilled(recorder_mock, hass: HomeAssistant, mock_api) -> None:
    from homeassistant.components.recorder.statistics import list_statistic_ids
    from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

    await _setup(hass, {**OPTIONS, CONF_STATISTICS: True})
    await hass.async_block_till_done(wait_background_tasks=True)
    await async_wait_recording_done(hass)
    ids = await recorder_mock.async_add_executor_job(list_statistic_ids, hass)
    found = {i["statistic_id"] for i in ids}
    assert {"hevy_to_ha:workouts", "hevy_to_ha:volume", "hevy_to_ha:duration", "hevy_to_ha:body_weight"} <= found
