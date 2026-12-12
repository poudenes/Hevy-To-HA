<img src="custom_components/hevy_to_ha/brand/icon.png" width="96" align="right" alt="Hevy to HA icon">

# Hevy to HA

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://hacs.xyz/docs/faq/custom_repositories)
[![Validate](https://github.com/poudenes/Hevy-To-HA/actions/workflows/validate.yml/badge.svg)](https://github.com/poudenes/Hevy-To-HA/actions/workflows/validate.yml)

Your complete [Hevy](https://www.hevyapp.com) workout history in Home Assistant, plus six dashboard cards, in one install.

- **Full history.** On first setup the integration downloads every workout you ever logged. After that it only fetches changes (new, edited and deleted workouts) through the Hevy events API.
- **Sensors** for your last workout, streaks, weekly volume, muscle recovery, the next routine, body measurements and one sensor per exercise with your all-time PR.
- **Long-term statistics** (optional) for workouts, volume, duration, sets and body weight, going back to your first workout, ready for statistics graphs and the Energy-style history views.
- **A calendar** with every workout.
- **Live workouts**: train from a dashboard card with sets, reps, RPE and a rest timer, then send the workout to Hevy.
- **Six Lovelace cards** that load automatically. No button-card, card-mod or separate resource needed.

![Hevy to HA cards: a workout in progress, activity and last workout](docs/preview-dark.jpg)

## Requirements

- Home Assistant 2024.12 or newer
- A Hevy **Pro** account and an API key from [hevy.com/settings?developer](https://hevy.com/settings?developer) (Settings → Developer)

## Installation

> [!IMPORTANT]
> Using [Hevy Workout Tracker](https://github.com/DisplacedForest/ha-hevy-tracker)? Remove it completely **before** you install Hevy to HA: delete the integration under **Settings → Devices & services**, remove its HACS download and restart Home Assistant. Hevy to HA uses the same entity IDs (`sensor.hevy_*`), so with both installed you get duplicate entities ending in `_2`. Keep your API key at hand; you can find it again at [hevy.com/settings?developer](https://hevy.com/settings?developer).

### HACS (recommended)

1. Open **HACS**, then the menu in the top-right corner, then **Custom repositories**.
2. Add `https://github.com/poudenes/Hevy-To-HA` with type **Integration**.
3. Search for **Hevy to HA**, download it and restart Home Assistant.
4. Go to **Settings → Devices & services → Add integration → Hevy to HA** and enter your API key.

The setup shows your account name and how many workouts it will import, then asks for units, how often to check for new workouts and whether to create long-term statistics. You can change these later under **Configure**.

### Manual

Copy `custom_components/hevy_to_ha` to `<config>/custom_components/hevy_to_ha`, restart Home Assistant and add the integration as above.

## Entities

All entities belong to one device called **Hevy**.

| Entity | State | Notable attributes |
| --- | --- | --- |
| `sensor.hevy_workout_count` | total workouts | |
| `sensor.hevy_last_workout_date` | start of the last workout | `workout_dates`, `workout_summaries` and `first_workout_date` for the full history (not stored by the recorder) |
| `sensor.hevy_last_workout_summary` | last workout title | exercises, sets, best sets, volume, duration |
| `sensor.hevy_weekly_workout_count` | workouts in the last 7 days | |
| `sensor.hevy_current_streak` | day streak (one rest day allowed) | |
| `sensor.hevy_muscle_group_summary` | muscle groups due | `days_since_last`, `muscles_due`, `muscle_load` (working sets per muscle, 7 and 30 days; not stored by the recorder) |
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

### Several accounts

Add the integration once per Hevy account, for example for your partner. Each account gets its own device, sensors, history and live workout.

1. Add **Hevy to HA** again with the other person's API key.
2. Rename the new device (for example to *Hevy Partner*) and let Home Assistant rename the entity IDs, so they become `sensor.hevy_partner_…` instead of ending in `_2`.
3. On their dashboard, point the cards at their sensors: `entity` on the recovery, volume, last workout and workout cards, the `*_entity` options on the activity card, and `account_entity` (any of their Hevy sensors) on the personal records card.

The first account keeps the statistic IDs `hevy_to_ha:workouts` and so on; later accounts get their own, such as `hevy_to_ha:workouts_<account>`. Actions take `config_entry_id` to choose the account; the workout card sends it by itself.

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

## Actions

Four actions (services) let scripts, automations and voice assistants read your training data and log workouts. They return their result as response data, so use them with `response_variable` or try them under **Developer tools → Actions**. `config_entry_id` is only needed when more than one Hevy account is set up. Weights and distances use the units configured for the integration.

| Action | What it does |
| --- | --- |
| `hevy_to_ha.get_workout_history` | Workouts of the last `days` (default 30, up to 3650) with every exercise and set, plus a summary (count, volume, workout days, averages). Read from the local history, no API call. |
| `hevy_to_ha.get_exercise_catalog` | The cached exercise catalog including your custom exercises: the exact names and IDs `log_workout` accepts. |
| `hevy_to_ha.get_routines` | Your saved routines with every set, fetched from Hevy. Their `exercises` can be passed straight to `log_workout`. |
| `hevy_to_ha.log_workout` | Saves a completed workout to Hevy, then syncs so it shows up in the sensors and cards right away. |

```yaml
action: hevy_to_ha.get_workout_history
data:
  days: 7
response_variable: history
```

`log_workout` takes a `title` and a list of `exercises`. Each exercise needs a `name` from the catalog (matched case-insensitively) or an `exercise_template_id`, and at least one set. A set has an optional `type` (`warmup`, `normal`, `failure`, `dropset`) and at least one of `weight`, `reps`, `duration_seconds`, `distance`; `rpe` (6–10) is optional. The time defaults to now; give `start_time`/`end_time` and/or `duration_minutes` to set it. `description` and `is_private` are optional.

```yaml
action: hevy_to_ha.log_workout
data:
  title: Push day
  duration_minutes: 60
  exercises:
    - name: Bench Press (Barbell)
      sets:
        - { type: warmup, weight: 40, reps: 10 }
        - { weight: 80, reps: 8, rpe: 8 }
        - { weight: 80, reps: 7 }
    - name: Running
      sets:
        - { distance: 3.2, duration_seconds: 1080 }
```

The response holds the new `workout_id`. A workout logged by mistake can only be deleted in the Hevy app. If logging fails with a timeout or server error, check the Hevy app before trying again: the workout may have been saved anyway, which is also why the integration never retries it on its own.

## Live workouts

Train straight from Home Assistant, for example on a tablet in your gym: pick a routine on the **Workout** card, log every set with weight, reps and RPE, and a rest timer starts after each set. When you finish, the completed sets are sent to Hevy as one workout and show up in all sensors and cards.

- Sets are prefilled from your routine; empty values come from your previous session, which is also shown under every set ("Last time 60 kg × 8").
- The rest timer uses the rest time set per exercise in the Hevy routine. Supersets alternate between their exercises and rest after each round.
- Progress is stored in Home Assistant, so a reload, a restart or switching between phone and tablet loses nothing.
- **Test mode** (on the card, or `test_mode: true` on `start_workout`) runs through the whole workout but sends nothing to Hevy. Use it to try things out: a real workout can only be deleted in the Hevy app.
- Hevy does not show a workout from Home Assistant live in the app; it appears there once you finish.

Two extra entities follow the workout:

| Entity | State | Notable attributes |
| --- | --- | --- |
| `sensor.hevy_active_workout` | `idle`, `active` or `resting` | `routines`, `progress`, `session` (every exercise and set), `last_result` |
| `sensor.hevy_rest_timer` | when the current rest ends (timestamp) | `seconds`, `exercise`, `next` |

Events: `hevy_to_ha_workout_started`, `hevy_to_ha_rest_finished` (with `next`) and `hevy_to_ha_workout_finished`. For example, a notification on your phone when the rest is over:

```yaml
triggers:
  - trigger: event
    event_type: hevy_to_ha_rest_finished
actions:
  - action: notify.mobile_app_my_phone
    data:
      title: Rest is over
      message: "Next: {{ trigger.event.data.next }}"
```

The card uses these actions, and you can call them yourself too. Exercises and sets are numbered from 0.

| Action | What it does |
| --- | --- |
| `hevy_to_ha.start_workout` | Start a routine (`routine_id`, optional `test_mode`, `replace`). |
| `hevy_to_ha.update_set` | Change `type`, `weight`, `reps`, `duration_seconds`, `distance` or `rpe` of a set. |
| `hevy_to_ha.complete_set` | Mark a set as done (the current set when `exercise`/`set` are left out) and start the rest timer. |
| `hevy_to_ha.uncomplete_set` / `select_set` | Undo a completed set / make a set the current one. |
| `hevy_to_ha.add_set` / `remove_set` | Add a set (copy of the last one) / remove a set. |
| `hevy_to_ha.adjust_rest` / `skip_rest` | Add or remove `seconds` from the rest timer / end it now. |
| `hevy_to_ha.finish_workout` | Send the completed sets to Hevy (nothing in test mode) and end the workout. |
| `hevy_to_ha.cancel_workout` | Discard the workout without sending anything. |
| `hevy_to_ha.refresh_routines` | Fetch your routines from Hevy now. |

If sending fails, the workout stays open. Finishing again first checks whether Hevy received it anyway, so it is not saved twice.

## Cards

The cards are registered automatically. Add them through **Add card** (search for "Hevy") or in YAML.

| Card | Type | Data source |
| --- | --- | --- |
| **Muscle recovery** | `custom:hevy-muscle-recovery-card` | `sensor.hevy_muscle_group_summary` |
| **Weekly volume** | `custom:hevy-weekly-volume-card` | `sensor.hevy_weekly_muscle_volume` |
| **Personal records** | `custom:hevy-personal-records-card` | every `sensor.hevy_*` exercise sensor with a PR |
| **Activity** | `custom:hevy-activity-card` | streak, workout counts, worked-out-today and the full workout history |
| **Last workout** | `custom:hevy-last-workout-card` | `sensor.hevy_last_workout_summary` (+ history and next workout) |
| **Workout** | `custom:hevy-live-workout-card` | `sensor.hevy_active_workout` |
| **Muscle map** | `custom:hevy-muscle-map-card` | `sensor.hevy_muscle_group_summary` |


### Muscle recovery

<img src="docs/cards/muscle-recovery.jpg" width="380" alt="Muscle recovery card">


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

<img src="docs/cards/weekly-volume.jpg" width="380" alt="Weekly volume card">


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

<img src="docs/cards/personal-records.jpg" width="380" alt="Personal records card">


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

<img src="docs/cards/activity.jpg" width="380" alt="Activity card">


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

<img src="docs/cards/last-workout.jpg" width="380" alt="Last workout card">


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

### Workout

<p>
  <img src="docs/cards/workout-routines.jpg" width="380" alt="Workout card: choose a routine">
  <img src="docs/cards/workout-active.jpg" width="380" alt="Workout card during a workout, with the rest timer running">
</p>


Shows your routines with a play button. During a workout: elapsed time and progress, the rest timer with −15 / +15 / Skip, and every exercise with its sets. Tap − / + or type a value, tap the set number to switch between normal, warm-up (W), failure (F) and drop set (D), tap **RPE** to pick 6–10 (or remove the set), and tap ✓ to complete the set. **Finish** asks for confirmation before anything is sent to Hevy. The ↻ button next to *Routines* fetches your routines right away, for example after creating one in the Hevy app (otherwise they refresh every 6 hours).

The card finds `sensor.*_active_workout` by itself, also when you renamed the Hevy device and your entity IDs changed.

```yaml
type: custom:hevy-live-workout-card
test_mode: true         # send nothing to Hevy while you try it out
show_previous: true     # "Last time …" under every set
weight_step: 0          # 0 = 2.5 kg / 5 lbs
```

### Muscle map

<img src="docs/cards/muscle-map.jpg" width="380" alt="Muscle map card">

A male or female body, front and back, with every muscle coloured by how many working sets it got in the last 7 or 30 days: the more sets, the stronger (on a light theme also darker) the colour. A secondary muscle of an exercise counts half a set, warm-up sets don't count. Tap a muscle to see its sets and the exercises that trained it. Groups that aren't on the body, such as cardio, are listed below it.

```yaml
type: custom:hevy-muscle-map-card
entity: sensor.hevy_muscle_group_summary
body: male          # or female
view: both          # front, back or both
period: 7d          # or 30d
target_sets: 0      # sets for the darkest colour; 0 = your most trained muscle
show_legend: true
show_details: true
color: "#4ECDC4"    # optional
```

## Options for every card

| Option | Default | Description |
| --- | --- | --- |
| `title` | card name | Header title |
| `show_header` | `true` | Show or hide the header |
| `accent_color` | `#4ECDC4` | Any CSS colour, e.g. `"#FF7A59"` or `var(--primary-color)` |

## Development

- Integration: [`custom_components/hevy_to_ha`](custom_components/hevy_to_ha). The data processing lives in `processing.py` without Home Assistant imports, so it can be tested on its own.
- Cards: one plain JavaScript file with no build step, [`custom_components/hevy_to_ha/frontend/hevy-cards.js`](custom_components/hevy_to_ha/frontend/hevy-cards.js). Open [`demo/index.html`](demo/index.html) through a local web server (for example `python3 -m http.server`) to preview all six cards with sample data (`?lang=en`, `?light=1`, `?only=wk&scene=workout` help with screenshots).
- Tests: `pytest tests` (the Home Assistant tests need `pytest-homeassistant-custom-component`). CI runs HACS validation, hassfest and the full test suite.

## Credits

Built on the ideas and sensor layout of [ha-hevy-tracker](https://github.com/DisplacedForest/ha-hevy-tracker) by DisplacedForest (MIT). Not affiliated with Hevy; the Hevy name and logo belong to Hevy and are only used to show what this integration connects to. Home Assistant 2026.3 or newer shows the icon from the integration's `brand` folder.

## License

MIT
