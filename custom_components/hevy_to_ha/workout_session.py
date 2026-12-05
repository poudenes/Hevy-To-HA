"""Pure logic for a live workout session (no Home Assistant imports).

A session is a plain dict that is stored as-is, so it survives restarts:

{
  "id", "routine_id", "title", "started_at", "test_mode", "revision",
  "weight_unit", "distance_unit",
  "exercises": [{
      "template_id", "title", "kind", "fields", "rest_seconds", "notes", "superset_id",
      "sets": [{"type", "weight", "reps", "duration_seconds", "distance", "rpe",
                "done", "completed_at", "target", "previous"}]
  }],
  "current": [exercise_index, set_index] | None,
  "rest": {"started_at", "ends_at", "seconds", "exercise", "next"} | None,
}

Weights and distances are kept in the user's display units (kg/lbs, km/mi); they are converted
back to kg and meters only when the workout is sent to Hevy.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Iterable
import uuid

from .processing import KG_TO_LBS, M_TO_KM, M_TO_MI, Units

SET_TYPES = ("warmup", "normal", "failure", "dropset")
RPE_VALUES = (6.0, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0)
EDITABLE = ("type", "weight", "reps", "duration_seconds", "distance", "rpe")

# Which inputs an exercise needs, by Hevy exercise template type.
TYPE_FIELDS: dict[str, tuple[str, ...]] = {
    "weight_reps": ("weight", "reps"),
    "reps_only": ("reps",),
    "bodyweight_reps": ("reps",),
    "weighted_bodyweight": ("weight", "reps"),
    "assisted_bodyweight": ("weight", "reps"),
    "duration": ("duration_seconds",),
    "weight_duration": ("weight", "duration_seconds"),
    "distance_duration": ("distance", "duration_seconds"),
    "short_distance_weight": ("distance", "weight"),
}
DEFAULT_REST = 90


class SessionError(ValueError):
    """Invalid operation on a session (translation key in args[0])."""


# ------------------------------------------------------------ helpers


def _fmt(value: float | None) -> str:
    if value is None:
        return ""
    return f"{value:g}" if float(value) == int(value) else f"{value:.2f}".rstrip("0").rstrip(".")


def _short_distance(kind: str | None) -> bool:
    return kind == "short_distance_weight"


def _infer_fields(kind: str | None, sets: Iterable[dict[str, Any]]) -> tuple[str, ...]:
    if kind in TYPE_FIELDS:
        return TYPE_FIELDS[kind]
    sets = list(sets)
    fields = tuple(
        f
        for f, raw in (("weight", "weight_kg"), ("reps", "reps"), ("duration_seconds", "duration_seconds"), ("distance", "distance_meters"))
        if any(s.get(raw) is not None for s in sets)
    )
    return fields or ("weight", "reps")


def _set_label(s: dict[str, Any], fields: tuple[str, ...], weight_unit: str, distance_unit: str) -> str:
    parts = []
    if "weight" in fields and s.get("weight") is not None:
        parts.append(f"{_fmt(s['weight'])} {weight_unit}")
    if "distance" in fields and s.get("distance") is not None:
        parts.append(f"{_fmt(s['distance'])} {distance_unit}")
    label = " × ".join(parts)
    if "reps" in fields and s.get("reps") is not None:
        label = f"{label} × {s['reps']}" if label else f"{s['reps']} reps"
    if "duration_seconds" in fields and s.get("duration_seconds"):
        m, sec = divmod(int(s["duration_seconds"]), 60)
        dur = f"{m}:{sec:02d}"
        label = f"{label} · {dur}" if label else dur
    return label


def _to_display(raw: dict[str, Any], units: Units, kind: str | None) -> dict[str, Any]:
    """Convert an API set (kg/meters) to display units."""
    dist = raw.get("distance_meters")
    if dist is not None and not _short_distance(kind):
        dist = units.distance(dist)
    return {
        "type": raw.get("type") if raw.get("type") in SET_TYPES else "normal",
        "weight": units.weight(raw.get("weight_kg")),
        "reps": raw.get("reps"),
        "duration_seconds": raw.get("duration_seconds"),
        "distance": dist,
        "rpe": raw.get("rpe") if raw.get("rpe") in RPE_VALUES else None,
    }


def previous_sets(workouts: Iterable[dict[str, Any]], template_id: str | None, title: str | None) -> list[dict[str, Any]]:
    """Sets of the most recent session of this exercise (workouts newest first)."""
    for w in workouts:
        for ex in w.get("exercises", []):
            if (template_id and ex.get("template_id") == template_id) or (not template_id and title and ex.get("title") == title):
                return ex.get("sets", [])
    return []


# ------------------------------------------------------------- building


def build_session(
    routine: dict[str, Any],
    templates: dict[str, dict[str, Any]],
    history: list[dict[str, Any]],
    units: Units,
    now: datetime,
    test_mode: bool = False,
) -> dict[str, Any]:
    """Create a session from a raw Hevy routine (API format)."""
    distance_unit = units.distance_unit
    exercises = []
    for ex in routine.get("exercises") or []:
        if not isinstance(ex, dict):
            continue
        tid = ex.get("exercise_template_id")
        template = templates.get(tid or "", {})
        kind = template.get("type")
        raw_sets = [s for s in ex.get("sets") or [] if isinstance(s, dict)] or [{"type": "normal"}]
        prev_raw = previous_sets(history, tid, ex.get("title"))
        fields = _infer_fields(kind, [*raw_sets, *prev_raw])
        ex_distance_unit = "m" if _short_distance(kind) else distance_unit

        prev_working = [p for p in prev_raw if p.get("type") != "warmup"]
        prev_warmup = [p for p in prev_raw if p.get("type") == "warmup"]
        counters = {"warmup": 0, "work": 0}
        sets = []
        for raw in raw_sets:
            planned = _to_display(raw, units, kind)
            bucket = "warmup" if planned["type"] == "warmup" else "work"
            pool = prev_warmup if bucket == "warmup" else prev_working
            prev = _to_display(pool[counters[bucket]], units, kind) if counters[bucket] < len(pool) else None
            counters[bucket] += 1

            rep_range = raw.get("rep_range") if isinstance(raw.get("rep_range"), dict) else None
            target = None
            if rep_range and rep_range.get("start") is not None:
                start, end = rep_range.get("start"), rep_range.get("end")
                target = f"{start}–{end}" if end not in (None, start) else str(start)

            current = dict(planned)
            for field in fields:  # empty routine values fall back to last time
                if current.get(field) is None and prev and prev.get(field) is not None:
                    current[field] = prev[field]
            if current.get("reps") is None and rep_range and rep_range.get("start") is not None and "reps" in fields:
                current["reps"] = rep_range.get("end") or rep_range.get("start")
            current["rpe"] = None
            sets.append(
                {
                    **current,
                    "done": False,
                    "completed_at": None,
                    "target": target,
                    "previous": _set_label(prev, fields, units.weight_unit, ex_distance_unit) if prev else None,
                }
            )

        rest = ex.get("rest_seconds")
        exercises.append(
            {
                "template_id": tid,
                "title": ex.get("title") or template.get("title") or "Exercise",
                "kind": kind,
                "fields": list(fields),
                "distance_unit": ex_distance_unit,
                "rest_seconds": int(rest) if isinstance(rest, (int, float)) and rest >= 0 else DEFAULT_REST,
                "notes": ex.get("notes") or None,
                "superset_id": ex.get("superset_id"),
                "muscle_group": template.get("muscle_group"),
                "sets": sets,
            }
        )
    if not exercises:
        raise SessionError("empty_routine")

    session = {
        "id": uuid.uuid4().hex,
        "routine_id": routine.get("id"),
        "title": routine.get("title") or "Workout",
        "started_at": now.isoformat(),
        "test_mode": bool(test_mode),
        "revision": 0,
        "weight_unit": units.weight_unit,
        "distance_unit": distance_unit,
        "exercises": exercises,
        "current": None,
        "rest": None,
    }
    session["current"] = next_open_set(session)
    return session


# ------------------------------------------------------------ navigation


def next_open_set(session: dict[str, Any], after: tuple[int, int] | None = None) -> list[int] | None:
    """The next set that is not done, searching forward from `after` and wrapping around.

    Supersets alternate: after a set of exercise A in superset 1, the next open set of exercise B
    in the same superset comes first.
    """
    exercises = session["exercises"]
    order = [(ei, si) for ei, ex in enumerate(exercises) for si in range(len(ex["sets"]))]
    if not order:
        return None

    if after is not None:
        ei, _si = after
        group = exercises[ei].get("superset_id") if ei < len(exercises) else None
        if group is not None:
            members = [i for i, ex in enumerate(exercises) if ex.get("superset_id") == group]
            pos = members.index(ei) if ei in members else -1
            for i in members[pos + 1 :] + members[: pos + 1]:
                for si, s in enumerate(exercises[i]["sets"]):
                    if not s["done"]:
                        return [i, si]
        try:
            start = order.index(tuple(after)) + 1
        except ValueError:
            start = 0
        order = order[start:] + order[:start]

    for ei, si in order:
        if not exercises[ei]["sets"][si]["done"]:
            return [ei, si]
    return None


def _get_set(session: dict[str, Any], ei: int, si: int) -> dict[str, Any]:
    try:
        if ei < 0 or si < 0:
            raise IndexError
        return session["exercises"][ei]["sets"][si]
    except (IndexError, KeyError) as err:
        raise SessionError("invalid_set") from err


def _bump(session: dict[str, Any]) -> None:
    session["revision"] = int(session.get("revision", 0)) + 1


# ------------------------------------------------------------ mutations


def update_set(session: dict[str, Any], ei: int, si: int, changes: dict[str, Any]) -> dict[str, Any]:
    s = _get_set(session, ei, si)
    for key in EDITABLE:
        if key in changes:
            value = changes[key]
            if key == "type" and value not in SET_TYPES:
                raise SessionError("invalid_set_type")
            if key == "rpe" and value is not None and float(value) not in RPE_VALUES:
                raise SessionError("invalid_rpe")
            s[key] = value
    _bump(session)
    return s


def complete_set(session: dict[str, Any], ei: int, si: int, now: datetime, changes: dict[str, Any] | None = None) -> int:
    """Mark a set as done (optionally with final values) and start the rest timer. Returns rest seconds."""
    if changes:
        update_set(session, ei, si, changes)
    s = _get_set(session, ei, si)
    ex = session["exercises"][ei]
    if not any(s.get(f) is not None for f in ex["fields"]):
        raise SessionError("set_empty")
    s["done"] = True
    s["completed_at"] = now.isoformat()
    session["current"] = next_open_set(session, (ei, si))

    rest = int(ex.get("rest_seconds") or 0)
    # In a superset you rest only after the last exercise of the round.
    group = ex.get("superset_id")
    nxt = session["current"]
    if group is not None and nxt and session["exercises"][nxt[0]].get("superset_id") == group and nxt[0] > ei:
        rest = 0
    if rest > 0 and nxt is not None:
        start_rest(session, now, rest)
    else:
        session["rest"] = None
    _bump(session)
    return rest if session["rest"] else 0


def uncomplete_set(session: dict[str, Any], ei: int, si: int) -> None:
    s = _get_set(session, ei, si)
    s["done"] = False
    s["completed_at"] = None
    session["current"] = [ei, si]
    session["rest"] = None
    _bump(session)


def start_rest(session: dict[str, Any], now: datetime, seconds: int) -> None:
    nxt = session.get("current")
    next_label = None
    exercise = None
    if nxt:
        ex = session["exercises"][nxt[0]]
        exercise = ex["title"]
        next_label = f"{ex['title']} · set {nxt[1] + 1}"
    session["rest"] = {
        "started_at": now.isoformat(),
        "ends_at": (now + timedelta(seconds=seconds)).isoformat(),
        "seconds": seconds,
        "exercise": exercise,
        "next": next_label,
    }


def adjust_rest(session: dict[str, Any], now: datetime, delta: int) -> None:
    rest = session.get("rest")
    if not rest:
        raise SessionError("no_rest")
    ends = datetime.fromisoformat(rest["ends_at"]) + timedelta(seconds=delta)
    if ends <= now:
        session["rest"] = None
    else:
        rest["ends_at"] = ends.isoformat()
        rest["seconds"] = max(0, int(rest["seconds"]) + delta)
    _bump(session)


def clear_rest(session: dict[str, Any]) -> None:
    session["rest"] = None
    _bump(session)


def add_set(session: dict[str, Any], ei: int) -> int:
    try:
        ex = session["exercises"][ei]
    except IndexError as err:
        raise SessionError("invalid_set") from err
    template = dict(ex["sets"][-1]) if ex["sets"] else {"type": "normal", "weight": None, "reps": None,
                                                          "duration_seconds": None, "distance": None}
    template.update({"done": False, "completed_at": None, "rpe": None, "previous": None, "target": template.get("target")})
    if template.get("type") == "warmup":
        template["type"] = "normal"
    ex["sets"].append(template)
    if session.get("current") is None:
        session["current"] = [ei, len(ex["sets"]) - 1]
    _bump(session)
    return len(ex["sets"]) - 1


def remove_set(session: dict[str, Any], ei: int, si: int) -> None:
    _get_set(session, ei, si)
    ex = session["exercises"][ei]
    if len(ex["sets"]) <= 1:
        raise SessionError("last_set")
    ex["sets"].pop(si)
    session["current"] = next_open_set(session)
    _bump(session)


def set_current(session: dict[str, Any], ei: int, si: int) -> None:
    _get_set(session, ei, si)
    session["current"] = [ei, si]
    _bump(session)


# ------------------------------------------------------------ summary / export


def progress(session: dict[str, Any]) -> dict[str, int]:
    sets = [s for ex in session["exercises"] for s in ex["sets"]]
    return {"done": sum(1 for s in sets if s["done"]), "total": len(sets)}


def to_api_workout(session: dict[str, Any], units: Units, end: datetime) -> dict[str, Any]:
    """The POST /v1/workouts body (without the outer "workout" key). Only completed sets are sent."""
    exercises = []
    for ex in session["exercises"]:
        done = [s for s in ex["sets"] if s["done"]]
        if not done or not ex.get("template_id"):
            continue
        fields = set(ex["fields"])
        short = ex.get("distance_unit") == "m"
        sets = []
        for s in done:
            weight = s.get("weight") if "weight" in fields else None
            dist = s.get("distance") if "distance" in fields else None
            if weight is not None:
                weight = round(float(weight) if units.metric else float(weight) / KG_TO_LBS, 2)
            if dist is not None:
                dist = round(float(dist) if short else float(dist) / (M_TO_KM if units.metric else M_TO_MI))
            sets.append(
                {
                    "type": s.get("type") or "normal",
                    "weight_kg": weight,
                    "reps": s.get("reps") if "reps" in fields else None,
                    "distance_meters": dist,
                    "duration_seconds": s.get("duration_seconds") if "duration_seconds" in fields else None,
                    "rpe": s.get("rpe"),
                }
            )
        exercises.append(
            {
                "exercise_template_id": ex["template_id"],
                "superset_id": ex.get("superset_id"),
                "notes": ex.get("notes"),
                "sets": sets,
            }
        )
    if not exercises:
        raise SessionError("nothing_done")
    workout = {
        "title": session["title"],
        "description": "Logged with Home Assistant",
        "start_time": session["started_at"],
        "end_time": end.isoformat(),
        "is_private": False,
        "exercises": exercises,
    }
    # Note: Hevy's POST /v1/workouts rejects routine_id ("Unrecognized key"), so it is not sent.
    return workout
