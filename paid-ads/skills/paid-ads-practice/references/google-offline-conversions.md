# Google offline conversions

Template: `code/automations/google-offline-conversions.ts`. Schedule: daily (for example cron `37 12 * * *`).

## What it does

Once a day it reads the conversions that matter (signup, activation, purchase) from PostHog and uploads the ones that came from a Google ad click to Google Ads as click conversions. Bidding then learns from what people did in the product, not from page views.

1. One HogQL query reads the configured events of the last 30 days that carry a Google click id: `gclid`, `gbraid` or `wbraid` on the event itself, or the person's first click id (`$initial_gclid`, `$initial_gbraid`, `$initial_wbraid`). Timestamps are forced to UTC in the query; local wall time sent as UTC puts conversions before their click and Google rejects them.
2. Each event becomes one conversion for its configured conversion action: one per person and action (so a signup event that fires twice is sent once), or one per analytics event for actions marked `repeatable: true` (a purchase, a renewal). The click id on the event wins; otherwise the person's first click id is used and the person's first-seen time stands in for the click time. A value property in cents is divided by the action's `valueDivisor` (for example 100).
3. Skipped, with the reason counted: clicks older than the click window (80 days by default, Google takes up to 90), your own or test email domains, and people without ad consent (`CONSENT_PROPERTY`).
4. Everything not yet in the ledger is uploaded with `uploadClickConversions` and `partial_failure`, oldest first, up to 500 per run.

## Sent once

- Every conversion has a stable id: the first 32 hex characters of SHA-256 of the person id (or, for repeatable actions, the analytics event id) and the action id. It is sent as `order_id`, so Google itself rejects a second copy.
- The ledger in the Automation's state records each id as sent, retry or failed. Sent and failed ids are never uploaded again.
- Temporary errors count as a try and are retried on the next runs, at most 3 tries, then reported: a click that is too recent, a busy API, a partial failure Google could not tie to a row (`UNMATCHED_PARTIAL_FAILURE`), and a whole request that failed with 429, 5xx or a network error. Permanent errors (for example `EXPIRED_EVENT`, `UNPARSEABLE_GCLID`) are reported at once and held for a person.
- Sign-in and request-level problems stop the upload for the run and do not count as a try: a missing credential, a failed OAuth sign-in, 401 or 403, and any other 4xx on the whole request (a retired `GOOGLE_ADS_API_VERSION`, a wrong customer id, an invalid request). The conversions wait in the ledger with their try count unchanged and the message names the HTTP status and Google's error code.
- `ORDER_ID_ALREADY_IN_USE` or `CLICK_CONVERSION_ALREADY_EXISTS` counts as sent. This is also why a run whose message failed is safe to repeat: state is saved only after the message, and a resend is deduplicated by Google.
- Ledger entries older than the 30-day read window are dropped to keep state small.

## Privacy

- What leaves your systems, per conversion: the click id (gclid, gbraid or wbraid), the conversion action, time, value and currency, the `order_id` (a hash), the consent signal and, only with `SEND_HASHED_EMAIL = true`, the SHA-256 of the normalised email (trimmed, lower case, dots removed before `@gmail.com` and `@googlemail.com`). Google takes user identifiers with gclid conversions only, so none are sent with gbraid or wbraid.
- Consent is chosen at setup: `CONSENT_PROPERTY` is the person property that is true (`true`, `1`, `yes` or `granted`) when the person agreed to ad tracking. People without a true value are skipped and counted; the rest are sent with `ad_user_data` consent `GRANTED`. `''` is an explicit opt-out of the check (no consent signal is sent), only for teams whose privacy policy and users' law allow it. The template ships with a placeholder so the choice is made on purpose.
- Turn on hashed emails only after the account accepted Google's customer data terms, the action has enhanced conversions for leads on, and your privacy policy allows it.
- Raw emails and click ids are never logged or posted. The log shows counts, order id prefixes and hash prefixes; error reports carry Google's error codes, not its messages, which can quote the click id.

## The message

Nothing is posted on a normal day. One short message when something failed, for example:

> Google Ads offline conversions, 2026-12-01: something needs a look.
> \- 1 conversion failed for good: Purchase EXPIRED_EVENT x1. Failed conversions are not resent automatically.
> Today: 2 uploaded (Signup 2), 40 already sent, 1 to retry next run; skipped: older than the click window 1.

Run-level problems (PostHog could not be read, Google sign-in failed, an upload stopped or failed) are named the same way, with whether it counted as a try. Set `DAILY_COUNT = true` for a one-line count every day.

## Configuration

| Setting | What to put |
| --- | --- |
| `POSTHOG_HOST`, `POSTHOG_PROJECT_ID` | PostHog API host and numeric project id |
| `POSTHOG_KEY_ENV` | Name of the env var with a read-only personal API key |
| `GOOGLE_ADS_CUSTOMER_ID` | The ad account that owns the conversion actions |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | The manager account you sign in through, or `''` |
| `GOOGLE_ADS_ENV` | Names of the env vars for OAuth client id, secret, refresh token and developer token |
| `CONVERSIONS` | PostHog event to conversion action resource name, a label, optional value property, `valueDivisor` (100 for cents), default value, currency and `repeatable` |
| `SEND_HASHED_EMAIL`, `EMAIL_PROPERTY` | Enhanced conversions on or off, and the person property with the email |
| `CONSENT_PROPERTY` | Required choice: the person property that is true when the person agreed to ad tracking, or `''` as an explicit opt-out |
| `TEAM_EMAIL_DOMAINS` | Your own and test domains to leave out |
| `DAILY_COUNT`, `LOOKBACK_DAYS`, `CLICK_WINDOW_DAYS`, `MAX_ATTEMPTS` | Defaults: false, 30, 80, 3 |

The conversion actions must be of type Import from clicks. Credentials stay in Connections; the code holds only their env var names.

## Cost per run

One PostHog query, one OAuth token exchange and one upload request per 200 conversions (none when nothing is new). No data catalog or model calls.

## Dry run

Ships with `DRY_RUN = true`: it reads PostHog for real, prints counts and up to five masked samples of what would be uploaded, and the message it would post. It signs in to nothing at Google, uploads nothing and saves no state.

## What it does not do

- It changes no campaign, keyword, bid, budget or ad setting, and does not read Google Ads reports.
- It does not send email-only conversions without a click id, phone numbers or store sales.
- It does not resend failed conversions; a person clears their ledger entries to retry.
- It does not check afterwards that the conversions show up in Google Ads reports.
