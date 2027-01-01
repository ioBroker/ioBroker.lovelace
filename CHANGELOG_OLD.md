# Older Changes
## 7.4.0 (2026-10-21)
* (Garfonso/Claude) A manually mapped `binary_sensor` has a checkbox next to the device class to invert its state, for an ioBroker state that is true when the device is not in the shown state.
* (Garfonso/Claude) A manually mapped `binary_sensor` on a state whose role ends in `.unreach` is inverted, not only on the old role `indicator.unreach`.
* (Garfonso/Claude) The extra entities of a detected device (connectivity, battery, error, maintenance, working, power, energy) are named after the device, so they are no longer all called "UNREACH" or similar.
* (Garfonso/Claude) The labels of those extra entities are translated, and a name you wrote on the ioBroker object yourself is kept.
* (Garfonso/Claude) An `input_datetime` on a state without a date (null) is unknown instead of a dummy date, and no longer warns about it. (#768)

## 7.3.0 (2026-10-18)
* (Garfonso/Claude) Updated the Home Assistant frontend to 20260930.3: the map no longer flickers while loading history and its tiles stay cached, and the digital-clock card can take its font from the theme.
* (Garfonso/Claude) The map tile proxy now checks the access token the frontend sends, instead of serving anyone who can reach the port.
* (Garfonso/Claude) Static files are found again when the frontend asks for them with a cache buster, so the map keeps its style and its icons.
* (Garfonso/Claude) Dropped the map sprite proxy: since the new map style the frontend brings the map icons along itself.
* (Garfonso/Claude) New entity type `image`: an ioBroker state holding a picture can be mapped to it, and the picture can then be picked as a card or view background.
* (Garfonso/Claude) A unit typed into the object settings is kept, and defaults are only filled in for the entity type that uses them.
* (Garfonso/Claude) Blinds that only have up, down and stop buttons keep both arrows usable, and after a stop they report an unknown position instead of staying "opening".
* (Garfonso/Claude) Templates are rendered with the variables a card sends along (needed by `custom:template-entity-row`) and know the area and device functions.
* (Garfonso/Claude) Updated the type detector: a device that is assigned to a function enum as a whole now also detects its channels (a dimmer in the function "Light", for example), and consumption is read from the documented role `value.energy.consumed`.
* (Garfonso/Claude) Updated Browser Mod to 3.3.0: the profile page shows again which browser-specific default dashboard Browser Mod manages.
* (Garfonso/Claude) Templates can format dates: `now()` behaves like a datetime (`strftime`, `hour`, `timestamp()`), plus `as_datetime`, `today_at` and the `timestamp_*` filters.

## 7.2.5 (2026-10-16)
* (Garfonso/Claude) Editing the themes no longer loses the selected theme, and broken theme YAML cannot be saved any more.
* (Garfonso/Claude) Custom cards are cached again, so a dashboard in the ioBroker app loads them without asking the server every time. (#755)

## 7.2.4 (2026-10-09)
* (Garfonso/Claude) Custom cards that consist of several files (like refreshable-picture-card) work again. (#755)

## 7.2.3 (2026-10-08)
* (Garfonso/Claude) common.states written as a string ("Inland:Inland;Ausland:Ausland") is understood again, so such an input_select offers its options.
* (Garfonso/Claude) Writing lovelace.0.notifications.add creates one notification, not two.

## 7.2.2 (2026-10-07)
* (Garfonso/Claude) The energy dashboard calculates the costs from a price entity again; they stayed at 0.00. (#749)
* (Garfonso/Claude) The calendar REST endpoint answers with start/end as objects, the way Home Assistant does, so cards like Calendar Card Pro show the events. (#756)
* (Garfonso/Claude) An unregistered browser_mod browser no longer comes back after a restart of the adapter.
* (Garfonso/Claude) Settings page: the responsive sizes of all fields are complete, and six texts are translated in every language. (#725)
* (Garfonso/Claude) Dependencies updated; a secure web server speaks HTTP/2 now (@iobroker/webserver 3.2).
* (Garfonso/Claude) The adapter reports the port it listens on to js-controller 8, so a new instance can be given a free one.

## 7.2.0 (2026-09-30)
* (Garfonso/Claude) The energy dashboard works with a currency symbol in the ioBroker settings; it stayed on "loading" before. (#749)
* (Garfonso/Claude) The user settings and browser_mod offer the ioBroker users again instead of the adapters. The logbook names the user of a change, or the adapter that made it - the setting which of both to show is gone. (#751)
* (Garfonso/Claude) browser_mod settings (sidebar title, default dashboard, per browser settings) survive a restart of the adapter. (#751)
* (Garfonso/Claude) The browser_mod configuration page shows the browsers again ("last connected" broke it).
* (Garfonso/Claude) The http settings the frontend asks an administrator for are answered, instead of logging an unknown request.

## 7.1.1 (2026-09-27)
* (Garfonso/Claude) The /state/ url serves the value of a state again, instead of answering with an error. (#723)

## 7.1.0 (2026-09-21)
* (Garfonso/Claude) Removed endpoints and services that neither the frontend nor Home Assistant offer any more (camera_thumbnail, conversation/agent/info, /api/person, sensor/numeric_device_classes, image/list, fan.set_speed).
* (Garfonso/Claude) The action picker only offers services the adapter can really execute.
* (Garfonso/Claude) Removed the old shopping list api, the shopping list has been a todo list for a long time.
* (Garfonso/Claude) The buttons of a timer entity work now (start, cancel, finish, change).
* (Garfonso/Claude) Energy costs of a meter counting Wh are no longer a thousand times too high.
* (Garfonso/Claude) Weather icons of daswetter 4 are shown again.
* (Garfonso/Claude) Weather cards set up in the editor show the forecast (weather/subscribe_forecast).
* (Garfonso/Claude) Browser Mod no longer asks to reload because of a version mismatch.
* (Garfonso/Claude) Shipped cards (browser_mod) get the adapter version in their url, so an update is loaded instead of the cached copy.
* (Garfonso/Claude) Service calls that fail now always answer, instead of leaving the frontend waiting.
* (Garfonso/Claude) homeassistant.update_entity rereads the states of the entity instead of failing.

## 7.0.0 (2026-09-18)
* (Garfonso/Claude) Fixed custom cards that fetch history directly (e.g. the windrose card) crashing with "TypeError: t.callback is not a function": a one-shot history request was answered like a subscription. (#722)
* (Garfonso/Claude) `instances.hideSidebar` / `hideHeader` no longer fall back to the default on an adapter restart. (#733)
* (Garfonso/Claude) User names from ioBroker (person list, logbook user list) are resolved like every other name, so a multilingual `common.name` cannot break those views. (#731)
* (Garfonso/Claude) The dashboard now uses the configured adapter language instead of the browser language. A language picked in the frontend profile still wins.
* (Garfonso/Claude) Custom entities: new expert table at the end of the custom dialog that fills any attribute from a freely picked state.
* (@GermanBluefox) Security: fixed a path traversal in the card and icon routes (`/cards/`, `/hacsfiles/`, `/local/custom_ui/`, `/static/icons/`) that allowed reading arbitrary files without authentication. All static file routes now verify that the resolved path stays inside the served folder.
* (Garfonso/Claude) The map no longer shows an "API KEY REQUIRED" watermark: CARTO now requires a key for its tiles, so the base map comes from OpenStreetMap through the adapter (which caches the tiles).
* (Garfonso/Claude) Expert attributes: a state of type `array`/`object` now arrives as an array/object instead of its JSON string, so cards like flex-table-card can iterate it.
* (Garfonso/Claude) Custom cards: uploading a new version of a card over the old file works now. Their url carries the file's timestamp, so the browser loads the new one instead of its cached copy.
* (Garfonso/Claude) Custom cards: the admin page shows the version a card reports about itself.
* (Garfonso/Claude) The frontend is served precompressed (brotli) and cached for good, its entry points (index, service worker) are revalidated instead. This cuts the traffic of a remote connection (e.g. ioBroker.pro) roughly to a quarter and no longer hides a frontend update.
* (Garfonso/Claude) Everything else (custom cards, the index page, api answers) is compressed on the fly now.
* (Garfonso/Claude) The instance settings were rebuilt with jsonConfig: a real YAML editor for the themes, working theme dropdowns, upload/delete of custom cards with their version, and a searchable entity list. Needs admin 7.9.11 or newer. (#587)
* (Garfonso/Claude) The new frontend draws its map with vector tiles: the adapter serves them, together with the TileJSON, the label fonts and the icon sprites, and answers the access-token request the frontend makes for them.
* (Garfonso/Claude) Vacuums no longer claim the battery feature Home Assistant removed. A manually configured vacuum now gets the same battery sensor entity as an auto-detected one, so the charge level stays visible.
* (Garfonso/Claude) Updated Browser Mod to 3.2.3 (from 2.13.5). Its settings are split in two pages now: the sidebar entry holds the settings of this browser, the registered browsers and the global/user settings moved to a page of their own behind it.
* (Garfonso/Claude) Fixed global and per-user Browser Mod settings never being stored: those requests carry no browser id and were dropped.
* (Garfonso/Claude) A default dashboard set in Browser Mod is honored now, for a user, for one browser or globally.
* (Garfonso/Claude) Energy dashboard: the costs of import and export are calculated from the price configured for a source, so a fixed price (or a price entity) no longer shows 0.00.
* (Garfonso/Claude) Custom cards: the adapter watches its cards folder, so a card added, replaced or deleted anywhere (file browser, settings page, command line) is picked up without pressing anything - a browser reload still imports a brand new card.
* (Garfonso/Claude) Updated the dependencies (TypeScript 6, type-detector 6, webserver 3, suncalc 2, …) and replaced gulp with a plain node script.
* (Garfonso/Claude) New device types of type-detector 6 become entities: fans and air purifiers (`fan`), pumps (a switch plus its measurements), air quality monitors (one sensor per value), contact sensors, CO alarms, pressure and flow sensors.
* (Garfonso/Claude) Thermostats that only heat or only cool keep their target temperature: type-detector 6 reports that setpoint as `SET_HEATING` / `SET_COOLING` instead of `SET`.
* (Garfonso/Claude) Fixed the sun entity's elevation and azimuth with suncalc 2, which answers in degrees and measures the azimuth from north.
* (Garfonso/Claude) Custom cards: the file selector deletes a card now, the table is titled as the overview of the installed cards, and a link leads to the cards folder in the ioBroker file browser.
* (Garfonso/Claude) Updated the Home Assistant frontend to 20260826.7: new alert card, date on the clock card, search in the media browser, more tile features (vacuum fan speed, light effects, thermostat humidity) and the map now uses sharper vector tiles.
* (Garfonso/Claude) Statistics are converted into the unit the frontend asks for: an energy meter counting in Wh is no longer drawn as if it counted kWh, and the same for a power sensor in W. (#741)
* (Garfonso/Claude) Repository checker: the missing translations of the expert attribute settings were added in all languages, the license section links to the LICENSE file, and the history timeout uses the adapter's own timer. (#725)

## 6.1.3 (2026-09-01)
* (Garfonso/Claude) Fixed auto-generated entity_ids growing longer and longer within a single start for devices sharing a generated display name and having no own readable state (e.g. several buttons named the same): they no longer collapse onto the same internal registry key and overwrite each other's name.
* (Garfonso/Claude) Fixed the energy dashboard's power graph showing "no data" for the whole day on some history backends: the "5minute" statistics period used a 30-second bucket step instead of 5 minutes, requesting 10x more buckets than needed.
* (Garfonso/Claude) Fixed the current power missing in the energy dashboard ("Stromquellen" on the summary tab and the "Jetzt" tab) while all other cards showed it: the power sensor picked for a grid/battery source was not passed on to those cards. Existing configurations are fixed automatically on start.
* (Garfonso/Claude) Devices that report a battery level (`value.battery`) now get a battery sensor entity, so the charge level is visible and can be graphed - previously only the low-battery warning was used. This also removes the "Unknown state BATTERY" log message. (#718)

## 6.1.2 (2026-07-20)
* (Garfonso/Claude) History and logbook no longer show duplicate adjacent entries when the history backend re-logs unchanged values (e.g. InfluxDB "still record the same values"). (#711)
* (Garfonso/Claude) Energy/statistics graphs no longer draw a phantom line into the future when the requested range ends after now (e.g. History carrying the last value forward).
* (Garfonso/Claude) A browser with a broken browser_mod id (e.g. `[object Object]` in its localStorage) no longer spams "Used invalid characters" warnings: the id is sanitized, the client is asked to pick a fresh id, and leftover invalid instance objects are cleaned up on start.
* (Garfonso/Claude) Fixed simple on/off lights with a separate read-only state (`ON_ACTUAL`): the real device state is subscribed again and pushed to the UI.

## 6.1.1 (2026-06-25)
* (Garfonso/Claude) Fixed a crash (adapter restart loop) when a room enum has no name; the area list no longer brings the adapter down.
* (Garfonso/Claude) Custom dialog: device classes are sorted with clearer labels (id + unit), missing classes were added, device/state class can be cleared, and `has_time`/`has_date` no longer cause spurious "unsaved changes".
* (Garfonso/Claude) Auto-detected temperature/humidity/illuminance sensors now report `state_class: measurement` (for HA statistics).
* (Garfonso/Claude) Custom dialog: device class is suggested from the state's unit, and state class from the unit, when unambiguous.

## 6.1.0 (2026-06-23)
* (Garfonso/Claude) Remove HA-App Banner on iPhone (#418).
* (Garfonso/Claude) New manual entity types `device_tracker` and `person` to show presence/GPS on the map, with object pickers for the presence and location states.
* (Garfonso/Claude) Manual `cover` entities can now be configured with object pickers (e.g. an automatic window), reusing the full cover logic.
* (Garfonso/Claude) Reorganized the user documentation into matching English and German pages under `docs/en` / `docs/de` (entities, cards & UI, features), linked from the README; development/build notes stay in the README.
* (Garfonso/Claude) Fixed history/logbook stopping to load after a while (a hung history request could permanently block all following ones).
* (Garfonso/Claude) Manual `lock` and `media_player` entities can now be configured with object pickers for their states.
* (Garfonso/Claude) Vacuum cleaners are now supported (auto-detection + manual object pickers): start/stop/pause, fan speed and battery.
* (Garfonso/Claude) New manual entity types `humidifier` and `water_heater`, configurable with object pickers.
* (Garfonso/Claude) Manual `light` and `climate` (thermostat) entities can now be configured with object pickers (brightness/colour/temperature, target/mode/…), reusing the full converters.
* (Garfonso/Claude) Fixed room and function being swapped in the auto-generated name of advanced lights.
* (Garfonso/Claude) Manual `device_tracker`/`person` entities can get a picture (entity_picture) from a fixed URL or a state, plus a battery level and (device_tracker) a source type.
* (Garfonso/Claude) More manual-entity options: cover tilt open/close/stop, light white/RGBW/CIE colour states, sensor state class, humidifier device class.
* (Garfonso/Claude) Manual `fan` entities now have object pickers (on/off, speed/preset, oscillation, direction).
* (Garfonso/Claude) Vacuum can show its map (URL or base64 state) as the entity picture.
* (Garfonso/Claude) Removed `plant`, `weblink` and `history_graph` from the manual entity types (no longer Home Assistant entity domains).

## 6.0.4 (2026-06-18)
* (Garfonso/Claude) Bound the number of history points fetched per request, so a large history graph can no longer overload the states database.
* (Garfonso/Claude) Manual entities on `system.*`/`script.*` objects (e.g. a JavaScript adapter state) no longer disappear after a restart. (#709)
* (Garfonso/Claude) Manual entities now honor the friendly name and icon set via the frontend's entity settings, and editing them no longer briefly reverts the change.

## 6.0.3 (2026-06-18)
* (Garfonso/Claude) Manually mapped objects outside `alias.0` no longer disappear after a restart when "only generate from alias" is active. (#704)
* (Garfonso/Claude) Limit concurrent history requests to avoid overloading the states database connection.
* (Garfonso/Claude) Fixed a crash in the map card caused by history updates without attributes.
* (Garfonso/Claude) Removed the browser tab title setting; set the dashboard title instead.
* (Garfonso/Claude) Calendar card no longer flickers/reloads in a loop when the calendar source updates frequently.

## 6.0.2 (2026-06-17)
* (Garfonso/Claude) Reduced object-database load (skip our own internal objects, yield during processing) and removed leftover debug logging.
* (Garfonso/Claude) browser_mod re-applies its settings (e.g. hidden sidebar) after a browser registers, so it no longer needs an F5 (hopefully).
* (Garfonso/Claude) Above ~50 referenced states the adapter subscribes to all states at once and filters itself, to reduce database load.
* (Garfonso/Claude) Statistics history is fetched in pages, so a large energy/history request can no longer overload the states database.

## 6.0.1 (2026-06-16)
* (Garfonso/Claude) Fixed issues with statistic recorder and energy dashboard.

## 6.0.0 (2026-06-13)
* (Garfonso/Claude) **BREAKING:** Update to Home Assistant Frontend 20260527.6. See [migration guide in docs](docs/en/theme_migration.md) for theme changes.
* (Garfonso/Claude) **BREAKING:** Internal storage objects were moved into a new `storage` folder to declutter the object tree: `entityRegistry`, `areaRegistry`, `energyPrefs`, `userData` and `dashboardStorage` are now `storage.entityRegistry`, `storage.areaRegistry`, etc. The adapter migrates the data automatically on first start; the old objects are removed. If you referenced any of these object ids directly (scripts), update the paths. (`configuration` stays at the adapter root.)
* (Garfonso/Claude) Frontend user data (themes, dark mode, sidebar order, …) is now saved.
* (Garfonso/Claude) Configure entities directly from the frontend, including entity_id.
* (Garfoson/Claude) Full dashboard support.
* (Garfonso/Claude) Room and function names are now shown in your configured language instead of always English. (#667)
* (Garfonso/Claude) Markdown and template-based cards can now use Home Assistant templates (`{{ states("…") }}`, `is_state`, `state_attr`, `now()`, …) on top of the existing ioBroker `{id}` bindings.
* (Garfonso/Claude) You can set whether the sidebar/header is hidden for new browsers via the `instances.hideSidebar` / `instances.hideHeader` states; changing them also applies to all currently connected browsers.
* (Garfonso/Claude) The browser tab title and the PWA / home-screen app name can now be customized in the adapter settings. (#663)
* (Garfonso/Claude) The automatic entity_id format is now configurable (object name / room + function / ioBroker id). A "Regenerate entity IDs" button in the settings applies a changed format to existing automatic entities and rewrites the dashboards; entities you renamed in the frontend are kept.
* (Garfonso/Claude) Renaming a manually configured entity in the frontend persists to the source object, so it survives a restart.
* (Garfonso/Claude) The main "lovelace" dashboard can now be renamed/re-iconed/hidden from the frontend like the other dashboards
* (Garfonso/Claude) Energy dashboard support
* (Garfonso/Claude) A device's optional electricity states (power, current, voltage, consumption/energy, frequency) are now exposed as `sensor` entities (e.g. on sockets).
* (Garfonso/Claude) Logbook: a request for a future or invalid/empty time range no longer hangs the frontend.
* (Garfonso/Claude) Calendar entities now work with the new frontend: the `calendar/event/subscribe` WebSocket subscription is answered (and refreshes when the calendar state changes), so calendar cards and the calendar panel show events again.
* (Garfonso/Claude) On start, the entity registry now also drops leftover entries (custom names/icons) for objects that no longer exist, not just stale id reservations.
* (Garfonso/Claude) Renamed the settings button "Regenerate entity IDs" to "Apply entity-ID format to the visualization" - it adapts the dashboards to the entity-id setting (entity ids are regenerated on every start anyway).

## 5.2.0 (2026-06-02)
* (Garfonso/Claude) Fixed possible issue with more_info dialog.
* (Garfonso/Claude) Fixed manually configured automations (and other boolean entities) showing true/false instead of on/off, so they work again. (#697)
* (Garfonso/Claude) Added a `sun.sun` entity, calculated from the configured location. (#430)
* (Garfonso/Claude) Support uploading images from the frontend (e.g. dashboard background pictures). (#607)
* (Garfonso/Claude) Added media browser support (`media_source`): browse uploaded images and files from the `cards/` folder.
* (Garfonso/Claude) Uploaded images can now be listed and deleted from the frontend (`image/list`, `image/delete`).

## 5.1.0 (2026-05-29)
* (Garfonso/Claude) Typescript now... hopefully everything still works. If not, please report.
* (Garfonso) Improved loading images from other adapters.
* (Garfonso) Reworked entity creation a lot. Hopefully everything still works. If not, please report. Should solve duplicate entities issues.
* (Garfonso/Claude) Geo_location now calculates the distance from home.
* (Garfonso/Claude) Add support for additional type-detector types: flood alarm, button (sensor), illuminance, current weather, gate, cie, rgbwSingle
* (Garfonso) node 22 required now. Please update if you are still on node 18 or 20.

## 5.0.5 (2025-12-21)
* (Garfonso) added missing roles to instance objects
* (Garfonso) manual entities should not vanish anymore because of automatic entities
* (Garfonso) add support for cover images from static URls

## 5.0.3 (2025-10-10)
* (Garfonso) make sure only existing themes are selectable in `control.theme` states.
* (Garfonso) bring back support for frontend_es5.

## 5.0.2 (2025-10-02)
* (Garfonso) some light entities did not restore their proper state on switch on. Fixed.
* (Garfonso) process folders-Objects for auto entities, too. (pirate-weather support)
* (Garfonso) prepare support for effects in light entities (will need new type-detector version).

## 5.0.1 (2025-09-09)
* (Garfonso) settings from entity registry are now loaded on startup
* (Garfonso) logbook: prevent entries from the future
* (Garfonso) icons should now work as before, again.
* (Garfonso) script entities now can be used again.
* (Garfonso) subscribe to all object ids in a template.
* (Garfonso) Update dependencies.

## 5.0.1 (2025-09-09)
* (Garfonso) settings from entity registry are now loaded on startup
* (Garfonso) logbook: prevent entries from the future
* (Garfonso) icons should now work as before, again.
* (Garfonso) script entities now can be used again.
* (Garfonso) subscribe to all object ids in a template.
* (Garfonso) Update dependencies.

## 5.0.0 (2025-04-10)
* (Garfonso) Updated frontend to 20250401.0
* (Garfonso) Updated browser_mod to 2.3.3
* (Garfonso) Add statistics recorder
* (Garfonso) Add entity registry, use it to solve id clashes. In the future, store entity settings here.
* (Garfonso) Limit the number of stored browser instances
* (Garfonso) Improved caching behavior. Might solve iobroker.pro issue... hopefully?
* (Garfonso) Prevent crash with some edge cases with light entities
* (Garfonso) experimental dashboard support.
* (Garfonso) Allow to show sidebar via object in instances. VERY experimental. A lot of stuff does not yet work. But allows to configure dashboards and also browser mod.

## 4.1.15 (2025-03-10)
* (Garfonso) repaired image loading, again.

## 4.1.14 (2025-03-10)
* (Garfonso) repaired image loading. Fixes #577

## 4.1.13 (2025-03-06)
* (Garfonso) reworked image sending. Now weather icons work for normal users, too. Also, weather images are transferred from our server, so no access to admin is needed anymore.

## 4.1.11 (2024-11-20)
* (Garfonso) convert string state values to numbers, where necessary.

## 4.1.10 (2024-05-23)
* (Garfonso) device icons work again.
* (Garfonso) default user sometimes was not found in a system.

## 4.1.9 (2024-04-26)
* (Garfonso) add support for new service call structure.
* (Garfonso) add support for delivering files from other adapters, for example, local cover images.
* (Garfonso) cleaned up service descriptions.

## 4.1.9 (2024-04-26)
* (Garfonso) add support for new service call structure.
* (Garfonso) add support for delivering files from other adapters, for example, local cover images.
* (Garfonso) cleaned up service descriptions.

## 4.1.8 (2024-03-11)
* (Garfonso) prevent even more possible crashes
* (smarthomejoey) fixed: tilt level and inversion

## 4.1.6 (2024-03-07)
* (Garfonso) remove exessive logging
* (Garfonso) improve fix for crash again.

## 4.1.5 (2024-03-05)
* (Garfonso) fixed: possible crashes during startup

## 4.1.4 (2024-02-10)
* (Garfonso) improved fix: lamp icons now turn gray on switch off.

## 4.1.3 (2024-02-10)
* (Garfonso) prevent warning for browser_mod/recall_id service call
* (Garfonso) fix: lamp icons now turn gray on switch off.
* (Garfonso) fix: notifications via sendTo work again.

## 4.1.2 (2024-01-09)
* (Garfonso) fix: time in timestamp display

## 4.1.1 (2024-01-02)
* (Garfonso) changed: determining user id
* (Garfosno) changed: history attributes handling
* (Garfonso) added: handle browser_mod/recall_id service call.
* (Garfonso) changed: all states are strings (fixes #483)

## 4.1.0 (2023-12-18)
* (Garfons) add an option to show users on login screen (off by default)

## 4.0.12 (2023-12-15)
* (Garfonso) fix lint errors

## 4.0.11 (2023-12-15)
* (Garfonso) updated dependencies

## 4.0.10 (2023-12-15)
* (Garfonso) brought back shopping list. Now also supports shopping/todo lists from manual entities.
* (Garfonso) fix: browser console errors
* (Garfonso) fix: login & authorization
* (Garfonso) added: user images & names on login screen

## 4.0.9 (2023-12-12)
* (Garfonso) fixed: timestamp in legacy history data

## 4.0.8 (2023-12-12)
* (Garfonso) re-add legacy history for custom cards

## 4.0.7 (2023-12-12)
* (Garfonso) history should be working again.

## 4.0.6 (2023-12-09)
* (Garfonso) fixed: thermostat card for thermostats without mode / off state
* (Garfonso) fixed: history and history graph missing for some stuff

## 4.0.5 (2023-12-09)
* (Garfonso) revert shopping list
* (Garfonso) prevent invalid date error

## 4.0.4 (2023-12-09)
* (Garfonso) fix: crash

## 4.0.3 (2023-12-09)
* (Garfonso) fix: tests.

## 4.0.2 (2023-12-09)
* (Garfonso) fix: crash

## 4.0.1 (2023-12-08)
* (Garfonso) fix: hideHeader object is writable

## 4.0.0 (2023-12-08)
* (Garfonso) Breaking: Update frontent to 2023.12.08.1
* (Garfonso) Breaking: all states default to string now. Added some exceptions (like timestamps). Check your filters.
* (Garfonso) Use better random numbers for tokens.
* (Garfonso) Support media_play_pause (mini-media-player card play / pause) again.
* (Garfonso) Support for input_select
* (Garfonso) Improve support for sensor with device_class=date
* (Garfonso) Remove hideToolbar from settings. Now using browser_mod to allow per instance control.
* (Garfonso) repaired persistent notifications.
* (Garfonso) Use browser_mod to hide sidebar.

## 3.0.1 (2022-11-03)
* (Garfonso) do not crash if no history instance selected.
* (Garfonso) notifications working again.
* (Garfonso) repaired color temperature handling.

## 3.0.0 (2022-10-28)
* (agross) added: per instance language support
* (Garfonso) entity_id for devices with only one non english name should be ok again.
* (Garfonso) changed: updated frontend to 20221027.0. Needs theme adjustment (add code-editor-background-color) and probably card updates
* (Garfonso) added: browser_mod (2.1.3) is now integrated. Please remove manual installed versions of custom browser_mod card.
* (Garfonso) added: 'instances.refresh' can be used to reload page in connected browsers.
* (Garfonso) removed: lovelace_reload and window_reload states
* (Garfonso) removed: name state, not supported by browser_mod anymore
* (Garfonso) added: Support for toasts with action button (either json or ;-string)
* (Garfonso) added: activity state will show if user is currently using a certain browser
* (Garfonso) added: Support for subfolders in /cards/ for images and stuff custom cards load (please keep cards in root folder).
* (Garfonso) crash if notification was malformed json.
* (Garfonso) some translation stuff
* (Garfonso) crash case when states were updated before websocket was ready
* (Apollon77) Prepare for future js-controller versions
* (bluefox) tried to make html requests relative

## 2.2.0 (2022-06-05)
* (Garfonso) fixed: incorrect warning about duplicate entities on update of manual entity.
* (Garfonso) fixed: input_datetime did not work if time was enabled and did vanish if date and time were enabled.
* (Garfonso) fixed: RGB hex string got broken on not rounded numbers (problem with mushroom ligth card).
* (Garfonso) fixed: state of cover entity if not 0 or 100% (fixes problem with sliter-button-card).
* (Garfonso) fixed: light did not read brightness ACTUAL in dimmer devices.
* (Garfonso) added: support auto entities card and subscription.
* (Garfonso) added: improve support for input_datetime & string states.
* (Garfonso) added: support for browser_mod (i.e. crontrol frontend from iobroker).

## 2.1.4 (2022-01-09)
* (Garfonso) Dependency update

## 2.1.3 (2022-01-07)
* (Garfonso) Fixed: remove backup of old frontend (sorry)

## 2.1.2 (2022-01-06)
* (Garfonso) Fixed: Menu was broken in frontend.

## 2.1.1 (2022-01-06)
* (Garfonso) Fixed: Entity update in some cases.

## 2.1.0 (2022-01-06)
* (Garfonso) Added: support for new things in frontend (like arm_vacation state, currency, ...).
* (Garfonso) Change: Updated frontent to 20211229.0 (needs update of browser_mod, card_mod)

## 2.0.7 (2022-01-06)
* (Garfonso) Fix: possible crash while creating light entity
* (Garfonso) Fix: possible crashes in binding support
* (Garfonso) Fix: /state/ handler for files (repairs for example Sonos cover image)
* (Garfonso) Fix: tilt command was not correctly processed in ioBroker
* (Garfonso) Fix: conversion issues in alarm control panel
* (Garfonso) Fix: missed update if auto and manual entity were created from same ioBroker device
* (Garfonso) Fixed: Warning on object change of manual entites
* (Garfonso) Change: Subscribe ids for all config elements contain valid entity_ids (fixes tankerkoenig card and secondary-entity-row)
* (Garfonso) Added: support for offline indicator (auto & manual) and online indicator
* (Garfonso) Added: support for error, maintenance and working indicator (binary sensors)
* (Garfonso) Added: more devices classes with custom settings
* (Garfonso) Added: Support for calendar (only ical, use custom settings to create calendar entity on ical.*.data.table).

## 2.0.6 (2021-08-31)
* (Garfonso) Add manual entity support for geo_location (inofficial currently)
* (Garfonso) Fix binding for other things than val (like ts or lc).
* (algar42) Add additional field for accuweather weather (and custom card)
* (algar42) translate russian characters to allowed charset in ids
* (Garfonso) Add workaround for custom card upload issue with admin 5.
* (Garfonso) fix history attributes with state and multiple attributes

## 2.0.4 (2021-07-23)
* (Garfonso) Add support for fan entity (makes fan card working).
* (Garfonso) fix backwards compatibility for input_datetime attributes.
* (Garfonso) fix airconditioner with power mode on mode update

## 2.0.3 (2021-07-04)
* (Garfonso) fix typo.

## 2.0.2 (2021-07-04)
* (Garfonso) fixed: Date shift for weather forecast without date state.

## 2.0.1 (2021-07-01)
* (Garfonso) fixed: Zigbee lights (issue 222).

## 2.0.0 (2021-06-17)
* (Garfonso) Changed: !Breaking! Battery warning is now binary_sensor instead of sensor (now ui sets icon and  translates ok)
* (Garfonso) Fixed:   !Breaking! entity_id conflict for low_bat / humidity when part of another device
* (Garfonso) Updated frontend to 20210603.0 (changed light entity to not convert color anymore)
* (Garfonso) Changed: increased file size limit to 5 MB during upload in config.
* (Garfonso) Added: Support for input_datetime
* (Garfonso) Added: Support for manual complex light entities
* (Garfonso) Added: Support for images from base64 data in iobroker states 
* (Garfonso) Added: Support for additional alarm states.
* (Garfonso) Added: Parameter to only enter code when disarming alarm
* (Garfonso) Added: Support for admin 5 (jsonCustom)
* (Garfonso) Added: Support for airCondition / rework thermostat
* (Garfonso) Added: manual entities can be more complex now (needs documentation)
* (Garfonso) Added: darkMode control

## 1.5.0 (2021-02-15)
* (Garfonso) Changed: defaultTheme and control.theme were in conflict. Now control.theme is set when selecting a new default theme.
* (Garfonso) Added: control.themeDark to control devices in dark mode, too.
* (Garfonso) Fixed: Device Icons with authentication now work
* (Garfonso) Changed: previously only admin user could change the UI. Now also the owner of the configuration object and members of the owner group are allowed to change the UI.
* (Garfonso) Internal code cleanup / breaking dependency update.
* (Garfonso) Added: Support for pure humidity sensors.
* (Garfonso) Added: Support for URL as entity_image
* (Garfonso) Fixed: Adjust user-name/user-id handling to changes in js-controller 3.2.*
* (Garfonso) Fixed: default themes do not show as selected
* (Garfonso) Fixed: Loading themes / custom cards / image-proxy

## 1.4.3 (2021-02-01)
* (bluefox) Support of lovelace via ioBroker.pro

## 1.4.2 (2021-01-08)
* (thost96) Fixed: set Theme state type to string instead of text

## 1.4.1 (2021-01-08)
* (bluefox) Support of new Let's Encrypt (only with js-controller 3.2.x)

## 1.3.6 (2021-01-08)
* (Garfonso) Fixed: do not ignore devices deleted from iot / without smartName
* (Garfosno) Added: Support location devices with one GPS state in string form
* (Garfonso) Added: Support for log service, logs frontend errors in server log
* (Garfonso) Added: Support for service calls with multiple ids, i.e. header switch of elements card
* (Garfonso) Fixed: unique check for manual entities only checked instance 0. Made them a bit more userfriendly, too.
* (Garfonso) Added: Possibility to select theme during runtime / select default dark theme
* (Garfonso) Fixed: hideToolbar did hide tab bar, too
* (Garfonso) Added: Support for iobroker_say service call (allows tts in mini-mediaplayer card using platform iobroker)

## 1.3.3 (2020-11-19)
* (Garfonso) Added/Fixed: Also subscribe states for custom:mini-graph-card and maybe others.

## 1.3.2 (2020-11-19)
* (Garfonso) Fixed: Possible crash during device creation.

## 1.3.1 (2020-11-15)
* (Garfonso) Fixed: Issue with manually genereadte entity IDs (changed and could contain illegal characters)

## 1.3.0 (2020-11-12)
* (Garfonso) Fixed: Revert changes in thermostat to make it working again
* (Garfonso) Fixed: Prevent crash on invalid call-service action
* (Garfonso) Fixed: Object changes are now reflected in entities and UI updated.
* (Garfonso) Added: Support for RGB Arrays (hue-extended).
* (Garfonso) Enhancement: started refactoring of server.js - will take time, but make maintenance easier.
* (Garfonso) Change: Notifications are now cached in adapter, makes responses a bit faster
* (Garfonso) Enhancement: Updated to lovelace 20201021.4

## 1.2.7 (2020-10-18) - Bug fix Release 
* (Garfonso) Fixed: manual dimmer lights did not work in some cases due to missing initialization of entity.state
* (Garfonso) Fixed/Changed: Testing infrastructure and dev-dependencies (work in progress)
* (Garfonso) Fixed: set default mode of thermostat to "auto". Should allow setting of temperature.
* (Garfonso) Fixed: Up/Down button on covers
* (Garfonso) Fixed: Issue with play/pause on media player and improve history
* (Garfonso) Added: Allow automatically generated dimmers without on/off state.
* (Garfonso) Fixed: In some occasions names of manually generated entities could crash the adapter

## 1.2.6 (2020-08-13)
* (Garfonso) Fixed: invalid date in weather cards
* (Garfonso) Fixed: issues with space in manual entity names.

## 1.2.5 (2020-07-10)
* (Garfonso) Fixed: Parse initial values the same way as state changes
* (Garfonso) Added: Work around for (old) common.states of type string

## 1.2.4 (2020-06-29)
* (Garfonso) Fixed: corrected hass_frontend files and directory
* (Garfonso) Fixed: Prevent warning and possible crash

## 1.2.3 (2020-06-27)
* (Garfonso) Added: config to select direction of blinds.
* (Garfonso) Fixed: missing translation of binary_sensor.states
* (Garfonso) Fixed: History Graph diagrams for sensor-entities

## 1.2.2 (2020-06-24)
* (Garfonso) Fixed: Notification-drawer was to wide on narrow screens
* (Garfonso) Fixed: Clear-all notifications button now has its icon again
* (Garfonso) Fixed: Notification-button could move unpredictable in toolbar
* (Garfonso) Fixed: Lock status is now displayed in icon (open/close)
* (Garfonso) Fixed: Lock status is now received if no dedicated getId exists (by subscribing setId like with other entities)
* (Garfonso) Added: Support for open-service call (which is not yet? supported in lovelace itself...)

## 1.2.1 (2020-06-23)
* (Garfonso) Updated Hass Lovelace. Which fixes weather-card, no weather icons with authorization and (maybe?) store credentials
             Please make sure to update your custom cards! Follwing cards need updates:
                [mini-graph-card](https://github.com/kalkih/mini-graph-card)
                [Slideshow](https://github.com/igloo15/slideshow-card)
                [button-entity-row](https://github.com/mattatcha/button-entity-row)
* (Garfonso) Fix: yaml editor goes missing on Firefox 
* (Garfonso) Added: Support for new type of blinds (needs type-detector update)

## 1.2.0 (2020-06-20)
* (Garfonso) Added: Support for cover entity (cover and input_number entities are now created for blinds)
* (Garfonso) Added: Support for new blind types which let lovelace determine direction of 0/100%
* (Garfonso) Fixed: Prefer ON_LIGHT for lights if present, should fix cases where there is also a switch state in a light device.
* (Garfonso) Added: Enable history support, let's more-info show history of states
* (Garfonso) Added: zone.home entity from system.config (i.e. lat/long)
* (Garfonso) Fixed: Make door devices create a device_class door entity
* (Garfonso) Fixed: Added some missing translations, improved translation a bit, added domain name to translations in custom tab.

## 1.1.0 (2020-05-28)
* (Garfonso) BREAKING: fixed issue with entity_id generation which now allows umlauts to be replaced by ue/ae/oe.
* (Garfonso) added windowsTilt device type
* (Garfonso) reworked friendly name for auto generated entities, allow space in name.
* (Garfonso) use device_class feature for sensors (where applicable) -> results in translation features of lovelace being used.
* (Garfonso) multiple fixes/additions to media player (like volume scaling, on/off support, shuffle support, stop support)

## 1.0.16 (2020-05-04)
* (Apollon77) webserver initialization optimized again to prevent errors with invalid certificates

## 1.0.15 (2020-04-30)
* (Apollon77) errors on webserver initialization are handled properly

## 1.0.14 (2020-04-22)
* (algar42) Call of deprecated getObjectView updated for js-controller v3

## 1.0.13 (2020-04-13)
* (bluefox) The translation was corrected in the custom settings.

## 1.0.12 (2020-03-16)
* (Garfonso) Added option to restrict auto entity creation to alias.0.*

## 1.0.10 (2020-02-13)
* (Garfonso) Fixed handling of malformed / null RGB string
* (algar42)  Binary sensor added
* (Garfonso) fixed manual dimmer 
* (algar42)  fixed for duplicated states via websockets
* (Garfonso) fixed handling of deleted objects

## 1.0.9 (2020-01-29)
* (bluefox) Dimmer control was fixed

## 1.0.8 (2020-01-13)
* (Garfonso) process max value of saturation and hue
* (Garfonso) disable extensive debug logging
* (Garfonso) many changes done concerning detection of devices and processing of states
* (bluefox) Update hass lovelace

## 1.0.7 (2019-12-17)
* (bluefox) Invalid objects will be filtered out.

## 1.0.6 (2019-12-06)
* (bluefox) Fixed disconnection behavior

## 1.0.5 (2019-11-27)
* (algar42) getting back broken update of internal_entities

## 1.0.4 (2019-11-25)
* (bluefox) Implemented bindings ala vis in markdown
* (bluefox) protect access to states

## 0.2.5 (2019-11-18)
* (algar42) Dimmer light is now switched on with the previous brightness level and not 100%
* (algar42) Added ability to correctly control light brightness from Card and from more_info dialog as well
* (algar42) input_boolean processing correct and initial value added to entity
* (algar42) input_select processing added
* (algar42) Entities object updates with new states added (resolved issue #46 showing old values on page refresh)
* (algar42) Switch entity updated to show two state buttons in GUI (assumed_state attribute set to true)
* (algar42) Russian translation updated
* (algar42) Language support added. Lovelace runs with IoB System Language

## 0.2.4 (2019-11-05)
* (ldittmar) Fixed translations

## 0.2.3 (2019-10-22)
* (bluefox) The custom settings were corrected

## 0.2.1 (2019-10-15)
* (bluefox) Processing of empty states was corrected

## 0.2.0 (2019-09-19)
* (Scrounger) Some bugs on "Custom Dialog" were fixed
* (Scrounger) bug fix: if value set by lovelace and max is not 100
* (Scrounger) log warn if no max value set for light entity
* (bluefox) Version of home-assistant-polymer was updated to 1.0.0

## 0.1.5 (2019-08-26)
* (bluefox) fixed timestamp conversion

## 0.1.3 (2019-07-18)
* (SchumyHao) If no ACTUAL is discovered, use SET value as switch entity value

## 0.1.2 (2019-07-14)
* (SchumyHao) Translate Chinese words to pinyin

## 0.1.1 (2019-06-10)
* (bluefox) Fixed control of states

## 0.1.0 (2019-06-06)
* (bluefox) Authentication could be disabled
* (bluefox) Lovelace compiled extra for ioBroker

## 0.0.3 (2019-06-02)
* (bluefox) initial release
