---
name: growth-reporting-practice
description: Give a growth team one daily card and one weekly brief from product analytics, and catch the Automations that feed them when they break. A daily card with yesterday's signups, activations and paid conversions by channel against last week; a Monday brief with the funnel, the biggest movers with evidence, what is unknown, and three next steps for a person to decide; and a watchdog that posts when an Automation fails, is paused or stops finishing on time, and when it recovers. Includes a prompt for a weekly competitor go-to-market overview. Use when a team wants its growth numbers in one place every morning, or wants to know the moment a sync or report silently stops.
---

# Growth reporting

## What to install

The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled. They ship with `DRY_RUN = true`: run once, read the log, then switch it off and schedule it.
- `growth-daily-card.ts`: daily card. See `references/growth-daily-card.md`.
- `growth-weekly-brief.ts`: Monday brief. See `references/growth-weekly-brief.md`.
- `automation-watchdog.ts`: every 30 minutes, failed, paused or stalled Automations. See `references/automation-watchdog.md`.

Prompt in `prompts/`: `competitor-gtm-overview.md`.

Related: the ad-side daily numbers are in the paid-ads module of this repo (`prompts/ads-tracker-daily.md`), and the per-client weekly ads report is in [marketing-agencies](https://github.com/KylonAI/self-driving-business/tree/main/marketing-agencies).

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The analytics project and the events for signup, activation and paid; the team's time zone.
2. How channels are defined from UTMs and referrers (the templates ship a sensible default).
3. The Rooms whose Automations the watchdog should watch, and the Room for alerts.

## Rules the templates keep

- Read only. The only writes are their own messages.
- Numbers are computed in code; the model only writes sentences about them, and what it writes is cleaned so links come from code.
- A source that fails is named as unavailable, never shown as zero.
