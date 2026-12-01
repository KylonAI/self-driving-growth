# Growth weekly brief

Template: `code/automations/growth-weekly-brief.ts`. Run it every Monday morning in `TIME_ZONE` as an Automation in the Room where the growth team plans the week.

## What it watches

Last week (Monday to Sunday in `TIME_ZONE`) against the week before and against the average of the 4 weeks before last week, read from product analytics (PostHog HogQL):
- **Visitors**: people with at least one `VISITOR_EVENT` (`$pageview`) in the week.
- **Signups**: people whose first `SIGNUP_EVENT` in the last 90 days fell in the week.
- **Activated**: people who finished every event in `ACTIVATION_EVENTS` for the first time in the week.
- **Paid** (optional): people with a `CONVERSION_EVENT` in the week; **Revenue** (optional): the sum of `REVENUE_PROPERTY` on `REVENUE_EVENT`.

People with an email at one of `TEAM_EMAIL_DOMAINS` are left out. Each number is split by channel, by landing page and by campaign. A configured event with no rows at all in the last 90 days is shown as `no data for event <name>` (usually a misnamed event), never as 0.

## Channels, landing pages, campaigns

Every metric is classified by the same rule: the person's first page view (`VISITOR_EVENT`) in the week they are counted in, with its UTM source, medium and campaign, referring domain, landing path and click ids. Visitors, signups, activated and paid are therefore compared like for like in each slice; a person with no page view that week has no known source. (Anonymous visitors often have no person properties at all, which is why the page view is used and not PostHog's first-touch person properties.) Each person counts once per week and metric, in one slice.

This is not the daily card's rule: the daily card uses first touch (the person's initial properties). A person who first came from an ad and returns directly this week is Paid on the daily card and Direct in the brief, so Paid, Direct and the other channels will not reconcile between the two. The brief's By channel header says so.

Channel rules (first match wins): a click id (gclid, gbraid, wbraid, gad_source, fbclid, msclkid, ttclid, li_fat_id, twclid, dclid, rdt_cid, sccid / ScCid, epik) or paid medium **Paid**; tagged social **Social**; organic or search engine source **Organic search**; referral, affiliate or partner medium **Referral**; other tagged links **Other**; then by referrer: your own hosts (matched by suffix, so subdomains count) or a sign-in page **Direct** (source lost); webmail or a mail app (`mail.google.com`, the Gmail app `com.google.android.gm`, Outlook) **Other**; a search engine's own host **Organic search** (so `mail.google.com` and `docs.google.com` never count as search); social site **Social**; any other site **Referral** (GitHub included); no referrer **Direct**.

Landing paths and campaign names come from links anyone can craft, and they are posted. Paths have ids, emails and long numbers masked and keep only `a-z`, `0-9`, `/`, `_`, `-` and `:` (a dot only before a known file ending such as `.html`), so no domain such as `/www.evil.example` survives; campaign names keep only letters, digits, spaces, `_` and `-`. Both are shown in backticks, so they never form a link, a mention or formatting.

## How it decides what to say

All numbers are computed in code:
- **Funnel**: each step for last week, the week before and the 4-week average, with the visitor to signup rate.
- **Three biggest movers**: channel, landing page or campaign slices of any count step, ranked by the change against the 4-week average squared over that average (a big change on a big base beats a big percentage on a tiny one), at least 5 people (50 for visitors), at most two per step. Each comes with evidence: the neighbouring funnel step in the same slice, which tells a traffic change from a conversion change.
- **Unknown**: sources that failed or were truncated, events with no data, metrics not configured, and how many signups have no known source (no referrer, source lost on your own site or a sign-in page, no page view that week).

One tool-free model call then writes a two or three sentence summary, one sentence per mover on the most likely reason, and three next steps for a person to decide. The model never writes a number. It gets named facts (slots such as `{signups.last}`, `{signups.pct_vs_avg4}`, `{m1.what}`, `{m1.same.last}`, `{unknown.count}`, each a value computed and formatted in code, percentages and slice names included) plus words-only context, and writes sentences that use slot tokens; code fills them in. A sentence is dropped when it holds a digit, a `%` sign or a number word (one, twice, double, half, three times, percent and so on) outside its slots, names a slot that does not exist, or is cut off. What is left goes through `cleanModelText` before the slots are filled. So every number in the posted prose is a value code computed; the filter does not check that the model picked the right slot for its words, which is why the funnel, channel and mover lines stay the record. If the model fails, the brief still goes out with the numbers and code-written steps.

## What the message looks like

```
**Growth weekly brief, Mar 2 to Mar 8, 2026** (America/New_York)
Visitors held near 7,210 while signups rose to 264 ... (model summary)

**Funnel** (last week; week before / 4-week avg)
- Visitors: **7,210** (7,480 -4% / 8,050 -10%)
- Signups: **264** (251 +5% / 240.5 +10%)
**By channel**, **Top landing pages**, **Top campaigns** (counts with visitors alongside)
**Biggest movers**
1. Visitors landing on `/de`: 610 (140 / 132.5, +360%). Same slice, signups: 9 (6 / 5.8). (model reason)
**Unknown**
- 61 of 264 signups last week (23%) have no known source: 44 no referrer, 15 source lost on your own site or a sign-in page, 2 no page view that week.
**Next steps, for you to decide**
1. Check whether ... 2. Fix ... 3. Test ...
```

## Configuration

Same placeholders as the daily card: `MODEL`, `POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_KEY_ENV` (the variable name a Connection injects), `TIME_ZONE`, `SIGNUP_EVENT`, `ACTIVATION_EVENTS`, `CONVERSION_EVENT`, `REVENUE_EVENT`, `REVENUE_PROPERTY`, `CURRENCY` (plus `REVENUE_DIVISOR = 100` for cents), `OUR_HOSTS`, `TEAM_EMAIL_DOMAINS`. `VISITOR_EVENT`, `TOP_PAGES`, `MIN_MOVE`, `MIN_BASE` and the channel lists are constants near the top. `DRY_RUN` ships on.

## Cost

Up to six HogQL queries a week: one check that each configured event has data in the last 90 days, then one per metric (two at a time) over 5 weeks of events plus a 90-day lookback for "first time", each joined to the week's first page views. One model call. On a product with a few thousand weekly visitors a run takes about a minute. State holds the week already reported and its funnel totals, saved after the post and only when signups were read, so a re-run posts nothing. A failed post fails the run (it shows in run history) and saves no state, so a re-run the same week posts the brief; the next scheduled run reports its own week, not the missed one.

## What it does not do

- It never reads or posts emails, names or other personal data; only counts by slice leave the analytics project.
- It does not act on its next steps: they are proposals for a person to decide.
- It does not credit multi-touch journeys or reconcile with ad platforms or billing; activation is "did all the events", not "within N days of signup".
- A failed read is named under Unknown with no numbers; nothing is estimated or carried over from last week. If signups fail or have no data, no state is saved, so a re-run reports the week again.
