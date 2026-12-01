# Growth daily card

Template: `code/automations/growth-daily-card.ts`. Run it once a day (for example 09:10 in `TIME_ZONE`) as an Automation in the Room where the growth team reads the numbers.

## What it watches

Yesterday, as a calendar day in `TIME_ZONE`, read from product analytics (PostHog HogQL):
- **Signups**: people whose first `SIGNUP_EVENT` in the last 90 days fell on that day.
- **Activations**: people who, on that day, had done every event in `ACTIVATION_EVENTS` for the first time (the day the last one happened counts).
- **Paid conversions** (optional): people with a `CONVERSION_EVENT` that day.
- **Revenue** (optional): the sum of `REVENUE_PROPERTY` on `REVENUE_EVENT` that day, divided by `REVENUE_DIVISOR`.

People with an email at one of `TEAM_EMAIL_DOMAINS` are left out. Each number is compared with the same weekday last week and with the trailing 7-day average (the 7 days before yesterday).

## Channels

Each person gets one first-touch channel from the initial properties PostHog keeps on the person (`$initial_utm_source`, `$initial_utm_medium`, `$initial_referring_domain`, initial click ids). First match wins:
1. **Paid**: a click id (gclid, gbraid, wbraid, fbclid, msclkid, ttclid, li_fat_id, twclid, dclid) or a paid `utm_medium` (cpc, ppc, paid_social and so on).
2. Tagged links: social medium or source **Social**, `organic` medium or a search engine source **Organic search**, referral, affiliate or partner medium **Referral**, anything else (email, newsletters, creators) **Other**.
3. Referrer: search engine **Organic search**, social site **Social**, any other outside site **Referral**.
4. **Direct**: no referrer, a referrer on your own hosts (`OUR_HOSTS`) or a sign-in page (the real source was lost), or no web visit recorded.

Facebook adds `fbclid` to unpaid links too; drop it from `CLICK_IDS` if that matters for you.

## How it decides what moved

A number moved when it is at least 3 off its 7-day average and at least 25% off (revenue uses the share alone). For each total that moved, code finds the channel that carried most of the change and whether signups moved the same way. When the signup total is steady, single channels that moved are checked too (one up, another down). Up to three moves, largest first, go to one tool-free model call that writes one or two plain sentences. The model sees only these computed numbers. Its text goes through `cleanModelText`, and any sentence holding a number that is not in the computed facts is dropped. If the model fails, code writes the line itself. When nothing moved, the card says so and no model call is made.

## What the message looks like

```
**Growth, Tue, Mar 10, 2026** (America/New_York)
Signups: **58** (last Tue 44 +32%, 7-day avg 45.3 +28%)
Activations: **19** (last Tue 17 +12%, 7-day avg 18.1 +5%)
Paid conversions: **3** (last Tue 2 +50%, 7-day avg 2.4 +25%)
Revenue: **USD 870** (last Tue USD 640 +36%, 7-day avg USD 702 +24%)

**By channel** (signups vs last Tue / 7-day avg, then activated, paid, revenue yesterday)
- Paid: 21 (9 / 10.4), 5 activated, 1 paid, USD 290
- Organic search: 14 (13 / 13.9), 6 activated
- Direct: 15 (16 / 14.6), 6 activated, 2 paid, USD 580

**What moved**: Signups rose to 58 yesterday, up 12.7 on the 7-day average of 45.3. Paid looks like the main driver, with 21 signups against an average of 10.4.
```

## Configuration

| Placeholder | Example |
| --- | --- |
| `MODEL` | a current Sonnet |
| `POSTHOG_HOST`, `POSTHOG_PROJECT_ID` | `https://us.posthog.com`, `12345` |
| `POSTHOG_KEY_ENV` | `POSTHOG_PERSONAL_API_KEY` (name of the variable a Connection injects; personal API key with query read access) |
| `TIME_ZONE` | `America/New_York` |
| `SIGNUP_EVENT` | `user_signed_up` |
| `ACTIVATION_EVENTS` | `['onboarding_completed']` or `['project_created', 'invite_sent']` |
| `CONVERSION_EVENT` | `subscription_started` (`''` leaves it out) |
| `REVENUE_EVENT`, `REVENUE_PROPERTY`, `CURRENCY` | `payment_succeeded`, `amount`, `USD` (`''` event leaves revenue out); set `REVENUE_DIVISOR = 100` for cents |
| `OUR_HOSTS`, `TEAM_EMAIL_DOMAINS` | `['northwind.example', 'app.northwind.example']`, `['northwind.example']` |

Thresholds (`MIN_MOVE`, `MIN_MOVE_SHARE`) and the paid, search, social and sign-in lists are constants near the top. `DRY_RUN` ships on: the first runs print the card instead of posting it.

## Cost

Up to four HogQL queries a day (one per metric, two at a time) over 8 days of events plus a 90-day lookback for "first time", and at most one model call. State holds only the last day posted, saved after the post, so a re-run on the same day posts nothing and a failed post is retried.

## What it does not do

- It never reads or posts emails, names or other personal data; only counts by channel leave the analytics project.
- It does not attribute multi-touch journeys or check ad platform numbers; channels are first touch from analytics.
- Activation here is "did all the events", not "within N days of signup"; revenue in several currencies is summed as is.
- A metric that fails to load is named in the card with no number; nothing is estimated or carried over. If signups fail, no state is saved so the day can be reported on a re-run.
