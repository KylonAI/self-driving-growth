# Automation watchdog

Template: `code/automations/automation-watchdog.ts`. Suggested schedule: every 30 minutes (`*/30 * * * *`).

## What it watches

Every Automation in the Rooms you list in `ROOMS`, read through the workspace API with the Automation's own runtime
credential: the Automation list of each Room (on/off state, pause reason, schedule, last run time) and, for each
Automation that ran since the last check, its latest runs. Nothing else is read, and nothing is changed.

## What is worth a message

- **Newly failing**: the latest finished run ended `failed`, `error` or `guardrail_stopped`. The line carries the first
  line of the error and a link to the run. One message when it starts, not one per failed run.
- **Failed, then recovered between two checks**: a failed run followed by a success. One line, once.
- **Agent could not run**: when the platform says the Agent behind several Automations could not be reached or is out
  of quota, those failures become one line per Agent instead of one per Automation.
- **Paused**: an Automation that was on last time and is off now. Platform pauses (repeated failures, guardrail, credit
  protection) are always reported; pauses by a person only with `REPORT_MANUAL_PAUSES = true`.
- **Deleted or archived**: an Automation seen last time that is no longer listed in a Room that was read this time.
- **Overdue (a stopped schedule)**: switched on, scheduled, its latest run did not fail, a start was due more than
  `GRACE_MINUTES` ago, and no run has started since. The due time is the platform's own `nextRunAt`; when the API gives
  none, it is the last time the cron expression should have fired (in the Automation's time zone) or the last start plus
  the `every` period. `EXPECTED_MINUTES` overrides this per Automation: overdue when no run has started for that many
  minutes (plus the grace), and `0` never judges it. Automations started by webhooks or record changes are never
  overdue, only failing or paused. Any start clears it (the platform stamps `lastRunAt` when a run starts), so a run
  that starts and then fails is reported as failing, not overdue. A failing incident still waiting for its second
  success does not hide a stopped schedule: the check runs whenever the latest run succeeded.
- **A run list that cannot be read** for `RUN_READ_FAILS` (3) checks in a row: one line on the third check, and one
  `Recovered:` line when it can be read again. Before that it is only a note under the message.
- **A Room that cannot be read** (for example the Agent left it): one line when it starts, one when it clears.

Each problem is an incident per Automation and kind (failing, paused, overdue) kept in state. A known incident is not
repeated, except failing and overdue ones every `REMIND_EVERY_HOURS` (0 turns reminders off), and a failing Automation
whose error changes (one line with the new error, compared as below). When a reported problem clears, one `Recovered:` line is posted.
When nothing changed, nothing is posted.

Flap damping:
- A failing Automation counts as recovered only after `RECOVER_AFTER` (2) successful runs in a row; one success
  between failures keeps the incident open, with no line.
- Errors are compared on a normalised key (timestamps, UUIDs, long hex ids and digit runs replaced, first 60
  characters), so an error that only differs by its request id or time counts as the same error.
- After an alert, the same Automation is not alerted again for the same error (or for overdue again) within
  `COOLDOWN_HOURS` (6). The incident is still tracked quietly, its reminder still comes after `REMIND_EVERY_HOURS`, and
  when it clears no `Recovered:` line is posted for it. A different error is alerted at once, including the "now with a
  different error" line for an incident that is still open, which follows the same cool-down.

A run that is still in progress (`running`, `queued` and similar) is not judged: the watchdog keeps its previous
`lastRunAt` for that Automation, so the run list is read again on the next check, after the run has finished.

The first run takes the baseline: Automations that are already paused are the baseline and are not reported, while
Automations that are switched on and currently failing or overdue are reported.

## What the message looks like

```
**Automation watchdog**: 2 new problems, 1 recovered (48 Automations in 4 Rooms)

- **Weekly pipeline digest** in #growth-ops failed at Dec 1, 09:00 UTC: `HTTP 500 from the CRM export` ([run](...))
- **Signup sync** in #crm has not started a run since Dec 1, 07:00 UTC: one was due at Dec 1, 08:00 UTC (its next run time on the platform), 1.5 h ago.
- Recovered: **Ad spend pull** in #ads finished successfully at Dec 1, 08:47 UTC.
```

At most `MAX_LINES` lines; failures, pauses and deletions come before overdue lines, and the rest are counted.

## Configuration

| Setting | Meaning |
|---|---|
| `__WORKSPACE_ID__` | the workspace id |
| `__RUNTIME_CREDENTIAL_ENV__` | the runtime credential variable name from `workflow help` (Data APIs); `P2_API_BASE` comes from the runtime |
| `__WATCHED_ROOMS__` | room id to display name, for example `{ 'r00000000001': 'growth-ops' }` |
| `__RUN_URL_TEMPLATE__` | web link to a run with `{room}`, `{automation}`, `{run}`; `''` shows the run id |
| `__IGNORED_AUTOMATION_IDS__` | Automations never reported |
| `__EXPECTED_MINUTES_OVERRIDES__` | per Automation: overdue when no run has started for this many minutes; `0` never judges it overdue |
| `GRACE_MINUTES`, `REMIND_EVERY_HOURS`, `RECOVER_AFTER`, `COOLDOWN_HOURS`, `RUN_READ_FAILS`, `REPORT_MANUAL_PAUSES`, `DISPLAY_TZ` | as described above |

The Agent running the watchdog must be a member of every watched Room. `__MODEL__` in the shared helpers is not used
by this template (no model calls); any value works. `DRY_RUN` ships `true`: read the first run's log, then set it to
`false`.

## Cost per run

No model calls and no data catalog calls. Workspace API reads only: one per Room, one run list per Automation that ran
since the last check (capped by `MAX_RUN_READS`, four at a time), and one member list per Room only when an Agent could
not be reached. In a test workspace with 10 Rooms configured (9 readable) and 173 Automations the first run made 129
reads (10 Room lists, 119 run lists); later runs read the Room lists plus one run list per Automation that ran in the
previous 30 minutes (or still had a run in progress last time).

## What it does not do

- It does not resume, retry or edit any Automation, and it does not read run outputs beyond the error line.
- It does not forward errors to an error tracker. (The internal version also sent each failure to an error tracker;
  that was dropped here. Add a sink after the `post()` call if you want one.)
- It does not watch Rooms that are not listed, and it cannot tell a deliberate deletion from an accidental one.
- Runs that were skipped (`skipped_busy`, `preempted`) do not count as failures. Overdue means a scheduled start did
  not happen: a run that starts and then hangs without finishing is not caught by it.
