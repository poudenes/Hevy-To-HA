"""Async client for the Hevy public API (https://api.hevyapp.com/docs)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
import logging
from typing import Any

import aiohttp

from .const import API_BASE_URL, API_MAX_PAGES, API_PAGE_SIZE, API_TEMPLATE_PAGE_SIZE, API_TIMEOUT

_LOGGER = logging.getLogger(__name__)


class HevyApiError(Exception):
    """Generic API failure."""


class HevyAuthError(HevyApiError):
    """The API key was rejected."""


class HevyNotFoundError(HevyApiError):
    """HTTP 404 (Hevy also uses this for pages past the end)."""


class HevyApiClient:
    """Thin wrapper around the Hevy REST API."""

    def __init__(self, api_key: str, session: aiohttp.ClientSession) -> None:
        self._api_key = api_key
        self._session = session

    async def _request(
        self,
        method: str,
        endpoint: str,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
    ) -> Any:
        url = f"{API_BASE_URL}{endpoint}"
        headers = {"api-key": self._api_key, "accept": "application/json"}
        # Never retry a POST: a timeout or 5xx may still have created the workout.
        retries = 3 if method == "GET" else 1
        for attempt in range(retries):
            try:
                async with asyncio.timeout(API_TIMEOUT):
                    async with self._session.request(method, url, headers=headers, params=params, json=json) as resp:
                        if resp.status in (401, 403):
                            raise HevyAuthError(f"Hevy rejected the API key (HTTP {resp.status})")
                        if resp.status == 404:
                            raise HevyNotFoundError(f"{endpoint} returned HTTP 404")
                        if resp.status == 429 or resp.status >= 500:
                            if attempt < retries - 1:
                                await asyncio.sleep(2 * (attempt + 1))
                                continue
                        if resp.status >= 400:
                            detail = ""
                            if resp.status < 500:
                                try:
                                    body = await resp.json(content_type=None)
                                except (aiohttp.ContentTypeError, ValueError):
                                    body = None
                                if isinstance(body, dict) and body.get("error"):
                                    detail = f": {body['error']}"
                            raise HevyApiError(f"{endpoint} returned HTTP {resp.status}{detail}")
                        return await resp.json(content_type=None)
            except TimeoutError as err:
                if attempt < retries - 1:
                    continue
                raise HevyApiError(f"Timeout calling {endpoint}") from err
            except aiohttp.ClientError as err:
                raise HevyApiError(f"Could not reach Hevy: {err}") from err
        raise HevyApiError(f"{endpoint} failed after retries")

    async def _paged(self, endpoint: str, key: str, page_size: int, extra: dict[str, Any] | None = None) -> AsyncIterator[dict[str, Any]]:
        """Yield items from every page of a paginated endpoint."""
        for page in range(1, API_MAX_PAGES + 1):
            params = {"page": page, "pageSize": page_size, **(extra or {})}
            try:
                data = await self._request("GET", endpoint, params)
            except HevyNotFoundError:
                return  # past the last page / nothing to return
            items = data.get(key) if isinstance(data, dict) else None
            if not items:
                return
            for item in items:
                if isinstance(item, dict):
                    yield item
            page_count = data.get("page_count") or 1
            if page >= page_count:
                return
            await asyncio.sleep(0.1)  # be gentle with the API

    # ------------------------------------------------------------------ calls

    async def get_user_info(self) -> dict[str, Any]:
        data = await self._request("GET", "/user/info")
        inner = data.get("data") if isinstance(data, dict) else None
        return inner if isinstance(inner, dict) else {}

    async def get_workout_count(self) -> int:
        data = await self._request("GET", "/workouts/count")
        return int(data.get("workout_count", 0)) if isinstance(data, dict) else 0

    async def get_all_workouts(self) -> list[dict[str, Any]]:
        return [w async for w in self._paged("/workouts", "workouts", API_PAGE_SIZE)]

    async def get_workout_events(self, since_iso: str) -> list[dict[str, Any]]:
        """Workouts updated or deleted since a timestamp."""
        return [e async for e in self._paged("/workouts/events", "events", API_PAGE_SIZE, {"since": since_iso})]

    async def get_exercise_templates(self) -> list[dict[str, Any]]:
        return [t async for t in self._paged("/exercise_templates", "exercise_templates", API_TEMPLATE_PAGE_SIZE)]

    async def get_routines(self) -> list[dict[str, Any]]:
        return [r async for r in self._paged("/routines", "routines", API_PAGE_SIZE)]

    async def get_body_measurements(self) -> list[dict[str, Any]]:
        return [b async for b in self._paged("/body_measurements", "body_measurements", API_PAGE_SIZE)]

    async def create_workout(self, workout: dict[str, Any]) -> dict[str, Any]:
        """POST a completed workout. Returns the created workout (or {} when Hevy sends none back)."""
        data = await self._request("POST", "/workouts", json={"workout": workout})
        created = data.get("workout", data) if isinstance(data, dict) else data
        if isinstance(created, list):
            created = created[0] if created else {}
        return created if isinstance(created, dict) else {}
