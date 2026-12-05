"""Live workout session manager: storage, rest timer and sending the result to Hevy."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import workout_session as ws
from .api import HevyApiError
from .const import DOMAIN
from .processing import parse_dt

if TYPE_CHECKING:
    from .coordinator import HevyCoordinator

_LOGGER = logging.getLogger(__name__)

SESSION_STORAGE_VERSION = 1
EVENT_REST_FINISHED = f"{DOMAIN}_rest_finished"
EVENT_WORKOUT_STARTED = f"{DOMAIN}_workout_started"
EVENT_WORKOUT_FINISHED = f"{DOMAIN}_workout_finished"
# A workout that was sent but whose answer got lost is matched by start time within this window.
MATCH_WINDOW = timedelta(minutes=1)


class WorkoutSessionManager:
    """Holds at most one active workout per config entry."""

    def __init__(self, hass: HomeAssistant, coordinator: HevyCoordinator, entry_id: str) -> None:
        self.hass = hass
        self.coordinator = coordinator
        self._store: Store[dict[str, Any]] = Store(hass, SESSION_STORAGE_VERSION, f"{DOMAIN}.{entry_id}.session")
        self.session: dict[str, Any] | None = None
        self.last_result: dict[str, Any] | None = None
        self._listeners: list[CALLBACK_TYPE] = []
        self._rest_unsub: CALLBACK_TYPE | None = None

    # ----------------------------------------------------------- lifecycle

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.session = data.get("session")
        self.last_result = data.get("last_result")
        self._schedule_rest()

    async def async_flush(self) -> None:
        await self._store.async_save({"session": self.session, "last_result": self.last_result})

    @callback
    def async_shutdown(self) -> None:
        if self._rest_unsub:
            self._rest_unsub()
            self._rest_unsub = None

    @callback
    def async_add_listener(self, update: CALLBACK_TYPE) -> Callable[[], None]:
        self._listeners.append(update)

        def remove() -> None:
            if update in self._listeners:
                self._listeners.remove(update)

        return remove

    @callback
    def _changed(self) -> None:
        self._schedule_rest()
        self._store.async_delay_save(lambda: {"session": self.session, "last_result": self.last_result}, 1)
        for update in list(self._listeners):
            update()

    def _require(self) -> dict[str, Any]:
        if self.session is None:
            raise ws.SessionError("no_session")
        return self.session

    # ----------------------------------------------------------- rest timer

    @callback
    def _schedule_rest(self) -> None:
        if self._rest_unsub:
            self._rest_unsub()
            self._rest_unsub = None
        rest = (self.session or {}).get("rest")
        if not rest:
            return
        ends = parse_dt(rest.get("ends_at"))
        if ends is None:
            return
        if ends <= dt_util.utcnow():
            self._rest_done(dt_util.utcnow())
            return
        self._rest_unsub = async_track_point_in_utc_time(self.hass, self._rest_done, dt_util.as_utc(ends))

    @callback
    def _rest_done(self, _now: datetime) -> None:
        self._rest_unsub = None
        if not self.session or not self.session.get("rest"):
            return
        rest = self.session["rest"]
        self.hass.bus.async_fire(
            EVENT_REST_FINISHED,
            {"title": self.session["title"], "exercise": rest.get("exercise"), "next": rest.get("next")},
        )
        ws.clear_rest(self.session)
        self._changed()

    # ----------------------------------------------------------- operations

    async def async_start(self, routine_id: str, test_mode: bool = False, replace: bool = False) -> dict[str, Any]:
        if self.session is not None and not replace:
            raise ws.SessionError("workout_active")
        try:
            routines = await self.coordinator.client.get_routines()
            await self.coordinator.async_ensure_templates()
        except HevyApiError as err:
            raise ws.SessionError("api_error", str(err)) from err
        routine = next((r for r in routines if str(r.get("id")) == str(routine_id)), None)
        if routine is None:
            raise ws.SessionError("unknown_routine")
        self.session = ws.build_session(
            routine,
            self.coordinator.templates,
            self.coordinator.workouts,
            self.coordinator.units,
            dt_util.now(),
            test_mode,
        )
        self.last_result = None
        self.hass.bus.async_fire(EVENT_WORKOUT_STARTED, {"title": self.session["title"], "test_mode": test_mode})
        self._changed()
        return self.session

    @callback
    def update_set(self, ei: int, si: int, changes: dict[str, Any]) -> None:
        ws.update_set(self._require(), ei, si, changes)
        self._changed()

    @callback
    def complete_set(self, ei: int | None, si: int | None, changes: dict[str, Any]) -> int:
        session = self._require()
        if ei is None or si is None:
            if not session.get("current"):
                raise ws.SessionError("all_done")
            ei, si = session["current"]
        rest = ws.complete_set(session, ei, si, dt_util.now(), changes)
        self._changed()
        return rest

    @callback
    def uncomplete_set(self, ei: int, si: int) -> None:
        ws.uncomplete_set(self._require(), ei, si)
        self._changed()

    @callback
    def adjust_rest(self, delta: int) -> None:
        ws.adjust_rest(self._require(), dt_util.now(), delta)
        self._changed()

    @callback
    def skip_rest(self) -> None:
        ws.clear_rest(self._require())
        self._changed()

    @callback
    def add_set(self, ei: int) -> None:
        ws.add_set(self._require(), ei)
        self._changed()

    @callback
    def remove_set(self, ei: int, si: int) -> None:
        ws.remove_set(self._require(), ei, si)
        self._changed()

    @callback
    def set_current(self, ei: int, si: int) -> None:
        ws.set_current(self._require(), ei, si)
        self._changed()

    @callback
    def cancel(self) -> None:
        self._require()
        self.session = None
        self._changed()

    async def async_finish(self) -> dict[str, Any]:
        """Send the completed sets to Hevy (or only build them in test mode) and end the session."""
        session = self._require()
        end = dt_util.now()
        workout = ws.to_api_workout(session, self.coordinator.units, end)
        progress = ws.progress(session)

        if session.get("test_mode"):
            result = {"test_mode": True, "workout_id": None, "title": session["title"], "sets": progress["done"], "workout": workout}
        else:
            if session.get("submit_attempted"):
                existing = await self._find_sent()
                if existing:
                    return self._finish_with({"test_mode": False, "workout_id": existing["id"], "title": existing["title"],
                                              "sets": progress["done"], "recovered": True})
            session["submit_attempted"] = True
            self._changed()
            try:
                created = await self.coordinator.client.create_workout(workout)
            except HevyApiError as err:
                session["last_error"] = str(err)
                self._changed()
                raise ws.SessionError("log_failed", str(err)) from err
            self.coordinator.add_workout(created)
            result = {"test_mode": False, "workout_id": created.get("id"), "title": session["title"], "sets": progress["done"]}
            self.hass.async_create_task(self.coordinator.async_request_refresh())
        return self._finish_with(result)

    def _finish_with(self, result: dict[str, Any]) -> dict[str, Any]:
        summary = {k: v for k, v in result.items() if k != "workout"}
        summary["finished_at"] = dt_util.now().isoformat()
        self.last_result = summary
        self.session = None
        self.hass.bus.async_fire(EVENT_WORKOUT_FINISHED, summary)
        self._changed()
        return result

    async def _find_sent(self) -> dict[str, Any] | None:
        """After a failed or unclear submit: check whether Hevy has the workout anyway."""
        session = self._require()
        started = parse_dt(session["started_at"])
        try:
            await self.coordinator.async_refresh()
        except Exception:  # noqa: BLE001 - a failed refresh just means we cannot tell
            return None
        for w in self.coordinator.workouts[:20]:
            start = parse_dt(w["start_time"])
            if started and start and abs(start - started) <= MATCH_WINDOW and w["title"] == session["title"]:
                return w
        return None

    # ----------------------------------------------------------- state for entities

    def routines(self) -> list[dict[str, Any]]:
        return [
            {"id": r["id"], "title": r["title"], "exercises": len(r.get("exercises", [])), "folder_id": r.get("folder_id")}
            for r in self.coordinator.routines
        ]
