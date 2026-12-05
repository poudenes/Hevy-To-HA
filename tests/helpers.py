"""Synthetic Hevy API data in the real API format (no personal data)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

TEMPLATES = [
    {"id": "T_BENCH", "title": "Bench Press (Barbell)", "type": "weight_reps", "primary_muscle_group": "chest",
     "secondary_muscle_groups": ["triceps", "shoulders"], "equipment": "barbell", "is_custom": False},
    {"id": "T_SQUAT", "title": "Squat (Barbell)", "type": "weight_reps", "primary_muscle_group": "quadriceps",
     "secondary_muscle_groups": ["glutes", "hamstrings"], "equipment": "barbell", "is_custom": False},
    {"id": "T_ROW", "title": "Seated Row (Cable)", "type": "weight_reps", "primary_muscle_group": "upper_back",
     "secondary_muscle_groups": ["biceps"], "equipment": "machine", "is_custom": False},
    {"id": "T_RUN", "title": "Running", "type": "distance_duration", "primary_muscle_group": "cardio",
     "secondary_muscle_groups": [], "equipment": "none", "is_custom": False},
]

ROUTINES = [
    {"id": "R_A", "title": "Push", "exercises": [{"title": "Bench Press (Barbell)"}]},
    {"id": "R_B", "title": "Legs", "exercises": [{"title": "Squat (Barbell)"}]},
]


def _set(weight=None, reps=None, distance=None, duration=None, kind="normal"):
    return {"index": 0, "type": kind, "weight_kg": weight, "reps": reps, "distance_meters": distance,
            "duration_seconds": duration, "rpe": None, "custom_metric": None}


def workout(wid: str, start: datetime, title: str, routine: str | None, exercises: list[dict], minutes: int = 60) -> dict:
    return {
        "id": wid, "title": title, "routine_id": routine, "description": "",
        "start_time": start.isoformat(), "end_time": (start + timedelta(minutes=minutes)).isoformat(),
        "updated_at": start.isoformat(), "created_at": start.isoformat(), "media": [],
        "exercises": [
            {"index": i, "title": ex["title"], "notes": None, "exercise_template_id": ex["template"],
             "superset_id": None, "sets": ex["sets"]}
            for i, ex in enumerate(exercises)
        ],
    }


def build_workouts(now: datetime | None = None) -> list[dict]:
    """Eight months of history, newest first."""
    now = now or datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)
    out = []
    for i in range(0, 240, 3):  # every 3 days for ~8 months
        start = now - timedelta(days=i + 2, hours=1)
        push = (i // 3) % 2 == 0
        if push:
            ex = [
                {"title": "Bench Press (Barbell)", "template": "T_BENCH",
                 "sets": [_set(20, 10, kind="warmup"), _set(60 + i * 0 + (240 - i) / 10, 8), _set(60, 8)]},
                {"title": "Seated Row (Cable)", "template": "T_ROW", "sets": [_set(50, 12), _set(50, 10)]},
            ]
            out.append(workout(f"w{i}", start, "Push", "R_A", ex))
        else:
            ex = [
                {"title": "Squat (Barbell)", "template": "T_SQUAT", "sets": [_set(80, 5), _set(85, 5)]},
                {"title": "Running", "template": "T_RUN", "sets": [_set(distance=3000, duration=900)]},
            ]
            out.append(workout(f"w{i}", start, "Legs", "R_B", ex, minutes=45))
    return out


BODY = [
    {"date": "2026-11-23", "weight_kg": 80.4, "fat_percent": 17.1, "lean_mass_kg": 66.6},
    {"date": "2026-11-13", "weight_kg": 81.0, "fat_percent": 17.3},
    {"date": "2026-04-02", "weight_kg": 84.2},
]
