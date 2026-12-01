# Model release radar

Template: `code/automations/model-release-radar.ts`. Schedule: every 30 minutes.

## What it watches

- **Watched labs (`__LABS__`)**, each with its own official sources: blog or changelog feeds, news pages without a feed (article links matched by a path pattern), API model lists or docs pages (a model id seen for the first time is evidence), official Hugging Face orgs (new model repos; quantised, converted and adapter repos are skipped), official GitHub orgs (new repos), and official X accounts (the account's own posts, no replies or reposts).
- **Supporting sources**: release notes of inference frameworks (`__FRAMEWORK_REPOS__`), one third-party API catalog (a JSON model list), and recent arXiv technical reports, model cards and system cards.
- **Live heat** for each event: top recent X posts that name the model, Hacker News stories since the event was first seen, and Hugging Face likes and downloads when weights are open.

## How it decides

1. Every source is read; items already seen are dropped. Items dated more than 7 days ago are recorded, never posted. The first run only records a baseline. Every item still listed is marked seen again on each run, so an item is forgotten only 45 days after its source stopped listing it. An undated item (a news page link, a model id in a list) can count as new only if its source was also read successfully in the last 45 days; a source added later, or one unreadable for longer, first records its undated items as a baseline. If the saved state cannot be read, the run fails instead of starting over.
2. A model judges the new items in batches: is this a released new version, new family or new architecture from a watched lab? Teasers, rumours, leaks, "reportedly", showcase or demo posts, fine-tunes, quantised copies, checkpoint refreshes, product features and price changes are not releases.
3. **One release is one event.** The judge gives every item an event key such as `northwind/atlas-3.5`; all sizes, variants and sources of one release share it, and known keys are reused. State keeps one entry per event.
4. **First-party only opens an event**: the lab's own source about the lab's own model. Framework support, third-party API listings, papers and another lab's blog only add availability to an event that is already confirmed. A supporting-only event waits 72 hours for first-party evidence, then is dropped.
5. Each piece of evidence moves the event's status: announced, paper out, weights open, API available, inference framework support.

## What it posts

- **New event**: one message per event (at most 8 per run, the rest next run).

```
**New model: Northwind Atlas 3.5** (new version)
Status: announced, weights open
One factual sentence about the model.

**Live heat: Medium** (as of 12-01 08:30 UTC)
- X, top posts of the last 24 hours (20 sampled): 41.2k views, 612 likes; top [@someone](link) 240 likes
- Hacker News: 2 stories, top [title](link) 88 points, 31 comments

**Original sources**
- Official announcement: [title](link) (12-01 08:00 UTC)
- Open weights: [northwind-ai/atlas-3.5-70b](link)

Event `northwind/atlas-3.5` | first seen 12-01 08:30 UTC
```

- **Updates**: the helper posts new messages and cannot edit old ones, so updates arrive as one "Model release updates" message per run with one short line per event, naming the event and its key: a new status with its source, or the first time heat reaches High with the top post. Each event gets one opening message only.
- Heat is refreshed hourly for the first 24 hours after opening, every 6 hours until day 7, then stops (at most 10 refreshes per run). Heat changes stay in state; only the first jump to High is posted.
- Sources that failed are named in a footer line of any message posted that run, and always in the run log. Nothing new means no message.
- Links come only from the code: the judge's event name, key and summary and the titles of posts, articles and HN stories pass `cleanModelText`, which removes URLs, bare domains and markdown links (keeping the text) and drops the @ from mentions.

## Configuration

| Setting | Meaning |
|---|---|
| `__MODEL__` | Claude model for the judge |
| `__LABS__` | watched labs and their official sources (see the type `Lab` in the template) |
| `__FRAMEWORK_REPOS__` | `owner/repo` of inference frameworks to watch |
| `__THIRD_PARTY_MODEL_CATALOG_URL__`, `__THIRD_PARTY_MODEL_PAGE_URL__` | optional third-party API catalog and its per-model page (`{id}`); `''` skips it |
| `WATCH_ARXIV` | include arXiv reports |
| `FIRST_RUN_LOOKBACK_HOURS` | 0 records a baseline on the first run; a rehearsal can set 72 |
| `HIGH`, `MEDIUM` | heat thresholds (High: an X post over 1,000 likes or HN over 300 points; Medium: X sample over 300 likes or HN over 50) |
| `DRY_RUN` | ships `true` (reads everything, posts and saves nothing); set `false` after the first reviewed run |

## Cost per run

- Plain public fetches: one per feed, page, model list, Hugging Face org, GitHub org, framework, plus arXiv and the catalog. A page that blocks plain fetch falls back to the data catalog page extractor (`treg.web.extract`, a fraction of a cent).
- Data catalog X search (`treg.x.search.posts`, under 2 cents each): one per 8 official handles every run, plus one per heat refresh.
- Model calls: one per 60 new items, at most 3 per run; a quiet run with nothing new makes none.
- GitHub's unauthenticated API allows 60 requests an hour; keep official GitHub orgs to a handful.

## What it does not do

- It never counts rumours, leaks or third-party X posts as evidence, and X heat is a sample of top posts, not a total.
- It does not edit earlier messages, track prices, benchmark models, or post product feature news.
- An event quiet for 30 days is forgotten; a later release with the same key would open a new message.
