"""Fixtures for tests that run inside a real Home Assistant (CI)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from ..helpers import BODY, ROUTINES, TEMPLATES, build_workouts  # noqa: E402


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture
def mock_api():
    """Patch every Hevy API call with synthetic data."""
    workouts = build_workouts()
    mocks = {
        "get_user_info": AsyncMock(return_value={"id": "user-1", "name": "Tester", "url": "https://hevy.com/user/tester"}),
        "get_workout_count": AsyncMock(return_value=len(workouts)),
        "get_all_workouts": AsyncMock(return_value=workouts),
        "get_workout_events": AsyncMock(return_value=[]),
        "get_exercise_templates": AsyncMock(return_value=TEMPLATES),
        "get_routines": AsyncMock(return_value=ROUTINES),
        "get_body_measurements": AsyncMock(return_value=BODY),
    }
    with patch.multiple("custom_components.hevy_to_ha.api.HevyApiClient", **mocks):
        yield mocks
