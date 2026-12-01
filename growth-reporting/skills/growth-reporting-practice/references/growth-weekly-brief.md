# Growth weekly brief

Template: `code/automations/growth-weekly-brief.ts`. Run it every Monday morning in `TIME_ZONE` as an Automation in the Room where the growth team plans the week.

## What it watches

Last week (Monday to Sunday in `TIME_ZONE`) against the week before and against the average of the 4 weeks before last week, read from product analytics (PostHog HogQL):
- **Visitors**: people with at least one `VISITOR_EVENT` (`$pageview`) in the week.
- **Signups**: people whose first `SIGNUP_EVENT` in the last 90 days fell in the week.
- **Activated**: people who finished every event in `ACTIVATION_EVENTS` for the first time in the week.
- **Paid** (optional): people with a `CONVERSION_EVENT` in the week; **Revenue** (optional): the sum of `REVENUE_PROPERTY` on `REVENUE_EVENT`.

People with an email at one of `TEAM_EMAIL_DOMAINS` are left out. Each number is split by channel, by landing page and by campaign.

## Channels, landing pages, campaigns

Signups, activations and paid use the first-touch properties PostHog keeps on the person (initial UTM source, medium, campaign, referring domain, landing path, click ids). Visitors use their first page view of the week instead: anonymous visitors often have no person properties at all. Channel rules (first match wins): click id or paid medium **Paid**; tagged social **Social**; organic or search engine source **Organic search**; referral, affiliate or partner medium **Referral**; other tagged links **Other**; then by referrer: search engine, social site or any other site (**Referral**); otherwise **Direct**. Landing paths have ids and long numbers masked; campaign names keep only letters, digits, spaces, `_` and `-`, since anyone can put text in a link.

## How it decides what to say

All numbers are computed in code:
- **Funnel**: each step for last week, the week before and the 4-week average, with the visitor to signup rate.
- **Three biggest movers**: channel, landing page or campaign slices of any count step, ranked by the change against the 4-week average squared over that average (a big change on a big base beats a big percentage on a tiny one), at least 5 people (50 for visitors), at most two per step. Each comes with evidence: the neighbouring funnel step in the same slice, which tells a traffic change from a conversion change.
- **Unknown**: sources that failed or were truncated, metrics not configured, and how many signups have no known source (no referrer, source lost on your own site or a sign-in page, no web visit recorded).

One tool-free model call then writes a two or three sentence summary, one sentence per mover on the most likely reason, and three next steps for a person to decide. It sees only the computed facts. Every string goes through `cleanModelText`, and any sentence holding a number that is not in the facts is dropped. If the model fails, the brief still goes out with the numbers and code-written steps.

## What the message looks like

```
**Growth weekly brief, Mar 2 to Mar 8, 2026** (America/New_York)
Visitors held near 7,210 while signups rose to 264 ... (model summary)

**Funnel** (last week; week before / 4-week avg)
- Visitors: **7,210** (7,480 -4% / 8,050 -10%)
- Signups: **264** (251 +5% / 240.5 +10%)
**By channel**, **Top landing pages**, **Top campaigns** (counts with visitors alongside)
**Biggest movers**
1. Visitors landing on /de: 610 (140 / 132.5, +360%). Same slice, signups: 9 (6 / 5.8). (model reason)
**Unknown**
- 61 of 264 signups last week (23%) have no known source: 44 no referrer, 15 source lost on your own site or a sign-in page, 2 no web visit recorded.
**Next steps, for you to decide**
1. Check whether ... 2. Fix ... 3. Test ...
```

## Configuration

Same placeholders as the daily card: `MODEL`, `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_KEY_ENV` (the variable name a Connection injects), `TIME_ZONE`, `SIGNUP_EVENT`, `ACTIVATION_EVENTS`, `CONVERSION_EVENT`, `REVENUE_EVENT`, `REVENUE_PROPERTY`, `CURRENCY` (plus `REVENUE_DIVISOR = 100` for cents), `OUR_HOSTS`, `TEAM_EMAIL_DOMAINS`. `VISITOR_EVENT`, `TOP_PAGES`, `MIN_MOVE`, `MIN_BASE` and the channel lists are constants near the top. `DRY_RUN` ships on.

## Cost

Up to five HogQL queries a week (one per metric, two at a time) over 5 weeks of events plus a 90-day lookback for "first time", and one model call. On a product with a few thousand weekly visitors a run takes about a minute. State holds the week already reported and its funnel totals, saved after the post, so a re-run posts nothing and a failed post is retried.

## What it does not do

- It never reads or posts emails, names or other personal data; only counts by slice leave the analytics project.
- It does not act on its next steps: they are proposals for a person to decide.
- It does not credit multi-touch journeys or reconcile with ad platforms or billing; activation is "did all the events", not "within N days of signup".
- A failed read is named under Unknown with no numbers; nothing is estimated or carried over from last week.
