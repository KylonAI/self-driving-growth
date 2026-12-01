# Meta feed health

Automation template: `code/automations/meta-feed-health.ts`. Runs once a day (cron `15 10 * * *`), read only.

## What it watches

For yesterday (the UTC day by default, set `UTC_OFFSET_HOURS` for another), and for each event mapped in
`meta-conversions`:

- **Analytics side:** how many times product analytics (PostHog) recorded the event, leaving out internal accounts, and
  how many of those the sender can send: with ad consent (`CONSENT_PROPERTY`, as in the sender) and a match key (email,
  phone when `PHONE_PROP` is set, or a Meta click id or cookie). For the activation, the people whose last step
  happened yesterday.
- **Meta side:** Meta's own count for that event name on your dataset, from the Graph API dataset stats endpoint
  (`/<dataset id>/stats?aggregation=event`, hourly buckets summed over the same 24 hours).

An Automation cannot read another Automation's state, so this check does not read the sender's ledger: it compares
the two ends of the pipe instead.

## How it decides

Per event, with at least 3 events on one side (`MIN_EVENTS`):

| Finding | Rule | Likely cause named in the message |
| --- | --- | --- |
| missing | analytics has some, Meta 0 | sender not running or failing, token expired, wrong dataset id, event sent under another name, `test_event_code` still set |
| low | Meta under half of the sendable count | sends failing or waiting to retry, events that reached analytics later than the sender's read window, a bad event rejecting a whole batch |
| high | Meta over twice the analytics count | browser pixel and server both send it without the same `event_id`, or internal traffic reaches the pixel |
| weak match keys | over half the consented events have no match key | the front end does not store email, phone, `_fbc` or `_fbp` with the event |

When none of the mapped events reached Meta, one line says so. When Meta cannot be read, the message says why and
lists the analytics counts only.

## The message

Nothing is posted when everything lines up. Otherwise one message:

> **Meta feed check, 2026-03-09**: 1 event(s) off.
> - **Purchase low**: analytics 7 sendable, Meta 1. Likely: part of the sends failed or are waiting to retry, ...
>
> - CompleteRegistration: analytics 45 (45 sendable with a match key), Meta 42
> - Purchase: analytics 7 (7 sendable with a match key), Meta 1

## Configuration

Paste the same `CONVERSIONS`, `ACTIVATION`, `INTERNAL_EMAIL_DOMAINS`, `CONSENT_PROPERTY`, `PHONE_PROP`, `FBC_PROPS`,
`FBP_PROPS` and PostHog settings as in `meta-conversions`. Plus `DATASET_ID` and `META_READ_TOKEN_ENV`: a Connection holding a token that can read the
dataset (a system user token with `ads_read` on the business that owns it). The Conversions API token from Events
Manager usually can only send events and gets "Missing Permission" on the stats endpoint. Thresholds: `MIN_EVENTS`,
`LOW_RATIO`, `HIGH_RATIO`.

## Cost

Per run: one analytics query per mapping plus one for the activation, and one to a few Graph API reads (at most 10
pages). No model calls, no data catalog calls. State holds the day checked and the counts.

## What it does not do

- Sends nothing to Meta and changes nothing in analytics.
- Meta's counts include browser pixel events with the same name (Meta keeps one when both carry the same `event_id`),
  and test events are not counted. It flags gaps; it does not prove attribution.
- Does not look at match quality scores (Events Manager shows those) or ad performance.
