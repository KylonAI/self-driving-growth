# Attribution coverage: weekly report

Template: `code/automations/attribution-coverage.ts`. Run it once a week (for example Monday morning) as an Automation in the Room that owns paid ads and growth.

## What it watches

Last week's signups (`SIGNUP_EVENT`) and paid conversions (`CONVERSION_EVENT`, optional), read from product analytics (PostHog HogQL). "Last week" is the 7 days before today, midnight UTC. A person counts when their first event of that name in the last 90 days falls in the week. The team's own email domains (`TEAM_EMAIL_DOMAINS`) are left out.

For each person it looks at what can explain where they came from:
- the first page view in the 30 days before the event (its URL parameters and its referrer),
- first-touch properties your site writes onto events (`FIRST_TOUCH_PREFIX`, for example `ft_utm_source`, `ft_gclid`, `ft_referrer`), if you have them,
- the person's initial properties that PostHog keeps (`$initial_current_url`, `$initial_referring_domain`, `$initial_utm_source`, `$initial_utm_medium`).

## How a person is classified

In this order, the first match wins:
1. **Paid ads**: a click id (gclid, gbraid, wbraid, fbclid, msclkid, ttclid, li_fat_id, twclid, dclid) or a paid `utm_medium` (cpc, ppc, paid_social and so on). Facebook adds `fbclid` to organic (unpaid) links too, so some unpaid Facebook visits land here; remove it from `CLICK_IDS` if that matters for you.
2. **Tagged links**: a `utm_source`, split by medium into email, social, partners and creators, and other tagged links.
3. **Referrer** outside your own hosts (`OUR_HOSTS`) and sign-in providers: AI answers, organic search, untagged social, or referral.
4. Otherwise **unknown**, with the reason: from your own site but parameters lost; first page recorded after a sign-in redirect; no page view before the event; or direct with no referrer.

Explained share = everyone in steps 1 to 3, over all signups in the week.

## What the message looks like

```
**Attribution coverage, 2026-11-24 to 2026-11-30**
Signups: 180, source explained for 117 (65%), last week 71.4% of 168 (-6.4 pts).
Paid conversions: 12, source explained for 10 (83.3%), last week 80% of 10 (+3.3 pts).

**Signups by channel** (this week, last week)
- Paid ads: 46 (44)
- Organic search: 38 (35)
- Unknown: direct, no referrer: 41 (39)
- Unknown: from your own site, parameters lost: 17 (6)

**Biggest unexplained pockets** (signups this week, last week)
1. 14 (3): landed on app.northwind.example/sign-in from northwind.example, from your own site, parameters lost. Likely fix: check for a redirect on /sign-in that drops the query string ...
2. 9 (8): landed on app.northwind.example/invite/:id, direct, no referrer. Likely fix: links pointing straight at /invite/:id carry no UTM: tag them ...
```

The five largest unknown pockets (landing host and path with the query string removed and ids, email-like and long numeric segments masked as `:id`, plus referrer host) each get a likely fix chosen by rule: a redirect that strips the query string, parameters lost in a sign-in round trip, links shared without UTM, the analytics snippet loading after the signup step. It also counts tagged links that have `utm_source` but no `utm_medium`.

If the explained share falls more than 10 points against last week (with at least 20 signups in both weeks), the message says so, names the unknown reason that grew most, and tags `MENTION`. Under 20 signups it says the shares are a signal, not a trend.

## Configuration

| Placeholder | Example |
| --- | --- |
| `POSTHOG_HOST`, `POSTHOG_PROJECT_ID` | `https://us.posthog.com`, `12345` |
| `POSTHOG_KEY_ENV` | `POSTHOG_PERSONAL_API_KEY` (name of the variable a Connection injects; personal API key with query read access) |
| `SIGNUP_EVENT`, `CONVERSION_EVENT` | `user_signed_up`, `subscription_started` (`''` skips conversions) |
| `OUR_HOSTS` | `['northwind.example', 'www.northwind.example', 'app.northwind.example']` |
| `TEAM_EMAIL_DOMAINS` | `['northwind.example']` |
| `FIRST_TOUCH_PREFIX` | `'ft_'`, or `''` if your site does not store first-touch properties |
| `MENTION` | `'@Dana'` or `''` |

The click id, paid medium, search, AI answer, social and sign-in host lists are constants near the top; extend them for your market.

## Cost

Four HogQL queries a week (signups and conversions, this week and last week), no data catalog calls and no model calls. State holds only the week already reported, so a re-run on the same day posts nothing.

## What it does not do

- It does not change tracking, links or ads; the fixes are suggestions to check.
- It never reads or posts emails, names or full URLs: pockets show host and path only, with query strings removed and segments that look like an email or hold a long number masked.
- It does not credit multi-touch journeys; each person gets one channel from the first explainable signal.
- A query that fails is named in the message and shows no numbers; nothing is estimated or carried over from last week.
