---
name: paid-ads-practice
description: Close the loop between ad platforms and what happens in the product. Sends signups, qualified signups, bookings and purchases from product analytics back to Meta (Conversions API, hashed identifiers, deduplicated) and to Google Ads (offline click conversions), checks every day that the events are arriving, reports each week how much of signup traffic can be attributed and where the gaps are, and alerts the team when someone who came from an ad books a meeting. Includes a prompt for a daily ads tracker and funnel. Use when a team wants ad platforms to optimise on real outcomes rather than page views, or wants to know whether its ad attribution can be trusted.
---

# Paid ads

## What to install

The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled. They ship with `DRY_RUN = true`: run once, read the log, then switch it off and schedule it.
- `meta-conversions.ts`: hourly, conversions to the Meta Conversions API. See `references/meta-conversions.md`.
- `meta-feed-health.ts`: daily, are the events reaching Meta. See `references/meta-feed-health.md`.
- `google-offline-conversions.ts`: daily, click conversions to Google Ads. See `references/google-offline-conversions.md`.
- `attribution-coverage.ts`: weekly, how much of signup traffic is attributed. See `references/attribution-coverage.md`.
- `ad-booking-alert.ts`: when a person from an ad books a meeting. See `references/ad-booking-alert.md`.

Prompt in `prompts/`: `ads-tracker-daily.md`.

The weekly per-client Google Ads and Meta report is already open-sourced in [marketing-agencies](https://github.com/KylonAI/self-driving-business/tree/main/marketing-agencies) (KylonAI/self-driving-business) and is not repeated here.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The product analytics project and which events count as signup, qualified signup, booking and purchase (with value and currency).
2. Meta: the pixel or dataset id and an access token with permission to send events; Google Ads: customer id, the conversion actions, a developer token and OAuth credentials. Keys go into Connections, never into code.
3. The team's own email domains and test accounts to leave out.
4. The Room for alerts and reports.

## Rules the templates keep

- Only hashed identifiers (SHA-256 of normalised email or phone) and click ids leave your systems; raw personal data is never sent or logged.
- Every conversion has a stable event id and is recorded in a ledger, so it is sent once and a resend is deduplicated by the platform.
- The only external writes are the conversion uploads. Budgets, bids, statuses and creatives are never changed.
- Check consent and your privacy policy before sending conversions; leave out people who opted out of tracking.
