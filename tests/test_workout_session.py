"""Unit tests for the live workout session logic (no Home Assistant needed)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path
import sys
import types

import pytest

from .helpers import TEMPLATES, build_workouts

_PKG = "hevy_pure"
_DIR = Path(__file__).parents[1] / "custom_components" / "hevy_to_ha"
if _PKG not in sys.modules:
    pkg = types.ModuleType(_PKG)
    pkg.__path__ = [str(_DIR)]
    sys.modules[_PKG] = pkg
for name in ("const", "processing", "workout_session"):
    if f"{_PKG}.{name}" not in sys.modules:
        spec = importlib.util.spec_from_file_location(f"{_PKG}.{name}", _DIR / f"{name}.py")
        mod = importlib.util.module_from_spec(spec)
        sys.modules[f"{_PKG}.{name}"] = mod
        spec.loader.exec_module(mod)
P = sys.modules[f"{_PKG}.processing"]
W = sys.modules[f"{_PKG}.workout_session"]

NOW = datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)

# A routine in the real API format (rest_seconds per exercise, rep ranges, a superset).
ROUTINE = {
    "id": "R_TEST", "title": "HA Test", "folder_id": None,
    "exercises": [
        {"index": 0, "title": "Bench Press (Barbell)", "exercise_template_id": "T_BENCH", "rest_seconds": 90, "superset_id": None,
         "sets": [{"index": 0, "type": "warmup", "weight_kg": 20, "reps": 10},
                  {"index": 1, "type": "normal", "weight_kg": None, "reps": None, "rep_range": {"start": 8, "end": 10}},
                  {"index": 2, "type": "normal", "weight_kg": 60, "reps": 8}]},
        {"index": 1, "title": "Squat (Barbell)", "exercise_template_id": "T_SQUAT", "rest_seconds": 60, "superset_id": 0,
         "sets": [{"type": "normal", "weight_kg": 80, "reps": 5}, {"type": "normal", "weight_kg": 80, "reps": 5}]},
        {"index": 2, "title": "Seated Row (Cable)", "exercise_template_id": "T_ROW", "rest_seconds": 45, "superset_id": 0,
         "sets": [{"type": "normal", "weight_kg": 50, "reps": 12}, {"type": "normal", "weight_kg": 50, "reps": 12}]},
        {"index": 3, "title": "Running", "exercise_template_id": "T_RUN", "rest_seconds": 0,
         "sets": [{"type": "normal", "distance_meters": 2000, "duration_seconds": 600}]},
    ],
}


@pytest.fixture
def session():
    templates = dict(P.normalize_template(t) for t in TEMPLATES)
    history = P.sort_workouts(P.normalize_workout(w) for w in build_workouts(NOW))
    return W.build_session(ROUTINE, templates, history, P.Units(True), NOW, test_mode=True)


def test_build_prefills_from_routine_and_history(session):
    bench = session["exercises"][0]
    assert bench["fields"] == ["weight", "reps"] and bench["rest_seconds"] == 90
    warm, empty, planned = bench["sets"]
    assert warm["type"] == "warmup" and warm["weight"] == 20 and warm["previous"] == "20 kg × 10"
    # empty routine values fall back to the first working set of last time; reps from the rep range
    assert empty["weight"] == pytest.approx(84.0) and empty["reps"] == 8 and empty["target"] == "8–10"
    assert planned["weight"] == 60 and planned["previous"] == "60 kg × 8"
    run = session["exercises"][3]
    assert run["fields"] == ["distance", "duration_seconds"] and run["sets"][0]["distance"] == 2.0
    assert session["current"] == [0, 0] and session["test_mode"] is True


def test_complete_set_advances_and_starts_rest(session):
    rest = W.complete_set(session, 0, 0, NOW, {"rpe": 7.0})
    assert rest == 90
    assert session["current"] == [0, 1]
    assert session["rest"]["next"] == "Bench Press (Barbell) · set 2"
    assert session["rest"]["ends_at"] == (NOW + timedelta(seconds=90)).isoformat()
    assert session["exercises"][0]["sets"][0]["rpe"] == 7.0
    W.adjust_rest(session, NOW, 15)
    assert session["rest"]["seconds"] == 105
    W.adjust_rest(session, NOW, -200)
    assert session["rest"] is None


def test_superset_alternates_and_rests_after_round(session):
    for si in range(3):
        W.complete_set(session, 0, si, NOW)
    assert session["current"] == [1, 0]
    assert W.complete_set(session, 1, 0, NOW) == 0  # straight to the row, no rest
    assert session["current"] == [2, 0]
    assert W.complete_set(session, 2, 0, NOW) == 45  # end of round: rest, then back to squat
    assert session["current"] == [1, 1]


def test_validation(session):
    with pytest.raises(W.SessionError):
        W.update_set(session, 0, 0, {"rpe": 6.5})
    with pytest.raises(W.SessionError):
        W.complete_set(session, 9, 0, NOW)
    with pytest.raises(W.SessionError, match="nothing_done"):
        W.to_api_workout(session, P.Units(True), NOW)
    W.update_set(session, 3, 0, {"distance": None, "duration_seconds": None})
    with pytest.raises(W.SessionError, match="set_empty"):
        W.complete_set(session, 3, 0, NOW)


def test_add_remove_uncomplete(session):
    idx = W.add_set(session, 1)
    assert idx == 2 and session["exercises"][1]["sets"][2]["weight"] == 80
    W.remove_set(session, 1, 2)
    assert len(session["exercises"][1]["sets"]) == 2
    W.complete_set(session, 0, 0, NOW)
    W.uncomplete_set(session, 0, 0)
    assert session["current"] == [0, 0] and session["rest"] is None
    assert W.progress(session) == {"done": 0, "total": 8}


def test_export_only_completed_sets_in_kg_and_meters():
    templates = dict(P.normalize_template(t) for t in TEMPLATES)
    s = W.build_session(ROUTINE, templates, [], P.Units(False), NOW)
    W.complete_set(s, 0, 2, NOW, {"weight": 135, "reps": 8, "rpe": 8.5})
    W.complete_set(s, 3, 0, NOW, {"distance": 1.0})
    body = W.to_api_workout(s, P.Units(False), NOW + timedelta(minutes=45))
    assert [e["exercise_template_id"] for e in body["exercises"]] == ["T_BENCH", "T_RUN"]
    bench_set = body["exercises"][0]["sets"][0]
    assert bench_set == {"type": "normal", "weight_kg": round(135 / P.KG_TO_LBS, 2), "reps": 8,
                         "distance_meters": None, "duration_seconds": None, "rpe": 8.5}
    assert body["exercises"][1]["sets"][0]["distance_meters"] == 1609
    assert "routine_id" not in body and body["start_time"] == NOW.isoformat()  # Hevy rejects routine_id
