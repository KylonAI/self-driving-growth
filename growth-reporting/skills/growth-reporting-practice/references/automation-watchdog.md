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
- **Overdue**: switched on, scheduled, not already reported as failing, and no successful run (`delivered` or
  `no_action`) for longer than `interval x GRACE_FACTOR + GRACE_MINUTES`. The interval is the longest normal gap of its
  schedule (cron expressions are expanded, `every` schedules use their period); override per Automation with
  `EXPECTED_MINUTES`. Automations started by webhooks or record changes are never overdue, only failing or paused.
- **A Room that cannot be read** (for example the Agent left it): one line when it starts, one when it clears.

Each problem is an incident per Automation and kind (failing, paused, overdue) kept in state. A known incident is not
repeated, except failing and overdue ones every `REMIND_EVERY_HOURS` (0 turns reminders off). When a reported problem
clears, one `Recovered:` line is posted. When nothing changed, nothing is posted.

The first run takes the baseline: Automations that are already paused are the baseline and are not reported, while
Automations that are switched on and currently failing or overdue are reported.

## What the message looks like

```
**Automation watchdog**: 2 new problems, 1 recovered (48 Automations in 4 Rooms)

- **Weekly pipeline digest** in #growth-ops failed at Dec 1, 09:00 UTC: `HTTP 500 from the CRM export` ([run](...))
- **Signup sync** in #crm has not finished successfully for 4.5 h (expected every 1 h, flagged after 2.5 h).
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
| `__EXPECTED_MINUTES_OVERRIDES__` | per Automation interval in minutes; `0` never judges it overdue |
| `GRACE_FACTOR`, `GRACE_MINUTES`, `REMIND_EVERY_HOURS`, `REPORT_MANUAL_PAUSES`, `DISPLAY_TZ` | as described above |

The Agent running the watchdog must be a member of every watched Room. `__MODEL__` in the shared helpers is not used
by this template (no model calls); any value works. `DRY_RUN` ships `true`: read the first run's log, then set it to
`false`.

## Cost per run

No model calls and no data catalog calls. Workspace API reads only: one per Room, one run list per Automation that ran
since the last check (capped by `MAX_RUN_READS`, four at a time), and one member list per Room only when an Agent could
not be reached. In a test workspace with 9 Rooms and 173 Automations the first run made 128 reads; later runs read the
Room lists plus one run list per Automation that ran in the previous 30 minutes.

## What it does not do

- It does not resume, retry or edit any Automation, and it does not read run outputs beyond the error line.
- It does not forward errors to an error tracker. (The internal version also sent each failure to an error tracker;
  that was dropped here. Add a sink after the `post()` call if you want one.)
- It does not watch Rooms that are not listed, and it cannot tell a deliberate deletion from an accidental one.
- One or two runs that were skipped (`skipped_busy`, `preempted`) do not count as failures; they only matter when
  they keep an Automation from succeeding for longer than its allowed gap.
