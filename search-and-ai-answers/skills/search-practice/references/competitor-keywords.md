# Competitor keywords

Automation template: `code/automations/competitor-keywords.ts`. Run it every few days (every 3 days works well). Each run
posts one plan for a person to approve: the few competitor keyword groups worth a new page or an update to an existing one.

## What it watches

- **Launches in your category.** Recent news (`CATEGORY_QUERIES`), Show HN posts for the same queries, and today's
  Product Hunt launches. One tool-free model call decides which items announce a new product, a relaunch or a funding
  round in your category (`CATEGORY`). A product it accepts is tracked for 30 days, because search demand for a new
  brand often appears a few weeks after launch. At most 2 new products are added per run; further ones it finds are
  left for the next run instead of being marked as seen.
- **News about your competitors.** One news search per competitor. A headline from the last 72 hours that names the
  competitor and mentions a launch, announcement, release or funding round becomes a "why now" reason.
- **Search demand per brand.** For every tracked brand: `<brand>`, `<brand> alternatives`, `<brand> alternative`,
  `<brand> pricing`, `<brand> vs`, `<brand> vs <your brand>`, `how to use <brand>` and `<brand> tutorial`. Monthly volume,
  difficulty and the monthly history come from the data catalog's keyword volume endpoint. At most 12 brands are
  researched per run: configured competitors always first, then this run's new products, then the most recently
  discovered ones in the slots left. A brand is announced as tracked only when it was researched.
- **Your site.** One site map read lists your pages. A Google SERP check (top 20) shows where you rank for each top
  group's biggest query.
- **Tutorials.** For how-to groups, a YouTube search finds the most-viewed tutorial.

## How it decides what is worth proposing

Keywords form three groups per brand, one page per intent:

| Group | Target keywords | Page type | Target URL |
|---|---|---|---|
| alternatives | `<brand> alternatives`, `<brand> alternative` | alternatives page | `URL_PATTERN.alternatives` |
| comparison | `<brand> vs`, `<brand> vs <you>` | comparison page | `URL_PATTERN.comparison` |
| how-to | `how to use <brand>`, `<brand> tutorial` | how-to page | `URL_PATTERN.howto` |

`<brand>` and `<brand> pricing` volumes are shown as context, not as targets. A group is dropped when it has under 50
searches a month, when you already rank in the top 3, when it is a how-to with no tutorial of at least 10,000 views to
learn from, or when it was proposed before and its volume has moved less than 50% since. The rest are scored by
volume x gap (no page and not ranking is the biggest gap) x ease (lower difficulty is better), with a boost for a brand
with launch news. The top 5 are posted. If your site already has a matching page, the plan says "update" and links it.
If two of your pages match the same group, the plan flags that they compete. Paths under the locale prefixes in
`LOCALE_PREFIXES` (translated copies such as `/ja/...`) are ignored.

A keyword the data provider gives no answer for is unavailable, never zero: a group under 50 searches with a keyword
missing is listed as "keyword data unavailable" and checked again next run, not dropped as low demand, and a proposed
group with a keyword missing says its volume is a floor. "Searches up over three months" compares the latest month in
the keyword history with the month three before it.

## What the message looks like

A title with the date, then one line naming new products in the category (with source links) and one line on what the
launch scan rejected and why. Then the numbered plan: brand and page type, new or update with the target URL, target
keywords with volume and difficulty, why now (launch news, demand change, no page, current rank), the tutorial to learn
from for how-to pages, and the competitor's site for comparison and alternatives pages. It ends with what was not proposed, which
sources failed, and a request to reply with the numbers to approve. When no group qualifies it still posts the short
launch line and "no keyword group is worth a page this round", so the team knows it ran.

## Comparison and alternatives page rules (for whoever writes the page)

- Research the competitor's current site first and check every fact about them on their own first-party pages, with
  the date you checked.
- State only what your own product does. Never say what the competitor lacks.
- No price, plan or credit comparisons, and no claim you cannot source (including compliance or certifications).
- One page per intent. Do not let a new page compete with an existing one for the same query.
- How-to pages: cite the tutorial you learned from, write your own steps.

## Configuration

`OUR_SITE`, `OUR_BRAND`, `CATEGORY`, `COMPETITORS` (name, optional domain and slug), `CATEGORY_QUERIES`,
`LOCALE_PREFIXES` (path prefixes of translated copies, for example `['ja', 'de']`; `[]` for a one-language site),
`URL_PATTERN`, `MODEL`. Tuning constants sit right below them: market (`COUNTRY`), look-back window, minimum volume, demand change
threshold, tutorial views and per-run caps. `DRY_RUN` ships as `true`: the first run prints the plan and the state it would
save. Switch it to `false` after reviewing that log.

## State

What was proposed (group, date, volume), the last volume per group, launch URLs already triaged, and newly launched
brands under watch. Proposals and volumes of brands no longer tracked (removed from `COMPETITORS`, or discovered more
than 30 days ago) are dropped, so the state does not grow. State is saved only after the post succeeds, so a failed
post is retried next run.

## Cost per run

Data calls grow with the number of tracked brands. With N brands researched (configured plus newly launched, at most
12): about 3 to 7 launch reads (news and Show HN per category query, up to 3 queries, plus one Product Hunt read), one
news search per configured competitor (at most 8), 1 keyword volume call per 50 keywords (8 keywords per brand, so one
more call for about every 6 brands), 1 site map read, up to 8 SERP checks and up to 4 YouTube searches, plus one model
call. A run with 2 competitors and 2 category queries is about 15 data calls; 12 brands with 8 configured can reach about 30.

## What it does not do

It never creates, edits or publishes a page, never changes ads or bids, and never writes page copy. It does not read
your Search Console or analytics (public data only), so "rank" means the public SERP position in the chosen market.
Approval and publishing happen in a person's turn after the plan is posted.
