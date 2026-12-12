"""Pure data processing for Hevy workouts.

This module has no Home Assistant imports so it can be unit tested directly.
Weights and distances are stored in kg / metres (as the API delivers them) and
only converted when results are produced.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, tzinfo
from typing import Any

from .const import BODY_MEASUREMENT_FIELDS

KG_TO_LBS = 2.20462
M_TO_KM = 0.001
M_TO_MI = 0.000621371
WORKING_SETS = ("normal", "dropset", "failure")
MUSCLE_DUE_THRESHOLD_DAYS = 3
MUSCLE_LOAD_PERIODS = {"7d": timedelta(days=7), "30d": timedelta(days=30)}
SECONDARY_MUSCLE_FACTOR = 0.5
BODY_HISTORY_IN_ATTRIBUTES = 30


# --------------------------------------------------------------- parsing


def parse_dt(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _int(value: Any) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return int(value)


def normalize_workout(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Reduce an API workout to the fields we use."""
    wid = raw.get("id")
    start = parse_dt(raw.get("start_time"))
    if not wid or start is None:
        return None
    exercises = []
    for ex in raw.get("exercises") or []:
        if not isinstance(ex, dict):
            continue
        sets = []
        for s in ex.get("sets") or []:
            if not isinstance(s, dict):
                continue
            sets.append(
                {
                    "type": s.get("type") or "normal",
                    "weight_kg": _num(s.get("weight_kg")),
                    "reps": _int(s.get("reps")),
                    "distance_meters": _num(s.get("distance_meters")),
                    "duration_seconds": _int(s.get("duration_seconds")),
                    "rpe": _num(s.get("rpe")),
                }
            )
        exercises.append(
            {
                "title": ex.get("title") or "Unknown",
                "template_id": ex.get("exercise_template_id"),
                "notes": ex.get("notes") or None,
                "superset_id": ex.get("superset_id"),
                "sets": sets,
            }
        )
    return {
        "id": str(wid),
        "title": raw.get("title") or "Workout",
        "description": raw.get("description") or "",
        "routine_id": raw.get("routine_id"),
        "start_time": raw.get("start_time"),
        "end_time": raw.get("end_time"),
        "updated_at": raw.get("updated_at"),
        "exercises": exercises,
    }


def normalize_template(raw: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    tid = raw.get("id")
    if not tid:
        return None
    return str(tid), {
        "title": raw.get("title"),
        "muscle_group": raw.get("primary_muscle_group"),
        "secondary_muscle_groups": list(raw.get("secondary_muscle_groups") or []),
        "equipment": raw.get("equipment"),
        "type": raw.get("type"),
        "is_custom": bool(raw.get("is_custom")),
    }


def normalize_routine(raw: dict[str, Any]) -> dict[str, Any] | None:
    rid = raw.get("id")
    if not rid:
        return None
    return {
        "id": str(rid),
        "title": raw.get("title") or "Untitled",
        "folder_id": raw.get("folder_id"),
        "exercises": [ex.get("title") for ex in raw.get("exercises") or [] if isinstance(ex, dict) and ex.get("title")],
    }


def sort_workouts(workouts: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Newest first."""
    return sorted(workouts, key=lambda w: parse_dt(w["start_time"]) or datetime.min, reverse=True)


def apply_events(store: dict[str, dict[str, Any]], events: Iterable[dict[str, Any]]) -> tuple[int, int]:
    """Apply /workouts/events to the workout store. Returns (updated, deleted)."""
    updated = deleted = 0
    for ev in events:
        kind = ev.get("type")
        if kind == "updated" and isinstance(ev.get("workout"), dict):
            w = normalize_workout(ev["workout"])
            if w:
                store[w["id"]] = w
                updated += 1
        elif kind == "deleted":
            wid = ev.get("id") or (ev.get("workout") or {}).get("id")
            if wid and store.pop(str(wid), None) is not None:
                deleted += 1
    return updated, deleted


# ----------------------------------------------------------------- units


@dataclass(frozen=True)
class Units:
    metric: bool = True

    @property
    def weight_unit(self) -> str:
        return "kg" if self.metric else "lbs"

    @property
    def distance_unit(self) -> str:
        return "km" if self.metric else "mi"

    def weight(self, kg: float | None, digits: int = 2) -> float | None:
        if kg is None:
            return None
        return round(kg if self.metric else kg * KG_TO_LBS, digits)

    def distance(self, meters: float | None, digits: int = 2) -> float | None:
        if meters is None:
            return None
        return round(meters * (M_TO_KM if self.metric else M_TO_MI), digits)


# --------------------------------------------------------------- helpers


def _fmt_num(value: float) -> str:
    return f"{value:g}" if value == int(value) else f"{value:.2f}".rstrip("0").rstrip(".")


def format_duration(seconds: int | None) -> str:
    if not seconds:
        return "0s"
    m, s = divmod(int(seconds), 60)
    return f"{m}m {s:02d}s" if m else f"{s}s"


def best_set_string(sets: list[dict[str, Any]], units: Units) -> str:
    if not sets:
        return "No sets"
    has_weight = any(s.get("weight_kg") is not None for s in sets)
    has_distance = any(s.get("distance_meters") is not None for s in sets)
    if has_distance and not has_weight:
        best = max(sets, key=lambda s: s.get("distance_meters") or 0)
        dist = units.distance(best.get("distance_meters"))
        if best.get("duration_seconds"):
            return f"{_fmt_num(dist or 0)} {units.distance_unit} in {format_duration(best['duration_seconds'])}"
        return f"{_fmt_num(dist or 0)} {units.distance_unit}"
    if not has_weight and any(s.get("duration_seconds") for s in sets):
        return format_duration(max(s.get("duration_seconds") or 0 for s in sets))
    best = max(sets, key=lambda s: (s.get("weight_kg") or 0, s.get("reps") or 0))
    weight = units.weight(best.get("weight_kg"))
    reps = best.get("reps")
    if weight is not None and reps:
        return f"{_fmt_num(weight)} {units.weight_unit} × {reps}"
    if weight is not None:
        return f"{_fmt_num(weight)} {units.weight_unit}"
    if reps:
        return f"{reps} reps"
    return "No data"


def workout_volume_kg(workout: dict[str, Any]) -> float:
    total = 0.0
    for ex in workout["exercises"]:
        for s in ex["sets"]:
            if s.get("weight_kg") is not None and s.get("reps") is not None:
                total += s["weight_kg"] * s["reps"]
    return total


def workout_duration_minutes(workout: dict[str, Any]) -> float | None:
    start, end = parse_dt(workout.get("start_time")), parse_dt(workout.get("end_time"))
    if start is None or end is None:
        return None
    return round((end - start).total_seconds() / 60, 1)


def _convert_sets(sets: list[dict[str, Any]], units: Units) -> list[dict[str, Any]]:
    return [
        {
            "type": s.get("type", "normal"),
            "weight": units.weight(s.get("weight_kg")),
            "weight_unit": units.weight_unit,
            "reps": s.get("reps"),
            "duration_seconds": s.get("duration_seconds"),
            "distance": units.distance(s.get("distance_meters")),
            "distance_unit": units.distance_unit,
            "rpe": s.get("rpe"),
        }
        for s in sets
    ]


def exercise_summary(ex: dict[str, Any], units: Units) -> dict[str, Any]:
    sets = ex["sets"]
    reps = sum(s.get("reps") or 0 for s in sets)
    dur = sum(s.get("duration_seconds") or 0 for s in sets)
    dist_m = sum(s.get("distance_meters") or 0 for s in sets if s.get("distance_meters") is not None)
    has_dist = any(s.get("distance_meters") is not None for s in sets)
    return {
        "name": ex["title"],
        "exercise_template_id": ex.get("template_id"),
        "sets": _convert_sets(sets, units),
        "best_set": best_set_string(sets, units),
        "total_reps": reps or None,
        "total_duration_seconds": dur or None,
        "total_distance": units.distance(dist_m) if has_dist else None,
        "distance_unit": units.distance_unit if has_dist else None,
        "notes": ex.get("notes"),
    }


# ------------------------------------------------------------------ streak


def current_streak(dates: set[date], today: date) -> int:
    """Consecutive days with workouts, allowing one rest day between sessions."""
    if not dates:
        return 0
    ordered = sorted(dates, reverse=True)
    if ordered[0] not in (today, today - timedelta(days=1)):
        return 0
    streak = (today - ordered[0]).days + 1
    last = ordered[0]
    for d in ordered[1:]:
        gap = (last - d).days
        if gap > 2:
            break
        streak += gap
        last = d
    return streak


# ---------------------------------------------------------------- compute


def compute(
    workouts: list[dict[str, Any]],
    templates: dict[str, dict[str, Any]],
    routines: list[dict[str, Any]],
    body_entries: list[dict[str, Any]],
    units: Units,
    now: datetime,
    tz: tzinfo,
    workout_count: int | None = None,
) -> dict[str, Any]:
    """Compute everything the entities need from the full workout history.

    ``workouts`` must be sorted newest first; ``now`` must be timezone aware.
    """
    local = lambda dt: dt.astimezone(tz)  # noqa: E731
    today = local(now).date()
    week_ago = now - timedelta(days=7)
    wu = units.weight_unit

    parsed = [(w, parse_dt(w["start_time"])) for w in workouts]
    parsed = [(w, dt) for w, dt in parsed if dt is not None]
    last = parsed[0][0] if parsed else None
    last_dt = parsed[0][1] if parsed else None

    # --- history: dates + per-day summaries (all workouts, compact)
    summaries: dict[str, dict[str, Any]] = {}
    dates: set[date] = set()
    for w, dt in reversed(parsed):  # oldest first so same-day titles keep order
        day = local(dt).date()
        dates.add(day)
        key = day.isoformat()
        vol = units.weight(workout_volume_kg(w), 1) or 0.0
        dur = workout_duration_minutes(w) or 0.0
        sets = sum(len(ex["sets"]) for ex in w["exercises"])
        if key in summaries:
            s = summaries[key]
            s["title"] = f"{s['title']} + {w['title']}"
            s["duration_minutes"] = round(s["duration_minutes"] + dur, 1)
            s["total_volume"] = round(s["total_volume"] + vol, 1)
            s["exercise_count"] += len(w["exercises"])
            s["set_count"] += sets
            s["workouts"] += 1
        else:
            summaries[key] = {
                "title": w["title"],
                "duration_minutes": dur,
                "total_volume": vol,
                "total_volume_unit": wu,
                "exercise_count": len(w["exercises"]),
                "set_count": sets,
                "workouts": 1,
            }

    weekly = [(w, dt) for w, dt in parsed if dt > week_ago]

    # --- last workout
    last_summary: dict[str, Any] = {}
    if last:
        last_summary = {
            "id": last["id"],
            "title": last["title"],
            "date": last["start_time"],
            "end_time": last["end_time"],
            "description": last["description"] or None,
            "duration_minutes": workout_duration_minutes(last),
            "total_volume": units.weight(workout_volume_kg(last), 1),
            "total_volume_unit": wu,
            "exercise_count": len(last["exercises"]),
            "set_count": sum(len(ex["sets"]) for ex in last["exercises"]),
            "exercises": [exercise_summary(ex, units) for ex in last["exercises"]],
        }

    return {
        "workout_count": workout_count if workout_count is not None else len(parsed),
        "history_count": len(parsed),
        "first_workout_date": parsed[-1][0]["start_time"] if parsed else None,
        "last_workout_date": last["start_time"] if last else None,
        "last_workout_title": last["title"] if last else None,
        "last_workout": last_summary,
        "weekly_workout_count": len(weekly),
        "worked_out_today": bool(last_dt and local(last_dt).date() == today),
        "worked_out_this_week": bool(weekly),
        "current_streak": current_streak(dates, today),
        "workout_dates": sorted(d.isoformat() for d in dates),
        "workout_summaries": summaries,
        "muscle_groups": _muscle_groups(parsed, templates, now),
        "weekly_volume": _weekly_volume(weekly, templates, units, now),
        "weekly_distance": _weekly_distance(weekly, units, now),
        "exercises": _exercises(parsed, templates, units),
        "next_workout": _next_workout(last, routines),
        "body": summarize_body(body_entries),
        "units": {"weight": wu, "distance": units.distance_unit},
    }


def _muscle_groups(parsed, templates, now: datetime) -> dict[str, Any]:
    last_trained: dict[str, datetime] = {}
    for w, dt in parsed:
        for ex in w["exercises"]:
            t = templates.get(ex.get("template_id") or "")
            if not t:
                continue
            for group in [t.get("muscle_group"), *t.get("secondary_muscle_groups", [])]:
                if group and (group not in last_trained or dt > last_trained[group]):
                    last_trained[group] = dt
    primary: list[str] = []
    secondary: list[str] = []
    if parsed:
        for ex in parsed[0][0]["exercises"]:
            t = templates.get(ex.get("template_id") or "")
            if not t:
                continue
            if t.get("muscle_group") and t["muscle_group"] not in primary:
                primary.append(t["muscle_group"])
            for g in t.get("secondary_muscle_groups", []):
                if g not in secondary:
                    secondary.append(g)
    days = {g: max(0, (now - dt).days) for g, dt in last_trained.items()}
    load: dict[str, Any] = {}
    load_exercises: dict[str, Any] = {}
    for key, period in MUSCLE_LOAD_PERIODS.items():
        load[key], load_exercises[key] = _muscle_load(parsed, templates, now - period)
    return {
        "last_workout_primary_groups": primary,
        "last_workout_secondary_groups": secondary,
        "last_workout_date": parsed[0][0]["start_time"] if parsed else None,
        "days_since_last": dict(sorted(days.items())),
        "muscles_due": sorted(g for g, d in days.items() if d >= MUSCLE_DUE_THRESHOLD_DAYS),
        "muscle_load": load,
        "muscle_load_exercises": load_exercises,
    }


def _muscle_load(parsed, templates, since: datetime) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]]]:
    """Working sets per muscle group since a moment: a primary muscle counts a set fully, a secondary one half."""
    sets: dict[str, float] = {}
    exercises: dict[str, dict[str, dict[str, Any]]] = {}
    total = 0
    workouts = 0
    for w, dt in parsed:
        if dt <= since:
            continue
        workouts += 1
        for ex in w["exercises"]:
            n = sum(1 for s in ex["sets"] if s.get("type", "normal") in WORKING_SETS)
            if not n:
                continue
            total += n
            t = templates.get(ex.get("template_id") or "")
            if not t:
                continue
            roles = [(t.get("muscle_group"), 1.0, "primary")]
            roles += [(g, SECONDARY_MUSCLE_FACTOR, "secondary") for g in t.get("secondary_muscle_groups", [])]
            seen: set[str] = set()
            for group, factor, role in roles:
                if not group or group in seen:
                    continue
                seen.add(group)
                sets[group] = sets.get(group, 0.0) + n * factor
                item = exercises.setdefault(group, {}).setdefault(ex["title"], {"exercise": ex["title"], "sets": 0, "role": role})
                item["sets"] += n
    summary = {
        "sets": {g: round(v, 1) for g, v in sorted(sets.items(), key=lambda kv: (-kv[1], kv[0]))},
        "total_sets": total,
        "workouts": workouts,
    }
    breakdown = {
        g: sorted(items.values(), key=lambda i: (i["role"] != "primary", -i["sets"], i["exercise"]))
        for g, items in sorted(exercises.items())
    }
    return summary, breakdown


def _weekly_volume(weekly, templates, units: Units, now: datetime) -> dict[str, Any]:
    by_group: dict[str, float] = {}
    breakdown: dict[str, list[dict[str, Any]]] = {}
    total = 0.0
    total_sets = 0
    for w, _dt in weekly:
        for ex in w["exercises"]:
            t = templates.get(ex.get("template_id") or "")
            group = t.get("muscle_group") if t else None
            if not group:
                continue
            vol = 0.0
            n = 0
            for s in ex["sets"]:
                if s.get("type", "normal") not in WORKING_SETS:
                    continue
                if s.get("weight_kg") is None or s.get("reps") is None:
                    continue
                vol += (units.weight(s["weight_kg"], 4) or 0) * s["reps"]
                n += 1
            if vol <= 0:
                continue
            by_group[group] = by_group.get(group, 0) + vol
            total += vol
            total_sets += n
            items = breakdown.setdefault(group, [])
            for item in items:
                if item["exercise"] == ex["title"]:
                    item["volume"] = round(item["volume"] + vol, 1)
                    item["sets"] += n
                    break
            else:
                items.append({"exercise": ex["title"], "volume": round(vol, 1), "sets": n})
    return {
        "total_volume": round(total, 1),
        "unit": units.weight_unit,
        "period_start": (now - timedelta(days=7)).isoformat(),
        "period_end": now.isoformat(),
        "total_sets": total_sets,
        "total_workouts": len(weekly),
        "muscle_groups": {g: round(v, 1) for g, v in by_group.items()},
        "exercise_breakdown": breakdown,
    }


def _weekly_distance(weekly, units: Units, now: datetime) -> dict[str, Any]:
    per_ex: dict[str, float] = {}
    for w, _dt in weekly:
        for ex in w["exercises"]:
            for s in ex["sets"]:
                if s.get("type", "normal") in WORKING_SETS and s.get("distance_meters") is not None:
                    per_ex[ex["title"]] = per_ex.get(ex["title"], 0) + s["distance_meters"]
    return {
        "total_distance": units.distance(sum(per_ex.values())) or 0,
        "distance_unit": units.distance_unit,
        "exercise_breakdown": {k: units.distance(v) for k, v in per_ex.items()},
        "period_start": (now - timedelta(days=7)).isoformat(),
        "period_end": now.isoformat(),
    }


def _exercises(parsed, templates, units: Units) -> dict[str, dict[str, Any]]:
    """Per exercise: latest session plus all-time records."""
    out: dict[str, dict[str, Any]] = {}
    prs: dict[str, dict[str, Any]] = {}
    dist_prs: dict[str, float] = {}
    sessions: dict[str, int] = {}
    for w, _dt in parsed:  # newest first
        for ex in w["exercises"]:
            key = ex["title"].lower()
            sessions[key] = sessions.get(key, 0) + 1
            for s in ex["sets"]:
                wkg, reps = s.get("weight_kg"), s.get("reps") or 0
                if wkg is not None:
                    cur = prs.get(key)
                    if cur is None or wkg > cur["weight_kg"] or (wkg == cur["weight_kg"] and reps > cur["reps"]):
                        prs[key] = {"weight_kg": wkg, "reps": reps, "date": w["start_time"]}
                dm = s.get("distance_meters")
                if dm is not None and dm > dist_prs.get(key, -1):
                    dist_prs[key] = dm
            if key in out:
                continue
            sets = ex["sets"]
            weights = [s["weight_kg"] for s in sets if s.get("weight_kg")]
            dist_m = [s["distance_meters"] for s in sets if s.get("distance_meters") is not None]
            t = templates.get(ex.get("template_id") or "") or {}
            out[key] = {
                "display_name": ex["title"],
                "exercise_template_id": ex.get("template_id"),
                "muscle_group": t.get("muscle_group"),
                "secondary_muscles": t.get("secondary_muscle_groups"),
                "equipment": t.get("equipment"),
                "exercise_type": t.get("type"),
                "last_workout_date": w["start_time"],
                "last_workout_title": w["title"],
                "last_workout_sets": _convert_sets(sets, units),
                "best_set": best_set_string(sets, units),
                "total_sets": len(sets),
                "notes": ex.get("notes"),
                "weight": units.weight(weights[-1]) if weights else None,
                "max_weight": units.weight(max(weights)) if weights else None,
                "weight_unit": units.weight_unit,
                "total_reps": sum(s.get("reps") or 0 for s in sets) or None,
                "total_duration_seconds": sum(s.get("duration_seconds") or 0 for s in sets) or None,
                "distance": units.distance(sum(dist_m)) if dist_m else None,
                "distance_unit": units.distance_unit if dist_m else None,
                "has_weight": bool(weights),
                "has_distance": bool(dist_m),
            }
    for key, item in out.items():
        item["sessions"] = sessions.get(key, 0)
        pr = prs.get(key)
        if pr and item["has_weight"]:
            item["personal_record_weight"] = units.weight(pr["weight_kg"])
            item["personal_record_reps"] = pr["reps"]
            item["personal_record_date"] = pr["date"]
            item["estimated_1rm"] = (
                units.weight(pr["weight_kg"] * (1 + pr["reps"] / 30), 1) if pr["reps"] > 1 else units.weight(pr["weight_kg"])
            )
        if key in dist_prs and item["has_distance"]:
            item["personal_record_distance"] = units.distance(dist_prs[key])
            item["personal_record_distance_unit"] = units.distance_unit
    return out


def _next_workout(last: dict[str, Any] | None, routines: list[dict[str, Any]]) -> dict[str, Any]:
    base = {
        "routine_id": None,
        "routine_title": None,
        "last_workout_title": last["title"] if last else None,
        "last_workout_routine_id": last.get("routine_id") if last else None,
        "rotation_position": None,
        "rotation_total": len(routines),
        "exercises_preview": [],
    }
    if not routines:
        return {**base, "next_routine": "No routines configured"}
    idx = None
    if last and last.get("routine_id"):
        idx = next((i for i, r in enumerate(routines) if r["id"] == last["routine_id"]), None)
    if last and idx is None:
        return {**base, "next_routine": "No routine detected for last workout"}
    nxt = routines[0] if idx is None else routines[(idx + 1) % len(routines)]
    pos = 1 if idx is None else (idx + 1) % len(routines) + 1
    return {
        **base,
        "next_routine": nxt["title"],
        "routine_id": nxt["id"],
        "routine_title": nxt["title"],
        "rotation_position": pos,
        "exercises_preview": nxt["exercises"],
    }


def summarize_body(entries: Iterable[dict[str, Any]]) -> dict[str, Any]:
    entries = sorted((e for e in entries if isinstance(e.get("date"), str)), key=lambda e: e["date"], reverse=True)
    values: dict[str, dict[str, Any]] = {}
    for field in BODY_MEASUREMENT_FIELDS:
        logged = [(e["date"], e[field]) for e in entries if _num(e.get(field)) is not None]
        if not logged:
            continue
        (day, value), prev = logged[0], (logged[1] if len(logged) > 1 else None)
        values[field] = {
            "value": value,
            "date": day,
            "previous_value": prev[1] if prev else None,
            "previous_date": prev[0] if prev else None,
            "change": round(value - prev[1], 2) if prev else None,
            "history": [{"date": d, "value": v} for d, v in logged],
        }
    return {
        "latest_date": entries[0]["date"] if entries else None,
        "values": values,
        "history": entries[:BODY_HISTORY_IN_ATTRIBUTES],
        "count": len(entries),
    }
