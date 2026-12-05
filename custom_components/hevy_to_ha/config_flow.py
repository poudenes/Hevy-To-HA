"""Config flow for Hevy to HA."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import HevyApiClient, HevyApiError, HevyAuthError
from .const import (
    CONF_API_KEY,
    CONF_SCAN_INTERVAL,
    CONF_STATISTICS,
    CONF_UNIT_SYSTEM,
    CONF_USE_EXISTING_KEY,
    DEFAULT_SCAN_INTERVAL,
    DEFAULT_STATISTICS,
    DOMAIN,
    LEGACY_DOMAIN,
    UNIT_IMPERIAL,
    UNIT_METRIC,
)

UNIT_SELECTOR = selector.SelectSelector(
    selector.SelectSelectorConfig(options=[UNIT_METRIC, UNIT_IMPERIAL], translation_key="unit_system")
)
INTERVAL_SELECTOR = selector.NumberSelector(
    selector.NumberSelectorConfig(min=5, max=240, step=5, unit_of_measurement="min", mode=selector.NumberSelectorMode.BOX)
)
KEY_SELECTOR = selector.TextSelector(selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD))


class HevyToHaConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up a Hevy account."""

    VERSION = 1

    def __init__(self) -> None:
        self._api_key: str | None = None
        self._account: dict[str, Any] = {}
        self._count = 0

    def _legacy_entry(self) -> ConfigEntry | None:
        """The DisplacedForest 'hevy' integration, if installed."""
        entries = self.hass.config_entries.async_entries(LEGACY_DOMAIN)
        return entries[0] if entries else None

    async def _validate(self, api_key: str) -> str | None:
        client = HevyApiClient(api_key, async_get_clientsession(self.hass))
        try:
            self._count = await client.get_workout_count()
            self._account = await client.get_user_info()
        except HevyAuthError:
            return "invalid_auth"
        except HevyApiError:
            return "cannot_connect"
        self._api_key = api_key
        return None

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        legacy = self._legacy_entry()
        legacy_key = legacy.data.get(CONF_API_KEY) if legacy else None

        if user_input is not None:
            key = (user_input.get(CONF_API_KEY) or "").strip()
            if not key and legacy_key and user_input.get(CONF_USE_EXISTING_KEY):
                key = legacy_key
            if not key:
                errors["base"] = "api_key_required"
            elif not (error := await self._validate(key)):
                await self.async_set_unique_id(str(self._account.get("id") or key[-8:]))
                self._abort_if_unique_id_configured()
                return await self.async_step_history()
            else:
                errors["base"] = error

        fields: dict[Any, Any] = {}
        if legacy_key:
            fields[vol.Optional(CONF_USE_EXISTING_KEY, default=True)] = bool
            fields[vol.Optional(CONF_API_KEY)] = KEY_SELECTOR
        else:
            fields[vol.Required(CONF_API_KEY)] = KEY_SELECTOR
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(fields),
            errors=errors,
            description_placeholders={
                "legacy": "\n\nThe **Hevy Workout Tracker** integration is installed. You can reuse its API key."
                if legacy_key
                else "",
                "api_url": "https://hevy.com/settings?developer",
            },
        )

    async def async_step_history(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Show what will be imported and choose options."""
        if user_input is not None:
            name = self._account.get("name")
            return self.async_create_entry(
                title=f"Hevy ({name})" if name else "Hevy",
                data={CONF_API_KEY: self._api_key},
                options={
                    CONF_UNIT_SYSTEM: user_input[CONF_UNIT_SYSTEM],
                    CONF_SCAN_INTERVAL: int(user_input[CONF_SCAN_INTERVAL]),
                    CONF_STATISTICS: user_input[CONF_STATISTICS],
                },
            )
        metric = self.hass.config.units is None or self.hass.config.units.mass_unit == "kg"
        legacy = self._legacy_entry()
        return self.async_show_form(
            step_id="history",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_UNIT_SYSTEM, default=UNIT_METRIC if metric else UNIT_IMPERIAL): UNIT_SELECTOR,
                    vol.Required(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL): INTERVAL_SELECTOR,
                    vol.Required(CONF_STATISTICS, default=DEFAULT_STATISTICS): bool,
                }
            ),
            description_placeholders={
                "name": self._account.get("name") or "your account",
                "count": str(self._count),
                "legacy_warning": (
                    "\n\n⚠️ The old **Hevy Workout Tracker** integration is still installed. Remove it after this "
                    "setup so both do not create `sensor.hevy_*` entities (otherwise new ids get a `_2` suffix)."
                )
                if legacy
                else "",
            },
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            if not (error := await self._validate(user_input[CONF_API_KEY].strip())):
                return self.async_update_reload_and_abort(
                    self._get_reauth_entry(), data_updates={CONF_API_KEY: self._api_key}
                )
            errors["base"] = error
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_API_KEY): KEY_SELECTOR}),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return HevyOptionsFlow()


class HevyOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            user_input[CONF_SCAN_INTERVAL] = int(user_input[CONF_SCAN_INTERVAL])
            return self.async_create_entry(data=user_input)
        opts = self.config_entry.options
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_UNIT_SYSTEM, default=opts.get(CONF_UNIT_SYSTEM, UNIT_METRIC)): UNIT_SELECTOR,
                    vol.Required(CONF_SCAN_INTERVAL, default=opts.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)): INTERVAL_SELECTOR,
                    vol.Required(CONF_STATISTICS, default=opts.get(CONF_STATISTICS, DEFAULT_STATISTICS)): bool,
                }
            ),
        )
