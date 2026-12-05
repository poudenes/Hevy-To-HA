"""Hevy to HA: complete Hevy workout history and dashboard cards for Home Assistant."""

from __future__ import annotations

import logging
import re
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.typing import ConfigType

from .api import HevyApiClient
from .const import CONF_API_KEY, CONF_STATS_SUFFIX, DOMAIN, FRONTEND_CARDS_FILE, FRONTEND_URL_BASE, VERSION
from .coordinator import HevyCoordinator
from .services import async_setup_services
from .session import WorkoutSessionManager

_LOGGER = logging.getLogger(__name__)

PLATFORMS: list[Platform] = [Platform.SENSOR, Platform.BINARY_SENSOR, Platform.CALENDAR, Platform.BUTTON]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type HevyConfigEntry = ConfigEntry[HevyCoordinator]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the actions and serve the bundled Lovelace cards on every dashboard."""
    async_setup_services(hass)
    url = f"{FRONTEND_URL_BASE}/{FRONTEND_CARDS_FILE}"
    path = Path(__file__).parent / "frontend" / FRONTEND_CARDS_FILE
    if getattr(hass, "http", None) is None:
        return True  # no web server (e.g. tests)
    await hass.http.async_register_static_paths([StaticPathConfig(url, str(path), True)])
    try:
        add_extra_js_url(hass, f"{url}?v={VERSION}")
    except KeyError:
        _LOGGER.warning("Frontend not loaded; add %s as a dashboard resource to use the Hevy cards", url)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: HevyConfigEntry) -> bool:
    if CONF_STATS_SUFFIX not in entry.data:
        taken = {e.data.get(CONF_STATS_SUFFIX) for e in hass.config_entries.async_entries(DOMAIN) if e.entry_id != entry.entry_id}
        suffix = "" if "" not in taken else "_" + re.sub(r"[^a-z0-9]+", "_", str(entry.unique_id or entry.entry_id).lower())[:12].strip("_")
        hass.config_entries.async_update_entry(entry, data={**entry.data, CONF_STATS_SUFFIX: suffix})
    client = HevyApiClient(entry.data[CONF_API_KEY], async_get_clientsession(hass))
    coordinator = HevyCoordinator(hass, entry, client)
    await coordinator.async_load()
    await coordinator.async_config_entry_first_refresh()
    coordinator.session = WorkoutSessionManager(hass, coordinator, entry.entry_id)
    await coordinator.session.async_load()
    entry.async_on_unload(coordinator.session.async_shutdown)
    entry.runtime_data = coordinator

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    if coordinator.statistics_enabled and "recorder" in hass.config.components:
        from .statistics import async_import_statistics

        @callback
        def _maybe_import(force: bool = False) -> None:
            if force or coordinator.history_changed:
                coordinator.history_changed = False
                entry.async_create_background_task(hass, async_import_statistics(hass, coordinator), f"{DOMAIN}_statistics")

        # Once per start (covers enabling statistics later or a unit change), then on every history change.
        _maybe_import(force=True)
        entry.async_on_unload(coordinator.async_add_listener(_maybe_import))

    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: HevyConfigEntry) -> bool:
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        await entry.runtime_data.async_flush()
        await entry.runtime_data.session.async_flush()
    return unloaded


async def _async_reload(hass: HomeAssistant, entry: HevyConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)
