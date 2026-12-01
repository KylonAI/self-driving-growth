# Growth reporting

Your growth numbers every morning, the story every Monday, and an alarm when the pipes behind them stop.

- **A daily card.** Yesterday's signups, activations and paid conversions by channel, against the same weekday last week and the 7-day average, with one or two lines on what moved.
- **A Monday brief.** The funnel for last week against the week before and the 4-week average, by channel, landing page and campaign; the biggest movers with evidence; what is unknown; three next steps for a person to decide.
- **A watchdog for the Automations.** A message when an Automation fails, is paused or stops finishing on time, and one line when it recovers.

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
| `automation-watchdog.ts` | Every 30 minutes | The workspace's Automations and their runs | A message only for a new failure, pause, deletion or stall, and a line on recovery |

Prompt: a weekly competitor go-to-market overview.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `growth-daily-card.ts` | Dry run on real analytics data, writing nothing | 4 of 4 queries, 0 errors, one card (signups, activations, paid by channel, one move found); a rerun with saved state posts nothing; invented figures in model text are dropped |
| `growth-weekly-brief.ts` | Dry run on real analytics data, writing nothing | 5 of 5 queries (one transient error retried), one brief with 3 movers, 1 unknown and 3 next steps |
| `automation-watchdog.ts` | Dry runs on a real workspace's 10 Rooms, writing nothing | 173 Automations read; first run would post 3 lines (2 failing, 1 Room it could not read); a second run posts nothing; with the clock moved forward and faked changes it reports pauses, a deletion, overdue runs and recoveries |
| Not tested | Revenue figures against a billing system; the prompt has not been run from this package | |
