"""Unit tests for the pure processing module (no Home Assistant needed)."""

from __future__ import annotations

from datetime import date, datetime, timezone
import importlib.util
from pathlib import Path
import sys
import types
from zoneinfo import ZoneInfo

import pytest

from .helpers import BODY, ROUTINES, TEMPLATES, build_workouts

# Load const.py + processing.py as a standalone package so the integration's
# __init__ (which imports Home Assistant) is not executed.
_PKG = "hevy_pure"
_DIR = Path(__file__).parents[1] / "custom_components" / "hevy_to_ha"
if _PKG not in sys.modules:
    pkg = types.ModuleType(_PKG)
    pkg.__path__ = [str(_DIR)]
    sys.modules[_PKG] = pkg
    for name in ("const", "processing"):
        spec = importlib.util.spec_from_file_location(f"{_PKG}.{name}", _DIR / f"{name}.py")
        mod = importlib.util.module_from_spec(spec)
        sys.modules[f"{_PKG}.{name}"] = mod
        spec.loader.exec_module(mod)
P = sys.modules[f"{_PKG}.processing"]

TZ = ZoneInfo("Europe/Amsterdam")
NOW = datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)


@pytest.fixture
def data():
    store = {}
    for raw in build_workouts(NOW):
        w = P.normalize_workout(raw)
        store[w["id"]] = w
    templates = dict(P.normalize_template(t) for t in TEMPLATES)
    routines = [P.normalize_routine(r) for r in ROUTINES]
    return store, templates, routines


def run(store, templates, routines, metric=True, body=BODY):
    return P.compute(P.sort_workouts(store.values()), templates, routines, body, P.Units(metric), NOW, TZ, len(store))


def test_full_history_is_kept(data):
    store, templates, routines = data
    out = run(store, templates, routines)
    assert out["history_count"] == 80
    assert len(out["workout_dates"]) == 80
    assert out["workout_dates"][0] < "2026-04-15"  # starts ~8 months back, not 30 days
    assert out["first_workout_date"].startswith("2026-04")
    s = out["workout_summaries"][out["workout_dates"][-1]]
    assert set(s) >= {"title", "duration_minutes", "total_volume", "total_volume_unit", "exercise_count", "set_count"}


def test_last_workout_and_counts(data):
    store, templates, routines = data
    out = run(store, templates, routines)
    last = out["last_workout"]
    assert last["title"] == "Push"
    assert last["duration_minutes"] == 60.0
    # 20*10 warmup + 84*8 + 60*8 + 50*12 + 50*10 (all sets count toward workout volume)
    assert last["total_volume"] == pytest.approx(200 + 84 * 8 + 480 + 600 + 500)
    assert last["exercises"][0]["best_set"] == "84 kg × 8"
    assert out["weekly_workout_count"] == 2  # sessions 2 and 5 days ago; 8 days ago is outside the window
    assert out["worked_out_this_week"] is True
    assert out["worked_out_today"] is False


def test_streak_allows_one_rest_day():
    today = date(2026, 12, 5)
    days = {date(2026, 12, 4), date(2026, 12, 2), date(2026, 11, 30), date(2026, 11, 25)}
    assert P.current_streak(days, today) == 1 + 1 + 2 + 2  # today counts, gaps of 2 allowed, stops at 5-day gap
    assert P.current_streak({date(2026, 12, 1)}, today) == 0


def test_all_time_prs_and_exercise_sensors(data):
    store, templates, routines = data
    ex = run(store, templates, routines)["exercises"]
    bench = ex["bench press (barbell)"]
    assert bench["personal_record_weight"] == 84.0  # heaviest set across the full history
    assert bench["personal_record_reps"] == 8
    assert bench["muscle_group"] == "chest"
    assert bench["equipment"] == "barbell"
    assert bench["weight"] == 60.0  # last weighted set of the latest session
    assert bench["sessions"] == 40
    assert bench["estimated_1rm"] == pytest.approx(round(84 * (1 + 8 / 30), 1))
    run_ex = ex["running"]
    assert run_ex["personal_record_distance"] == 3.0
    assert "personal_record_weight" not in run_ex


def test_muscle_groups_and_weekly_volume(data):
    store, templates, routines = data
    out = run(store, templates, routines)
    mg = out["muscle_groups"]
    assert mg["last_workout_primary_groups"] == ["chest", "upper_back"]
    assert mg["days_since_last"]["chest"] == 2
    assert "quadriceps" in mg["muscles_due"] or mg["days_since_last"]["quadriceps"] < 3
    vol = out["weekly_volume"]
    assert vol["total_workouts"] == 2
    assert vol["muscle_groups"]["chest"] > 0
    # warm-up sets are excluded from weekly muscle volume
    chest = vol["exercise_breakdown"]["chest"][0]
    assert chest["sets"] == 2  # the warm-up set of the one push session this week is skipped
    assert out["weekly_distance"]["total_distance"] == 3.0


def test_muscle_load(data):
    store, templates, routines = data
    mg = run(store, templates, routines)["muscle_groups"]
    week = mg["muscle_load"]["7d"]
    # Push 2 days ago (bench 2 + row 2 working sets) and Legs 5 days ago (squat 2 + run 1); warm-ups skipped.
    assert week["workouts"] == 2
    assert week["total_sets"] == 7
    assert week["sets"] == {
        "chest": 2.0, "quadriceps": 2.0, "upper_back": 2.0, "biceps": 1.0, "cardio": 1.0,
        "glutes": 1.0, "hamstrings": 1.0, "shoulders": 1.0, "triceps": 1.0,
    }
    assert list(week["sets"])[:3] == ["chest", "quadriceps", "upper_back"]  # most trained first
    assert mg["muscle_load_exercises"]["7d"]["triceps"] == [{"exercise": "Bench Press (Barbell)", "sets": 2, "role": "secondary"}]
    month = mg["muscle_load"]["30d"]
    assert month["workouts"] == 10
    assert month["sets"]["chest"] == 10.0  # 5 push sessions x 2 working sets
    assert month["sets"]["triceps"] == 5.0


def test_next_workout_rotation(data):
    store, templates, routines = data
    nxt = run(store, templates, routines)["next_workout"]
    assert nxt["next_routine"] == "Legs"
    assert nxt["rotation_position"] == 2
    assert nxt["exercises_preview"] == ["Squat (Barbell)"]


def test_imperial_units(data):
    store, templates, routines = data
    out = run(store, templates, routines, metric=False)
    assert out["exercises"]["bench press (barbell)"]["personal_record_weight"] == round(84 * P.KG_TO_LBS, 2)
    assert out["last_workout"]["total_volume_unit"] == "lbs"
    assert out["weekly_distance"]["distance_unit"] == "mi"


def test_events_update_and_delete(data):
    store, _t, _r = data
    newest = build_workouts(NOW)[0]
    changed = dict(newest, title="Push (edited)")
    updated, deleted = P.apply_events(store, [
        {"type": "updated", "workout": changed},
        {"type": "deleted", "id": "w3", "deleted_at": NOW.isoformat()},
        {"type": "deleted", "id": "does-not-exist"},
    ])
    assert (updated, deleted) == (1, 1)
    assert store[newest["id"]]["title"] == "Push (edited)"
    assert "w3" not in store


def test_same_day_workouts_are_merged(data):
    store, templates, routines = data
    extra = P.normalize_workout(dict(build_workouts(NOW)[0], id="extra", title="Arms"))
    store["extra"] = extra
    out = run(store, templates, routines)
    day = out["workout_dates"][-1]
    assert out["workout_summaries"][day]["workouts"] == 2
    assert "Arms" in out["workout_summaries"][day]["title"]


def test_body_measurements():
    body = P.summarize_body(BODY)
    assert body["latest_date"] == "2026-11-23"
    w = body["values"]["weight_kg"]
    assert w["value"] == 80.4 and w["previous_value"] == 81.0 and w["change"] == -0.6
    assert len(w["history"]) == 3


def test_best_set_strings():
    u = P.Units(True)
    assert P.best_set_string([], u) == "No sets"
    assert P.best_set_string([{"duration_seconds": 75}], u) == "1m 15s"
    assert P.best_set_string([{"distance_meters": 5000, "duration_seconds": 1500}], u) == "5 km in 25m 00s"
    assert P.best_set_string([{"weight_kg": 33.75, "reps": 12}], u) == "33.75 kg × 12"


def test_normalize_rejects_incomplete():
    assert P.normalize_workout({"id": "x"}) is None
    assert P.normalize_workout({"start_time": "2026-01-01T00:00:00Z"}) is None
    w = P.normalize_workout({"id": 5, "start_time": "2026-01-01T10:00:00Z", "exercises": [{"title": "X", "sets": [{"weight_kg": True}]}]})
    assert w["id"] == "5" and w["exercises"][0]["sets"][0]["weight_kg"] is None
