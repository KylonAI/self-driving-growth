---
name: search-practice
description: Keep a site visible in search engines and AI answers and catch it when it breaks. Sets up an IndexNow push so Bing and other engines recrawl new, changed and removed pages within a day, a daily site health check that posts only when key pages, landing pages, redirects, sitemap or tracking break, and a competitor keyword plan (brand, alternatives, versus, pricing and how-to searches) for a person to approve. Includes prompts for the weekly Search Console and Bing numbers, a backlink loop and a search opportunity radar. Use when a team wants its site indexed fast, wants to know the moment a page paid traffic lands on breaks, or wants to capture competitor searches.
---

# Search and AI answers

## What to install

The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled. They ship with `DRY_RUN = true`. Before each dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read and what it would have written or posted. Switch `DRY_RUN` off and schedule it only after the team approves.
- `indexnow-push.ts`: daily IndexNow submission of new, changed and removed pages. See `references/indexnow-push.md`.
- `site-health-daily.ts`: daily check that posts only when something is broken. See `references/site-health.md` (it also has the weekly checklist).
- `competitor-keywords.ts`: competitor search demand and a page plan for approval. See `references/competitor-keywords.md`.

Prompts in `prompts/`: `search-console-weekly.md`, `backlink-loop.md`, `search-radar.md`.

The weekly SEO and AI answers check (site plumbing page by page, plus buyer questions asked to ChatGPT and Google's AI) is already open-sourced as [seo-geo-audit](https://github.com/KylonAI/self-driving-business/tree/main/seo-geo-audit) in KylonAI/self-driving-business and is not repeated here.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The site and docs hosts, their sitemaps, and the Room for alerts.
2. The pages that matter most: home, pricing, sign-up, and every page paid traffic lands on.
3. The IndexNow key (hosted as a text file on the site) and where to keep it as an environment variable.
4. Competitors and their brand names; the search markets and languages, and the site's locale path prefixes (for example `ja`, `de`) so translated pages are not mistaken for comparison pages.

## Rules the templates keep

- Search consoles and analytics are read only. The only external write is the IndexNow submission.
- Nothing is published: keyword plans and title changes are proposals a person approves.
- A check that fails is re-checked before it alerts; a source that cannot be read is reported as unavailable, never as zero.
