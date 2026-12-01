# Meta conversions

Automation template: `code/automations/meta-conversions.ts`. Runs every hour (cron `7 * * * *`).

## What it does

Reads new conversion events from product analytics (PostHog, HogQL), turns each into a Meta Conversions API event and
sends them in batches to your Meta dataset (pixel). Each mapping in `CONVERSIONS` names an analytics event, the Meta
event it becomes (a standard event such as `CompleteRegistration`, `Purchase`, `Schedule`, `Lead`, or a custom name),
and where the value and currency come from. `ACTIVATION` adds one more: a person who did the signup event and then every
step event within N days (for example finished setup and created a first project), sent once at the time of the last step.

Each event carries:

- `event_name`, `event_time` (the analytics time), `event_id`, `action_source`;
- `event_id` stable per person and event (`person`), the analytics event id (`event`, for repeatable events such as
  purchases), or the id your browser pixel already sent (`property:<name>`), so Meta keeps one copy of the two;
- `user_data`: SHA-256 of the normalised email (`em`) and phone (`ph`, digits with country code), SHA-256 of the user
  id (`external_id`), `fbc` (the `_fbc` cookie, or `fb.1.<time>.<click id>` from a raw click id), `fbp`, and the
  visitor's IP and user agent only for browser events (`$lib` = `web`). A server event's IP is your own server's, so
  it is never sent;
- `action_source` `website` with `event_source_url` (origin and path only, the query string is dropped) for browser
  events, `system_generated` for server events such as a payment webhook;
- `custom_data` with `value` and `currency` where the mapping has them.

## How it decides

- **Window:** each run reads the last 3 hours and back to 1 hour before where the last run stopped, plus any event still
  waiting to retry. Never more than 7 days back: Meta rejects a whole request when one event is older.
- **Ledger in state** (one entry per Meta event name and event id): `sent`, `skipped` with a reason (`internal account`
  for emails in `INTERNAL_EMAIL_DOMAINS`, `no identifier` when there is no email, phone, `fbc` or `fbp`, `no event id`,
  `older than 7 days`), `failed`, or `retry`. Anything sent, skipped or failed is never sent again. Entries older than 8
  days are dropped, because they can no longer be read back.
- **Sending:** batches of 200. A rejected batch (one bad event fails the whole request) is retried one event at a time,
  up to 50 per run, so only the bad event fails. Timeouts, 5xx, rate limits and token errors are retried on the next
  runs, at most 3 tries; Meta drops duplicates of the same event id, so a retry cannot double count.
- **Caps:** 2,000 rows per analytics query and 1,000 events per run; the rest wait for the next run.

## The message

Posted only when something failed (a final send failure, an analytics read that failed, a token error; the same
error is not repeated every hour), or on the first send of the day:

> **Conversions to Meta**
> - Yesterday (2026-03-09, UTC): sent 57 (CompleteRegistration 43, QualifiedSignup 8, Purchase 6); skipped 3 (no identifier 3); failed 0
> - First send today: 6 (CompleteRegistration 5, Purchase 1)

"Sent" means Meta received the event, not that it matched an ad.

## Configuration

`CONVERSIONS`, `ACTIVATION`, `INTERNAL_EMAIL_DOMAINS`, `DATASET_ID`, `META_TOKEN_ENV` (a Connection holding the
Conversions API token from Events Manager), `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_KEY_ENV` (a personal API key
with query read access), `FBC_PROPS` and `FBP_PROPS` (event properties where your front end stores the `_fbc` and `_fbp`
cookies; leave empty if it does not), `SITE_URL`. Optional: `PHONE_PROP`, `CLICK_ID_PROPS`.

**Test mode:** set `TEST_EVENT_CODE` to the code from Events Manager > Test events. Every request carries it, test
sends keep their own ledger (so going live later sends the same conversions for real), and messages say "test mode".
Clear it to go live. `DRY_RUN = true` (the default) reads analytics, prints what would be sent (counts and the first
characters of hashes only) and sends nothing.

## Cost

Per run: one analytics query per mapping plus one for the activation, and one Conversions API request per 200 events.
No model calls and no data catalog calls.

## What it does not do

- Never logs or stores a raw email, phone, IP, user agent or click id: state holds only event ids, times and statuses.
- Does not resend old conversions to fix past data (Meta only removes duplicates within 48 hours).
- Does not install or change the browser pixel, and does not read Meta's reports: `meta-feed-health` checks delivery.
- One dataset per template copy.
