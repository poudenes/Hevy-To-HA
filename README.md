# Hevy to HA

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)
[![Validate](https://github.com/poudenes/Hevy-To-HA/actions/workflows/validate.yml/badge.svg)](https://github.com/poudenes/Hevy-To-HA/actions/workflows/validate.yml)

Your complete [Hevy](https://www.hevyapp.com) workout history in Home Assistant, plus five dashboard cards, in one install.

- **Full history.** On first setup the integration downloads every workout you ever logged. After that it only fetches changes (new, edited and deleted workouts) through the Hevy events API.
- **Sensors** for your last workout, streaks, weekly volume, muscle recovery, the next routine, body measurements and one sensor per exercise with your all-time PR.
- **Long-term statistics** (optional) for workouts, volume, duration, sets and body weight, going back to your first workout, ready for statistics graphs and the Energy-style history views.
- **A calendar** with every workout.
- **Five Lovelace cards** that load automatically. No button-card, card-mod or separate resource needed.

![Hevy cards in dark mode](docs/preview-dark.jpg)

## Requirements

- Home Assistant 2024.12 or newer
- A Hevy **Pro** account and an API key from [hevy.com/settings?developer](https://hevy.com/settings?developer) (Settings → Developer)

## Installation

### HACS (recommended)

1. Open **HACS**, then the menu in the top-right corner, then **Custom repositories**.
2. Add `https://github.com/poudenes/Hevy-To-HA` with type **Integration**.
3. Search for **Hevy to HA**, download it and restart Home Assistant.
4. Go to **Settings → Devices & services → Add integration → Hevy to HA** and enter your API key.

The setup shows your account name and how many workouts it will import, then asks for units, how often to check for new workouts and whether to create long-term statistics. You can change these later under **Configure**.

### Manual

Copy `custom_components/hevy_to_ha` to `<config>/custom_components/hevy_to_ha`, restart Home Assistant and add the integration as above.

## Moving from Hevy Workout Tracker or Hevy Cards

This integration replaces both [Hevy Workout Tracker](https://github.com/DisplacedForest/ha-hevy-tracker) and the earlier **Hevy Cards** dashboard plugin. Entity IDs are the same (`sensor.hevy_*`), so your dashboards and automations keep working.

1. If you still have the old integration: setup offers to reuse its API key. Afterwards, remove the **Hevy Workout Tracker** integration and its HACS download. Remove it *before* adding Hevy to HA if you want to avoid entity IDs ending in `_2`.
2. If you installed **Hevy Cards** as a HACS Dashboard plugin: remove that download and the `/hacsfiles/Hevy-Cards-HA/hevy-cards.js` resource (Settings → Dashboards → ⋮ → Resources). The cards now ship with the integration.
3. Reload your browser.

## Entities

All entities belong to one device called **Hevy**.

| Entity | State | Notable attributes |
| --- | --- | --- |
| `sensor.hevy_workout_count` | total workouts | |
| `sensor.hevy_last_workout_date` | start of the last workout | `workout_dates`, `workout_summaries` and `first_workout_date` for the full history (not stored by the recorder) |
| `sensor.hevy_last_workout_summary` | last workout title | exercises, sets, best sets, volume, duration |
| `sensor.hevy_weekly_workout_count` | workouts in the last 7 days | |
| `sensor.hevy_current_streak` | day streak (one rest day allowed) | |
| `sensor.hevy_muscle_group_summary` | muscle groups due | `days_since_last`, `muscles_due` |
| `sensor.hevy_weekly_muscle_volume` | volume in the last 7 days | per muscle group, exercise breakdown |
| `sensor.hevy_weekly_distance` | distance in the last 7 days | |
| `sensor.hevy_next_workout` | next routine in your rotation | exercises preview |
| `sensor.hevy_<exercise>` | last weight | all-time PR, estimated 1RM, sessions, muscle group, equipment |
| `sensor.hevy_body_weight`, `sensor.hevy_body_fat`, … | latest body measurement | previous value, change, history |
| `sensor.hevy_last_body_measurement` | date of the last measurement | |
| `binary_sensor.hevy_worked_out_today` / `_this_week` | on/off | |
| `calendar.hevy_workouts` | every workout as an event | |
| `button.hevy_resync_history` | throw away the local copy and download everything again | |
| `sensor.hevy_last_sync` (diagnostic) | time of the last sync | sync type, stored vs. API count |

The history is kept in `.storage/hevy_to_ha.<entry_id>`, so a restart does not download it again. If the stored count and Hevy's count drift apart, the integration heals itself with a full resync (at most once a day).

### Long-term statistics

With statistics turned on, the integration writes these external statistics, starting at your first workout:

| Statistic ID | Type |
| --- | --- |
| `hevy_to_ha:workouts` | count (sum) |
| `hevy_to_ha:volume` | kg or lbs (sum) |
| `hevy_to_ha:duration` | minutes (sum) |
| `hevy_to_ha:sets` | count (sum) |
| `hevy_to_ha:body_weight` | kg or lbs (mean) |

Use them in a **Statistics graph** card, for example with `period: month` and `stat_types: [change]` to see workouts or volume per month.

## Cards

The cards are registered automatically. Add them through **Add card** (search for "Hevy") or in YAML.

| Card | Type | Data source |
| --- | --- | --- |
| **Muscle recovery** | `custom:hevy-muscle-recovery-card` | `sensor.hevy_muscle_group_summary` |
| **Weekly volume** | `custom:hevy-weekly-volume-card` | `sensor.hevy_weekly_muscle_volume` |
| **Personal records** | `custom:hevy-personal-records-card` | every `sensor.hevy_*` exercise sensor with a PR |
| **Activity** | `custom:hevy-activity-card` | streak, workout counts, worked-out-today and the full workout history |
| **Last workout** | `custom:hevy-last-workout-card` | `sensor.hevy_last_workout_summary` (+ history and next workout) |


### Muscle recovery

A readiness ring that shows how many muscle groups are ready to train, a **Train next** row of suggestions, and every muscle group sorted by recovery status:

| Status | Days since last trained |
| --- | --- |
| Overdue | more than 5 |
| Train soon | 4–5 |
| Ready to train | 2–3 |
| Almost recovered | 1 |
| Recovering | 0 (today) |

Muscles the integration marks as *due* are shown in bold. Choose between `layout: list` (bars) and `layout: grid` (tiles with rings).

```yaml
type: custom:hevy-muscle-recovery-card
entity: sensor.hevy_muscle_group_summary
layout: list            # list | grid
show_summary: true
show_suggestions: true
hide_muscles: [forearms]
```

### Weekly volume

Total volume for the rolling 7-day window (counted up when the card loads), stat tiles, and ranked bars per muscle group with their % share. Tap a muscle group to see which exercises it came from (sets and volume).

```yaml
type: custom:hevy-weekly-volume-card
entity: sensor.hevy_weekly_muscle_volume
unit: kg                # kg | lbs (label only; the integration does the conversion)
show_stats: true
show_share: true
expandable: true
max_items: 0            # 0 = all
```

### Personal records

Every PR from your exercise sensors, grouped by muscle group or equipment, with filter chips, an estimated 1RM (Epley formula) and when you last trained it. A 🔥 marks an exercise where your last session matched your PR within `highlight_days`. Tap a record to open the sensor's more-info dialog.

```yaml
type: custom:hevy-personal-records-card
group_by: muscle        # muscle | equipment | none
sort: name              # name | weight | 1rm | recent
show_filter: true
show_1rm: true
show_last_date: true
highlight_days: 7
exclude:
  - sensor.hevy_some_exercise
```

### Activity

Your day streak (with a flame that lights up while it is active), a weekly goal ring, stat tiles for the last 7 days, week streak and total workouts, a Mon–Sun strip of this week, and a heatmap of the last weeks coloured by training volume. Days before your first workout are shown as "no data". The week streak and heatmap come from the `workout_dates` and `workout_summaries` attributes of `sensor.hevy_last_workout_date`.

```yaml
type: custom:hevy-activity-card
weekly_goal: 4          # 0 = hide the goal ring
weeks: 16               # heatmap width, 4–104
first_day: monday       # monday | sunday
show_week: true
show_heatmap: true
# Entities (defaults shown; only change them if yours differ)
streak_entity: sensor.hevy_current_streak
weekly_entity: sensor.hevy_weekly_workout_count
total_entity: sensor.hevy_workout_count
today_entity: sensor.hevy_worked_out_today   # binary_sensor.* is found automatically
history_entity: sensor.hevy_last_workout_date
```

### Last workout

The name of your last workout, when it was (date, time and how long ago), volume and duration compared with your previous session of the same workout, and stat tiles for exercises, sets and reps. Below that comes every exercise with a small bar per set and the best set, plus a 🏆 PR badge when that set matched your personal record. An **Up next** footer shows the next routine from `sensor.hevy_next_workout`.

```yaml
type: custom:hevy-last-workout-card
entity: sensor.hevy_last_workout_summary
show_compare: true
show_exercises: true
show_sets: true
show_next: true
history_entity: sensor.hevy_last_workout_date
next_entity: sensor.hevy_next_workout
```

## Options for every card

| Option | Default | Description |
| --- | --- | --- |
| `title` | card name | Header title |
| `show_header` | `true` | Show or hide the header |
| `accent_color` | `#4ECDC4` | Any CSS colour, e.g. `"#FF7A59"` or `var(--primary-color)` |

## Development

- Integration: [`custom_components/hevy_to_ha`](custom_components/hevy_to_ha). The data processing lives in `processing.py` without Home Assistant imports, so it can be tested on its own.
- Cards: one plain JavaScript file with no build step, [`custom_components/hevy_to_ha/frontend/hevy-cards.js`](custom_components/hevy_to_ha/frontend/hevy-cards.js). Open [`demo/index.html`](demo/index.html) through a local web server (for example `python3 -m http.server`) to preview all five cards with sample data.
- Tests: `pytest tests` (the Home Assistant tests need `pytest-homeassistant-custom-component`). CI runs HACS validation, hassfest and the full test suite.

## Credits

Built on the ideas and sensor layout of [ha-hevy-tracker](https://github.com/DisplacedForest/ha-hevy-tracker) by DisplacedForest (MIT). Not affiliated with Hevy.

## License

MIT
