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
1. **Paid**: a click id (gclid, gbraid, wbraid, gad_source, fbclid, msclkid, ttclid, li_fat_id, twclid, dclid, rdt_cid, sccid / ScCid, epik) or a paid `utm_medium` (cpc, ppc, paid_social and so on).
2. Tagged links: social medium or source **Social**, `organic` medium or a search engine source **Organic search**, referral, affiliate or partner medium **Referral**, anything else (email, newsletters, creators) **Other**.
3. **Direct**: no referrer, a referrer on your own hosts or a sign-in page (the real source was lost), or no web visit recorded. Your own hosts match by suffix: `OUR_HOSTS = ['northwind.example']` also covers `app.northwind.example` and `docs.northwind.example`. GitHub is not a sign-in page here: a link from GitHub is a referral.
4. Referrer: webmail or a mail app (`mail.google.com`, the Gmail app `com.google.android.gm`, Outlook) **Other**, like tagged email links; a search engine's own host (`google.com`, `www.google.co.uk`, `bing.com`, the Google app) **Organic search**, so `mail.google.com` and `docs.google.com` never count as search; social site **Social**; any other outside site **Referral** (including `docs.google.com` and `github.com`).

Facebook adds `fbclid` to unpaid links too; drop it from `CLICK_IDS` if that matters for you.

The weekly brief classifies differently: by each person's first page view of the week, not first touch. A person who first came from an ad and returns directly is Paid here and Direct in the brief, so channel numbers (Paid and Direct especially) will not reconcile between the two.

## How it decides what moved

A number moved when it is at least 3 off its 7-day average and at least 25% off (revenue uses the share alone). For each total that moved, code finds the channel that carried most of the change, its share of the net change, and whether signups moved the same way, the other way, or stayed within the same thresholds (steady). The share is capped at 100%: when other channels moved the other way, the top channel alone can move more than the total, and the card says so instead of showing a share above 100%. When the signup total is steady, single channels that moved are checked too (one up, another down).

Up to three moves, largest first, go to one tool-free model call that writes one or two plain sentences. The model never writes a number. It gets named facts (slots such as `{m1.now}`, `{m1.avg7}`, `{m1.pct_vs_avg7}`, `{m1.driver.share}`, each a value computed and formatted in code, percentages included) plus words-only context (metric, channel, up or down), and writes sentences that use slot tokens; code fills them in. A sentence is dropped when it holds a digit, a `%` sign or a number word (one, twice, double, half, three times, percent and so on) outside its slots, names a slot that does not exist, or is cut off. What is left goes through `cleanModelText` before the slots are filled. So every number in the posted text is a value code computed; the filter does not check that the model picked the right slot for its words, which is why the numbers lines above it stay the record. If nothing survives or the model fails, code writes the line itself. When nothing moved, the card says so and no model call is made.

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
| `OUR_HOSTS`, `TEAM_EMAIL_DOMAINS` | `['northwind.example']` (subdomains included), `['northwind.example']` |

Thresholds (`MIN_MOVE`, `MIN_MOVE_SHARE`) and the click id, paid, search, mail, social and sign-in lists are constants near the top. Event and property names are passed to HogQL as quoted string literals (backslash and quote escaped), so names with spaces work as they are. `DRY_RUN` ships on: the first runs print the card instead of posting it.

## Cost

Up to five HogQL queries a day: one check that each configured event has data in the last 90 days, then one per metric (two at a time) over 8 days of events plus a 90-day lookback for "first time". At most one model call. State holds only the last day posted, saved after the post, so a re-run on the same day posts nothing. A failed post fails the run (it shows in run history) and saves no state, so a re-run the same day posts the card; the next scheduled run reports its own day, not the missed one.

## What it does not do

- It never reads or posts emails, names or other personal data; only counts by channel leave the analytics project.
- It does not attribute multi-touch journeys or check ad platform numbers; channels are first touch from analytics.
- Activation here is "did all the events", not "within N days of signup"; revenue in several currencies is summed as is.
- A metric that fails to load is named in the card with no number; nothing is estimated or carried over. A configured event with no rows at all in the last 90 days is shown as `no data for event <name>` (usually a misnamed event), never as 0. If signups fail or have no data, no state is saved so the day can be reported on a re-run.
- Paid conversions and revenue count each person once a day, in one channel (their first event that day).
