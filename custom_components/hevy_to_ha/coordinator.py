"""Data coordinator: full history on first run, incremental sync afterwards."""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import HevyApiClient, HevyApiError, HevyAuthError
from .const import (
    BODY_REFRESH_HOURS,
    CONF_SCAN_INTERVAL,
    CONF_STATISTICS,
    CONF_UNIT_SYSTEM,
    DEFAULT_SCAN_INTERVAL,
    DEFAULT_STATISTICS,
    DOMAIN,
    ROUTINES_REFRESH_HOURS,
    STORAGE_VERSION,
    TEMPLATES_REFRESH_HOURS,
    UNIT_IMPERIAL,
)
from .processing import (
    Units,
    apply_events,
    compute,
    normalize_routine,
    normalize_template,
    normalize_workout,
    parse_dt,
    sort_workouts,
)

_LOGGER = logging.getLogger(__name__)

# Re-read events slightly before the last sync to cover clock skew.
EVENT_OVERLAP = timedelta(minutes=5)


class HevyCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Keeps the complete Hevy workout history and derived data."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, client: HevyApiClient) -> None:
        minutes = entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)
        super().__init__(
            hass,
            _LOGGER,
            name=DOMAIN,
            config_entry=entry,
            update_interval=timedelta(minutes=minutes),
        )
        self.client = client
        self.units = Units(metric=entry.options.get(CONF_UNIT_SYSTEM) != UNIT_IMPERIAL)
        self.statistics_enabled = entry.options.get(CONF_STATISTICS, DEFAULT_STATISTICS)
        self.account: dict[str, Any] = {}
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, f"{DOMAIN}.{entry.entry_id}")
        self._db: dict[str, Any] = {}
        self._force_full = False
        self.history_changed = False
        self.last_sync_report: dict[str, Any] = {}
        # Live workout session; set up in __init__.async_setup_entry.
        self.session: Any = None

    # ----------------------------------------------------------- storage

    @property
    def workouts(self) -> list[dict[str, Any]]:
        """All stored workouts, newest first."""
        return sort_workouts(self._db.get("workouts", {}).values())

    @property
    def body_entries(self) -> list[dict[str, Any]]:
        return self._db.get("body", [])

    @property
    def routines(self) -> list[dict[str, Any]]:
        """Cached routines (id, title, exercise names)."""
        return self._db.get("routines", [])

    @property
    def templates(self) -> dict[str, dict[str, Any]]:
        """Cached exercise templates by id."""
        return self._db.get("templates", {})

    async def async_ensure_templates(self) -> None:
        """Load the template catalogue now if it was never fetched."""
        if not self.templates:
            await self._refresh_templates(force=True)

    def add_workout(self, raw: dict[str, Any]) -> bool:
        """Store a workout returned by the API right away (e.g. after logging one)."""
        workout = normalize_workout(raw)
        if workout is None:
            return False
        self._db["workouts"][workout["id"]] = workout
        self.history_changed = True
        self._save()
        return True

    async def async_load(self) -> None:
        self._db = await self._store.async_load() or {}
        self._db.setdefault("workouts", {})
        try:
            self.account = await self.client.get_user_info()
        except HevyAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except HevyApiError:
            self.account = self._db.get("account", {})
        else:
            self._db["account"] = self.account

    def _save(self) -> None:
        self._store.async_delay_save(lambda: self._db, 5)

    async def async_flush(self) -> None:
        """Write the history to disk now (on unload and after a full import)."""
        await self._store.async_save(self._db)

    async def async_request_full_resync(self) -> None:
        """Throw away the local history and download everything again."""
        self._force_full = True
        await self.async_request_refresh()

    # -------------------------------------------------------------- sync

    def _due(self, key: str, hours: int) -> bool:
        ts = parse_dt(self._db.get(key))
        return ts is None or dt_util.utcnow() - ts > timedelta(hours=hours)

    async def _full_sync(self) -> None:
        started = dt_util.utcnow()
        raw = await self.client.get_all_workouts()
        workouts = {}
        for item in raw:
            w = normalize_workout(item)
            if w:
                workouts[w["id"]] = w
        self._db["workouts"] = workouts
        self._db["last_sync"] = started.isoformat()
        self._db["full_sync"] = started.isoformat()
        self.history_changed = True
        self.last_sync_report = {"type": "full", "workouts": len(workouts), "at": started.isoformat()}
        _LOGGER.info("Hevy: imported %d workouts (full history)", len(workouts))

    async def _incremental_sync(self) -> None:
        started = dt_util.utcnow()
        since = parse_dt(self._db.get("last_sync")) or started
        events = await self.client.get_workout_events((since - EVENT_OVERLAP).isoformat())
        updated, deleted = apply_events(self._db["workouts"], events)
        self._db["last_sync"] = started.isoformat()
        if updated or deleted:
            self.history_changed = True
            _LOGGER.debug("Hevy: %d workouts updated, %d deleted", updated, deleted)
        self.last_sync_report = {"type": "incremental", "updated": updated, "deleted": deleted, "at": started.isoformat()}

    async def _refresh_templates(self, force: bool = False) -> None:
        if not force and not self._due("templates_at", TEMPLATES_REFRESH_HOURS):
            return
        templates = {}
        for raw in await self.client.get_exercise_templates():
            parsed = normalize_template(raw)
            if parsed:
                templates[parsed[0]] = parsed[1]
        if templates:
            self._db["templates"] = templates
            self._db["templates_at"] = dt_util.utcnow().isoformat()

    async def async_refresh_routines(self) -> None:
        """Fetch the routines now (e.g. right after creating one in the Hevy app)."""
        await self._refresh_routines(force=True)
        self._save()
        if self.data is not None:
            self.async_update_listeners()

    async def _refresh_routines(self, force: bool = False) -> None:
        if not force and not self._due("routines_at", ROUTINES_REFRESH_HOURS):
            return
        routines = [r for r in (normalize_routine(x) for x in await self.client.get_routines()) if r]
        self._db["routines"] = routines
        self._db["routines_at"] = dt_util.utcnow().isoformat()

    async def _refresh_body(self) -> None:
        if not self._due("body_at", BODY_REFRESH_HOURS):
            return
        entries = await self.client.get_body_measurements()
        if len(entries) != len(self._db.get("body", [])):
            self.history_changed = True
        self._db["body"] = entries
        self._db["body_at"] = dt_util.utcnow().isoformat()

    async def _async_update_data(self) -> dict[str, Any]:
        self.history_changed = False
        try:
            if self._force_full or not self._db.get("full_sync"):
                self._force_full = False
                await self._full_sync()
                await self.async_flush()
            else:
                await self._incremental_sync()

            # Refresh the template catalogue when a workout uses an unknown (e.g. new custom) exercise.
            known = self._db.get("templates", {})
            unknown = any(
                ex.get("template_id") and ex["template_id"] not in known
                for w in self._db["workouts"].values()
                for ex in w["exercises"]
            )
            await self._refresh_templates(force=unknown and self._due("templates_forced_at", 1))
            if unknown:
                self._db["templates_forced_at"] = dt_util.utcnow().isoformat()

            for refresh in (self._refresh_routines, self._refresh_body):
                try:
                    await refresh()
                except HevyAuthError:
                    raise
                except HevyApiError as err:
                    _LOGGER.warning("Hevy: %s failed: %s", refresh.__name__, err)

            count = await self.client.get_workout_count()
        except HevyAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except HevyApiError as err:
            raise UpdateFailed(str(err)) from err

        self._save()
        now = dt_util.now()
        data = compute(
            self.workouts,
            self._db.get("templates", {}),
            self._db.get("routines", []),
            self.body_entries,
            self.units,
            now,
            dt_util.get_default_time_zone(),
            count,
        )
        data["sync"] = {
            "last_sync": self._db.get("last_sync"),
            "full_sync": self._db.get("full_sync"),
            "report": self.last_sync_report,
            "api_count": count,
            "stored": len(self._db["workouts"]),
        }
        if (
            count != len(self._db["workouts"])
            and self.last_sync_report.get("type") == "incremental"
            and self._due("full_sync", 24)
        ):
            # Out of sync (e.g. events missed while offline for a long time): heal with a full sync next time.
            _LOGGER.info("Hevy: stored %d workouts but API reports %d; scheduling full resync", len(self._db["workouts"]), count)
            self._force_full = True
        return data

    def workout_by_id(self, workout_id: str) -> dict[str, Any] | None:
        return self._db.get("workouts", {}).get(workout_id)

    def workouts_between(self, start: datetime, end: datetime) -> list[dict[str, Any]]:
        out = []
        for w in self._db.get("workouts", {}).values():
            dt = parse_dt(w["start_time"])
            if dt and start <= dt < end:
                out.append(w)
        return sort_workouts(out)
