# Site health: daily alert and weekly checklist

Template: `code/automations/site-health-daily.ts`. Run it once a day (for example 08:30 local time) as an Automation in the Room that owns the website.

## What the daily check watches

- **Key URLs** (`KEY_URLS`): home page, main locale, pricing, docs, and redirects you rely on (http to https, www to apex). Fails on the wrong status or target, an empty page, error text in the visible page (`ERROR_TEXT`), missing required text (`mustContain`, e.g. `<header` so navigation is in the server HTML), or slower than 8 s. URLs marked `critical` are listed first.
- **Pages paid traffic lands on** (`PAID_LANDINGS`): the exact ad URLs, UTM query included. Each URL is its own check (two campaigns landing on the same page are two checks), labelled with the page and its `utm_campaign`. Redirects are followed. Fails when the final page is not 200, when a redirect drops or changes any `utm_` tag (paid visits lose their campaign), or when the main call to action text is not in the visible page.
- **Redirects and short links** (`REDIRECTS`): must answer 3xx to the exact target (`to`) or a target prefix (`toPrefix`). `fallbackMarker` catches a short link service that still redirects but to its fallback address (its database is not answering, so clicks are not recorded). Probe a short link with a key that does not exist, so no real link's click count moves.
- **sitemap.xml, robots.txt, llms.txt** under `SITE`: must answer 200 with the file itself, not an HTML page. The sitemap needs at least one `<loc>`; robots.txt must not block the whole site (`User-agent: *` with `Disallow: /`).
- **Form and booking endpoints** (`FORM_CHECKS`, optional): GET, HEAD or OPTIONS only, never submitted.
- **Analytics** (`ANALYTICS`, off by default): PostHog HogQL count of each configured event in the last 24 hours against its daily average over the 7 days before, with the project's test-account filter. Alerts when the last day is under `dropRatio` (40%) of the average; events averaging under `minDailyAvg` a day are ignored. The key is read from the environment variable named in `keyEnv`; a missing key or a failed query is reported as "could not run", never as zero.

## How it decides what is worth a message

1. Every check runs once. Each failure is re-checked once 30 seconds later; only what fails twice counts. Each open failure that passed is re-checked the same way; only what passes twice counts as recovered, and one that fails the re-check stays open as still failing.
2. If every HTTP check failed, it asks a control URL. No answer there means the checker has no network: the run fails visibly, nothing is posted and the saved state is kept.
3. Failures are compared with yesterday's saved state: new, still failing (with the first date), or recovered. A recovery counts only when its check ran this time; a check removed from the configuration is dropped quietly.
4. No failures and no recoveries: nothing is posted.

## What the message looks like

```
**Site health check, 2026-12-01: 2 problems**

New (failed twice, 30 s apart):
- **Paid landing page https://acme.example/lp/spring (utm_campaign spring)**: the redirect to https://acme.example/spring drops utm_campaign: paid visits lose their campaign

Still failing:
- **Redirect https://acme.example/demo-video**: answers 404 instead of redirecting (still failing since 2026-11-29)

Recovered: https://acme.example/pricing works again (failing since 2026-11-30).
```

`CRITICAL_MENTION` (optional) is added to the first line only when a critical URL fails.

## Configuration

Fill `SITE`, `KEY_URLS`, `PAID_LANDINGS`, `REDIRECTS`, optionally `FORM_CHECKS`, `ANALYTICS` and `CRITICAL_MENTION`. Get the paid landing list from your ad platforms' final URLs, or from analytics (sessions over the last 3 days whose first pageview carried a click id or a paid `utm_medium`); keep the UTM query exactly as the ads send it. Review the list whenever a campaign starts or stops. When the site changes on purpose (a page moves, a redirect target changes), update the configuration the same day, or the check keeps reporting it. The template ships with `DRY_RUN = true`: read the first run's log, then switch it to false.

## Cost

No data catalog calls and no model calls. One plain HTTP request per check (a few more for redirect hops), plus one re-request per failure; one PostHog query per analytics event when enabled. Capped at 120 checks, 6 at a time; a typical run of 40 checks takes under a minute.

## What it does not do

It runs no JavaScript (so it never pollutes analytics), submits no forms, fixes nothing, and does not crawl every page. Crash and 404 spikes, Search Console and link checks belong to the weekly review below.

## Weekly checklist (for a weekly prompt, not code)

Run once a week (for example Monday morning) by an agent with read access, comparing with last week as new, still open or resolved. Missing data is reported as blocked with its cause, never as zero. Read-only: name an owner instead of fixing.

- **404s and redirects:** every kept redirect and short link; a made-up URL and a made-up `.md` return a real 404; paths real visitors hit as 404 (a path 10+ times, or 2+ from your own pages).
- **Links inside pages:** every internal link on every sitemap page resolves (no 404, 410 or 5xx; list the pages carrying each); links point at final URLs, not through redirects.
- **Tracking:** week-over-week count per site event (an event with 20+ last week at 0 fails; 50+ falling over 70% warns); required event properties present; one pageview per in-site navigation; hourly bot bursts the test filter missed.
- **Errors:** page crashes and first-party exceptions grouped by path, with known browser-extension and translation noise removed.
- **Traffic and conversion:** pageviews, sessions, channels (paid, search, AI assistants, social, referral, direct), top pages, clicks into the product, demo requests and bookings, sign-ups; note launches and swings.
- **UTMs and attribution:** product links on non-campaign pages carry no fixed `utm_*`; landing URLs with unfilled ad macros (`{campaign}`, `%7B`); ad-click sessions with a click id but no UTMs.
- **Navigation:** header and footer links on the main pages and every locale answer 200 directly; sitemap pages nothing links to.
- **SEO basics:** `html lang` matches the locale, one H1, JSON-LD in served HTML, canonical, hreflang, share images, title and description.
- **Search Console:** clicks and impressions vs the week before, sitemaps processed without errors, recently changed pages indexed, private hosts (app, admin) getting impressions.
- **Forms and leads:** every booking link answers; site bookings vs lead notifications sent; failed runs of lead notification Automations.
- **Locales and agent files:** translated pages that are mostly in the source language; `llms.txt`, `llms-full.txt`, `sitemap.md` and per-page `.md` answer 200 anonymously.
- **Monthly (first week):** tag inventory (one id per ad pixel), public email addresses, prices on pages vs the pricing page, secrets in public JS bundles, oversized images; by hand: consent behaviour per region, mobile menu, a browser crash sweep with every collector blocked, page speed.
