---
name: radars-practice
description: Set up a team's radars on public data, each posting only when something new is worth acting on. A daily competitor feed (LinkedIn, TikTok, YouTube, X and Instagram posts from competitors, their founders and creators who mention them, plus Reddit posts that name them, classified and summarised in one digest), an hourly X signal radar for posts in your category that are starting to spread (with ways to respond), and a model release radar that opens one message per new model with first-party evidence and updates it as it is confirmed. Includes prompts for a teardown of a post that spread fast and a short-video hook radar. Use when a team wants to know what competitors and their category are doing without reading every feed, or asks how a competitor's post spread so fast.
---

# Radars

Each radar reads public data, keeps its own memory of what it already reported, and posts in its Room only when there is something new. None of them posts, replies, likes or quotes on any social platform.

## What to install

The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled. They ship with `DRY_RUN = true` (reads everything, posts and saves nothing); it must be switched to `false` after the first reviewed run, or the Automation never posts:
- `competitor-feed.ts`: daily competitor digest. See `references/competitor-feed.md`.
- `x-viral-signals.ts`: hourly X signals worth reacting to. See `references/x-viral-signals.md`.
- `model-release-radar.ts`: new model releases with first-party evidence, every 30 minutes. See `references/model-release-radar.md`.

Prompts in `prompts/` for work an agent does on request or on a schedule: `viral-teardown.md`, `reels-hook-radar.md`.

Related templates that live in KylonAI/self-driving-business and are not repeated here:
- [competitor-radar](https://github.com/KylonAI/self-driving-business/tree/main/competitor-radar): competitors' active Meta ads and posts, compared week on week, with three test ideas.
- [social-media-intelligence](https://github.com/KylonAI/self-driving-business/tree/main/social-media-intelligence): your own accounts' posts against their own normal.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The Room each radar posts in (one Room for all three is fine).
2. Competitors: name, website, LinkedIn company page, founders' LinkedIn profiles, official X, TikTok, YouTube and Instagram accounts, any subreddits to limit Reddit to, and the product names creators would use.
3. The category in plain words and the search phrases for X signals.
4. The model labs worth watching and their official sources (blog, changelog, docs, official X account).
Then save each Automation as shipped (`DRY_RUN = true`). Before each dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read and what it would have written or posted. Switch `DRY_RUN` to `false` and schedule it only after the team approves.

## Rules the templates keep

- Public data only, through the Kylon data catalog or public feeds, pages and APIs fetched directly. No log-ins, no scraping behind a wall.
- Links in a message come only from the code (source URLs). Every model-written line passes `cleanModelText`, which strips URLs, bare domains, markdown links (keeping the text) and @-mentions other than the post's own author.
- Read only on every platform.
- One message per new thing; repeats are remembered in state, and state is saved only after the message went out. A state read that fails stops the run instead of starting over.
- A source that fails is named in the message (or the run log) instead of failing the whole run.
