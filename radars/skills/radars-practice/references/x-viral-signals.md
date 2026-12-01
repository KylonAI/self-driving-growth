# X viral signals

Hourly Automation (`code/automations/x-viral-signals.ts`). It finds posts on X about your product category that are starting to spread among early adopters. It sends the team the ones worth reacting to, each with the numbers behind it and one or two concrete ways to respond.

## What it watches

- **Keyword searches** (`SEARCH_QUERIES`): your own X search queries over the last 12 hours, top results.
- **Watched accounts** (`WATCHED_ACCOUNTS`): people early adopters follow. Their posts from the last 3 hours, packed into a few `from:` searches.
- **Brand accounts** (`BRAND_ACCOUNTS`): official product accounts whose launches you want to catch.
- **Broad sweeps** (`BROAD_TERMS`): category posts over 2,000 likes in 6 hours, plus posts with launch wording ("introducing", "now available", "rolling out") over 500 likes.

By default only English posts are kept. Adult content is dropped by a word filter and again by the model. Posts without a readable date are skipped.

## How it decides

1. **Signals** come from the numbers alone:
   - **Velocity against the author's normal.** For watched and brand accounts it keeps a rolling median of views and likes for each author, built up across runs. A fresh post at 5x the median (and at least 50K views or 500 likes) is a signal. Brand accounts with no history yet use an absolute bar (300K views or 3K likes).
   - **Early quotes.** Three watched accounts quoting the same post within 6 hours.
   - **Small account breaking out.** Under 10K followers, 30K+ views and at least 5x its follower count, within 12 hours.
   - **Saved to use.** 300+ bookmarks, with bookmarks at least 40% of likes.
   - **Plain scale.** 500K views within 6 hours.
2. **Judgement** (one model call per 10 posts) decides whether the post is on topic, whether it is a launch, a play others can copy, or just news, whether early adopters can try it today, a topic key, and whether the method is packaged (prompt, skill file, repo, steps). It rejects hype reposts, roundups, adult, political, crypto, giveaway, paywall bypass and jailbreak posts.
3. **Launch line** (posted): a launch, or anything with a wide signal (plain scale or early quotes) that people can try now. One card per topic per 24 hours, biggest first.
4. **Play line** (shadow by default): a play goes onto a watch list. Every 2 hours the run looks for people remaking it, using quotes plus a keyword search, and the model separates real remakes from comments. The play is ready when it is packaged or has 3 remakers, has a spreading signal, and is under 24 hours old. Authors posting more than 12 times a day are dropped. Unusual engagement is flagged as possible paid reach. The model must say how your product could recreate it; if it cannot, the play is dropped.
5. **Authenticity check** before any card:
   - Every post: is it still up, and what is its like rate.
   - Posts from authors you do not watch also get the account's age, a check of who quoted it (accounts over 5K followers count as real amplification), the author's median views over their last 20 posts (this gives the "Nx usual" number), and a model read of the replies for template text, shill replies and people saying the content is false.
   - A hard sign, or two soft ones, blocks the card. One soft sign is shown on the card as a "Check:" line.
   - When the per-run cap of deep checks (`HEAT_MAX`) or the search budget (`MAX_SEARCHES`) is spent, the card says "Authenticity check skipped this run" instead of passing the post as clean.
   - A blocked post does not put its topic on cooldown: the next post on the same topic is tried, up to 3 per topic per run.
6. **Dedupe and re-alert.** A post is remembered for 5 days once it gets a card, is blocked, or is rejected (or handed to the play line's watch list). A launch candidate held back by the per-run or daily card cap is not marked; its verdict is kept for 24 hours and it is tried again next run while it is still fresh. A topic gets one card per 24 hours. A post that was already sent is sent once more only if its views have grown 5x since then and it is still under 24 hours old (a "Still climbing" card).

## What a message looks like

One message per run with up to `MAX_CARDS_PER_RUN` (4) cards, sent only when there is something new. Each card has:

- **Heading:** "New launch", "Taking off", "Still climbing" or "Play worth copying", then a one-line summary.
- **Post line:** a link to the post, its age, views (with views per hour), likes, quotes, replies and bookmarks.
- **Why it is spreading:** the signals with their numbers, early quotes, how the views compare with the author's usual, and any warnings.
- **Why now:** one sentence.
- **How we could recreate it:** play line only.
- **How the team could respond:** one or two moves (quote, reply, or a post in the same format), each with a short draft.

Everything the model writes (summary, why now, how, ideas, drafts, the disputed claim) passes `cleanModelText` before it is posted: URLs, bare domains and markdown links are removed (link text kept) and mentions lose their @, except the post author's own handle and, in drafts, your `OUR_URL`. The only links on a card are the post and the remakes, written by the code.

If any source failed during the run, the message ends with a footnote that names it.

## Configuration

Fill every `__PLACEHOLDER__` at the top: model, category, a one-line description of what your product really does today (drafts may claim nothing beyond it), your handle and URL, which plays count as relevant, the search queries and the account lists. Thresholds, daily caps (8 launch, 5 play), `MAX_CARDS_PER_RUN` (4) and `SHADOW` sit just below. Set `SHADOW.play = false` once the play line's run log looks right. The template ships with `DRY_RUN = true`, a rehearsal that reads everything and writes nothing; set it to `false` after the first reviewed run. A state read that fails stops the run, so a saved history is never overwritten by a fresh one.

## Cost per run

- **X searches** (`anyapi.x.search.posts`): one per keyword query, plus one per roughly 30 to 40 watched or brand handles, plus 2 broad sweeps. Remake checks add 2 per play (at most `REMAKE_MAX`, 4), and the authenticity check adds up to 3 per post (at most `HEAT_MAX`, 6). Everything stops at `MAX_SEARCHES` (30). With 6 queries and 300 watched handles, a typical run makes about 20 to 30 searches.
- **Model calls:** one per 10 new candidates (at most 40 candidates), one per remake check, one per authenticity check, and one per card for the response ideas. Usually 3 to 10.
- **Free calls:** FxTwitter public JSON for post status and author profiles.

## What it does not do

- It never posts, replies, likes, quotes, follows or sends messages on X. Drafts are text for a person to use.
- It does not use your own X account or its API.
- It does not claim proof of paid promotion. Unusual patterns are labelled "possible".
- Dropped from the original internal version:
  - a "same topic piling up" line that groups many small posts on one subject
  - a line that follows one specific celebrity's reposts
  - writing cards into a dashboard App
  - translation
  - budget pause notices
  - the daily shadow-mode report (shadow cards are in the run log instead)
