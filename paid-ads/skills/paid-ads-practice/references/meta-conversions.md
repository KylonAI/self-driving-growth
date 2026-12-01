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
- `user_data`, each field only when analytics has it:
  - SHA-256 of the normalised email (`em`), of the phone (`ph`, E.164 digits: country code and number, no `+`) and of
    the analytics user id (`external_id`);
  - `fbc` (the `_fbc` cookie, or `fb.1.<time the click id was first seen>.<click id>` built from a raw `fbclid`) and
    `fbp` (the `_fbp` browser id cookie);
  - for browser events (`$lib` = `web`) only: the visitor's IP address and user agent. A server event's IP is your own
    server's, so it is never sent;
- `action_source` `website` with `event_source_url` (origin and path only, the query string is dropped) for browser
  events, `system_generated` for server events such as a payment webhook;
- `custom_data` with `value` and `currency` where the mapping has them;
- with `LIMITED_DATA_USE` set, `data_processing_options: ['LDU']` and its country and state.

## What leaves your systems

Exactly the fields above: hashed email, phone and user id; the fbc and fbp cookies; and for browser events the IP
address, user agent and page URL without its query string. Sending these is allowed by Meta: its Conversions API
documentation asks for the IP address, user agent, fbc and fbp unhashed (do not hash them); everything else that
identifies a person is hashed. Nothing else about the person is read or sent. Logs show counts and the first characters of hashes,
never an email, phone, IP, user agent or click id.

## Consent

`CONSENT_PROPERTY` is chosen at setup: the person property that is true (`true`, `1`, `yes` or `granted`) when the
person agreed to ad tracking. People without a true value are skipped and counted as `no ad consent`. `''` is an
explicit opt-out of the check, for teams whose privacy policy and users' law allow sending without one; the template
ships with a placeholder so the choice is made on purpose.

`LIMITED_DATA_USE` (default `null`) turns on Meta's Limited Data Use for US state privacy laws:
`{ country: 0, state: 0 }` lets Meta geolocate each event from its IP (server events without an IP are not covered),
`{ country: 1, state: 1000 }` marks every event as California.

## Phone numbers

`PHONE_PROP` names the person property with the phone (`''` when you do not collect one). A number stored with `+` or
`00` is international. Anything else is a national number: its leading 0 is dropped and `DEFAULT_COUNTRY_CODE` (digits,
for example `1` or `44`) is put in front. With `DEFAULT_COUNTRY_CODE = ''` national numbers are left out. Numbers that
do not come out as 8 to 15 digits (11 for country code 1) are left out.

## Click ids and fbc

A valid `_fbc` cookie is sent as is. Otherwise a raw click id (`CLICK_ID_PROPS` on the event, then the person's first
click id `$initial_fbclid`) is turned into `fbc` with the time that click id was first seen: for a click id on the event,
the earliest analytics event carrying it (one extra query per run looks this up, from 7 days before the oldest event
read); for the person's first click id, the time the person was first seen. An fbc whose time is unknown, more than 7
days before the event, or after it is left out. Facebook adds `fbclid` to organic (unpaid) links too; Meta still takes
it as a click id, so it is sent the same way.

## How it decides

- **Window:** each run reads the last 24 hours (`LOOKBACK_H`) and back to 1 hour before where the last run stopped,
  plus any event still waiting to retry. The ledger holds every event id already sent, so the overlap is never sent
  twice. **An event that reaches analytics more than 24 hours after it happened (a late import, an offline client) is
  outside the window and is not sent**; raise `LOOKBACK_H` (at most 160, Meta takes events up to 7 days old) if yours
  arrive later. A read that hits the 2,000-row cap continues exactly where it stopped on the next run.
- **Ledger in state** (one entry per Meta event name and event id): `sent`, `failed` (with Meta's error code and
  subcode only, never its text, which can quote values that were sent) or `retry`. Anything sent or failed is never sent
  again. Entries older than 8 days are dropped, because they can no longer be read back. Skipped events
  (`internal account` for emails in `INTERNAL_EMAIL_DOMAINS`, `no ad consent`, `no identifier` when there is no email,
  phone, `fbc` or `fbp`, `no event id`, `older than 7 days`) are not stored one by one: they are counts per day, each
  counted once, so state does not grow with them.
- **Sending:** batches of 200. A rejected batch (one bad event fails the whole request) is retried one event at a time,
  up to 50 per run, so only the bad event fails; a rejected event fails at once.
- **Stops, not tries:** a missing or expired token, a permission error (401, 403, codes 190, 102, 10, 200-299), a
  retired API version (codes 12, 2635) or a wrong dataset id (code 803, or 100 with subcode 33) stops sending for the
  run. The events wait in the ledger without using a try, and the message names the code.
- **Retries:** only temporary errors count as a try (timeouts, 5xx, rate limits, Meta's `is_transient`); after 3 tries
  the event fails and is reported. Meta drops duplicates of the same event id, so a retry cannot double count.
- **Caps:** 2,000 rows per analytics query and 1,000 events per run; the rest wait for the next run.
- **State before message:** the ledger is saved right after sending, before anything is posted. If the save does not
  confirm, the message says so and the run fails visibly. If the post fails, nothing is resent: the message is kept in
  state and posted at the top of the next run's message.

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
with query read access), `CONSENT_PROPERTY`, `DEFAULT_COUNTRY_CODE`, `FBC_PROPS` and `FBP_PROPS` (event properties
where your front end stores the `_fbc` and `_fbp` cookies; leave empty if it does not), `SITE_URL`. Optional:
`PHONE_PROP`, `LIMITED_DATA_USE`, `CLICK_ID_PROPS`, `LOOKBACK_H`.

**Test mode:** set `TEST_EVENT_CODE` to the code from Events Manager > Test events. Every request carries it, test
sends keep their own ledger (so going live later sends the same conversions for real), and messages say "test mode".
Clear it to go live. `DRY_RUN = true` (the default) reads analytics, prints what would be sent (counts and the first
characters of hashes only) and sends nothing.

## Cost

Per run: one analytics query per mapping plus one for the activation, each scanning the last 24 hours of that event,
one more to look up when raw click ids were first seen (only when there are any), and one Conversions API request per
200 new events. A wider `LOOKBACK_H` makes each hourly query scan more; the ledger keeps the result the same. No model
calls and no data catalog calls.

## What it does not do

- Never logs or stores a raw email, phone, IP, user agent or click id: state holds only event ids, times, statuses,
  Meta error codes and daily counts.
- Does not send events that arrived in analytics later than the read window (see Window).
- Does not resend old conversions to fix past data (Meta only removes duplicates within 48 hours).
- Does not install or change the browser pixel, and does not read Meta's reports: `meta-feed-health` checks delivery.
- One dataset per template copy.
