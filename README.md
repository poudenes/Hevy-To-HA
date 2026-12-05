# Hevy Cards for Home Assistant

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)
[![Validate](https://github.com/poudenes/Hevy-Cards-HA/actions/workflows/validate.yml/badge.svg)](https://github.com/poudenes/Hevy-Cards-HA/actions/workflows/validate.yml)

Five Lovelace cards for the [Hevy Tracker integration](https://github.com/DisplacedForest/ha-hevy-tracker).
They need no other dependencies (no button-card, no card-mod), follow your Home Assistant theme in light and dark mode, and have a visual editor.

| Card | Type | Data source |
| --- | --- | --- |
| **Muscle recovery** | `custom:hevy-muscle-recovery-card` | `sensor.hevy_muscle_group_summary` |
| **Weekly volume** | `custom:hevy-weekly-volume-card` | `sensor.hevy_weekly_muscle_volume` |
| **Personal records** | `custom:hevy-personal-records-card` | every `sensor.hevy_*` exercise sensor with a PR |
| **Activity** | `custom:hevy-activity-card` | streak, workout counts, worked-out-today and workout history |
| **Last workout** | `custom:hevy-last-workout-card` | `sensor.hevy_last_workout_summary` (+ history and next workout) |

![Hevy Cards in dark mode](docs/preview-dark.jpg)

## Installation

### HACS (recommended)

1. Open **HACS**, then the menu in the top-right corner, then **Custom repositories**.
2. Add `https://github.com/poudenes/Hevy-Cards-HA` with type **Dashboard**.
3. Search for **Hevy Cards**, install it, and reload your browser.

HACS registers the resource for you (`/hacsfiles/Hevy-Cards-HA/hevy-cards.js`).

### Manual

1. Copy `dist/hevy-cards.js` to `<config>/www/hevy-cards.js`.
2. Go to **Settings → Dashboards → ⋮ → Resources** and add `/local/hevy-cards.js` as a **JavaScript module**.

## Cards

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

Your day streak (with a flame that lights up while it is active), a weekly goal ring, stat tiles for the last 7 days, week streak and total workouts, a Mon–Sun strip of this week, and a heatmap of the last weeks coloured by training volume. The week streak and heatmap come from the `workout_dates` and `workout_summaries` attributes of `sensor.hevy_last_workout_date`.

```yaml
type: custom:hevy-activity-card
weekly_goal: 4          # 0 = hide the goal ring
weeks: 16               # heatmap width, 4–26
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

The cards are one plain JavaScript file with no build step: [`dist/hevy-cards.js`](dist/hevy-cards.js).
Open [`demo/index.html`](demo/index.html) through a local web server (for example `python3 -m http.server`) to preview all five cards with sample data, in light and dark mode.

## License

MIT
