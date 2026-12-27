---
name: paid-ads-practice
description: "Close the loop between ad platforms and what happens in the product. Sends signups, qualified signups, bookings and purchases from product analytics back to Meta (Conversions API: hashed email, phone and user id, click and browser cookies, and for browser events IP, user agent and page URL; consent-checked and deduplicated) and to Google Ads (offline click conversions), checks every day that the events are arriving, reports each week how much of signup traffic can be attributed and where the gaps are, and alerts the team when someone who came from an ad books a meeting. Includes a prompt for a daily ads tracker and funnel. Use when a team wants ad platforms to optimise on real outcomes rather than page views, or wants to know whether its ad attribution can be trusted."
---

# Paid ads

## What to install

The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled. They ship with `DRY_RUN = true`. Before each dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read and what it would have written or posted. Switch `DRY_RUN` off and schedule it only after the team approves.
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
3. Consent, a required choice for both senders: the person property that is true when someone agreed to ad tracking (`CONSENT_PROPERTY`, for example `ad_consent`; people without it are skipped and counted), or `''` only when the team confirms its privacy policy and users' law allow sending without a consent check. For Meta also ask whether Limited Data Use applies (US state privacy laws, `LIMITED_DATA_USE`).
4. Phone: whether a phone property exists (`PHONE_PROP`) and the country calling code for numbers stored without `+` (`DEFAULT_COUNTRY_CODE`, for example `1`; `''` leaves those numbers out).
5. The team's own email domains and test accounts to leave out.
6. The Room for alerts and reports.

## Rules the templates keep

- What leaves your systems, and only when analytics has it. To Meta: SHA-256 of the normalised email, phone and analytics user id; the fbc (click id) and fbp (browser id) cookies; and for browser events the visitor's IP address, user agent and page URL without its query string. Meta's Conversions API asks for those four unhashed, so sending them is allowed by Meta. To Google Ads: the click id (gclid, gbraid or wbraid), conversion time, value and currency, and, only when `SEND_HASHED_EMAIL` is on, the SHA-256 of the normalised email. Nothing else about a person is sent, and logs and messages show counts and hash prefixes, never an email, phone, IP, user agent or click id.
- People without ad consent (`CONSENT_PROPERTY`) are skipped and counted, unless the team explicitly chose `''`.
- Every conversion has a stable event id and is recorded in a ledger, so it is sent once and a resend is deduplicated by the platform.
- The only external writes are the conversion uploads. Budgets, bids, statuses and creatives are never changed.
- Check your privacy policy before sending conversions, and tell people in it that conversion data goes to Meta and Google.
