# Growth reporting

Your growth numbers every morning, the story every Monday, and an alarm when the pipes behind them stop.

- **A daily card.** Yesterday's signups, activations and paid conversions by channel, against the same weekday last week and the 7-day average, with one or two lines on what moved.
- **A Monday brief.** The funnel for last week against the week before and the 4-week average, by channel, landing page and campaign; the biggest movers with evidence; what is unknown; three next steps for a person to decide.
- **A watchdog for the Automations.** A message when an Automation fails, is paused or misses a scheduled start, and one line when it recovers.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/growth-reporting-practice](skills/growth-reporting-practice/) | The skill an agent follows to set it up, three Automation templates, one prompt and the references |

## Set it up for a client

1. Add `skills/growth-reporting-practice` as a skill and ask the agent to set it up. It asks for the analytics events, the time zone, the channel rules and the Rooms to watch, one at a time.
2. The templates ship with `DRY_RUN = true`. Run each once, read the log, then switch it off and schedule it.

Automation templates (`skills/growth-reporting-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `growth-daily-card.ts` | Daily | Product analytics | One card |
| `growth-weekly-brief.ts` | Mondays | Product analytics | One brief |
| `automation-watchdog.ts` | Every 30 minutes | The workspace's Automations and their runs | A message only for a new failure, pause, deletion or stopped schedule, and a line on recovery |

Prompt: a weekly competitor go-to-market overview.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `growth-daily-card.ts` | Dry run on real analytics data, writing nothing | Event check plus 4 of 4 queries, 0 errors, one card (signups, activations, paid and revenue by channel, one move found, its sentence written with fact slots); a rerun with last run's state stubbed (a local state file read by the SDK stand-in) posts nothing |
| `growth-weekly-brief.ts` | Dry run on real analytics data, writing nothing | Event check plus 5 of 5 queries, one brief with 3 movers, 1 unknown and 3 next steps, all prose through fact slots; a first attempt lost the signups query to analytics timeouts and showed it under Unknown, and the rerun read all five; a rerun with last run's state stubbed (local state file) posts nothing |
| Fact slots, both growth templates | Throwaway checks, not shipped | Sentences written with slots are kept and filled; sentences with typed digits, a `%` sign or number words (twice, double, half, three times, tenfold, a third), unknown slots or no closing punctuation are dropped |
| Links and queries, both growth templates | Throwaway checks, not shipped | Landing paths and campaigns such as `/www.evil.example` come out with no domain and in backticks; HogQL literals escape quotes and backslashes (checked against the live API); Gmail, Docs, the Gmail app, GitHub and own subdomains get the documented channels |
| `automation-watchdog.ts` | Dry runs on a real workspace with 10 Rooms configured (9 readable), writing nothing | 173 Automations read; first run would post 3 lines (2 failing, 1 Room it could not read); a second run, with the first run's state in a local state file read by the SDK stand-in, posts nothing |
| `automation-watchdog.ts` rules | Throwaway checks, not shipped: a stand-in workspace API over six checks 30 minutes apart, plus cron cases | A stopped schedule is flagged from `nextRunAt`, from a cron in its own time zone and from an override, and not within the grace or for webhooks; a flapping Automation is alerted once and recovers only after two successes; the same error within 6 h is held back (also when only its timestamps and request ids change) and a new error is alerted, once; a job that fails, succeeds once and then stops its schedule is still flagged; an unreadable run list gets one line on the third check; a run in progress is read again until it finishes |
| Not tested | Revenue figures against a billing system; a real stopped schedule (none in the test workspace); the prompt has not been run from this package | |
