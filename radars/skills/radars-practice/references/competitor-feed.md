# Competitor feed

Automation template: `code/automations/competitor-feed.ts`. Runs once a day and posts one digest of what your competitors
and creators posted about them in the last 48 hours.

## What it watches

For each competitor you list:

- LinkedIn: the company page and the founders' personal profiles.
- TikTok, YouTube, X and Instagram: the official accounts.
- Creators: posts on TikTok, YouTube, X and Instagram (Reels search) that name the product (searched by product name,
  official accounts excluded).
- Reddit: community posts from the last week that name the product (questions, complaints, comparisons, praise), from
  any subreddit or only the ones you list. Posts marked NSFW are left out.

All reads are public data through the Kylon data catalog, plus each YouTube channel's free public feed.

## How it decides what is worth a message

1. A post counts if it was published in the last 48 hours and its URL was never reported before (URLs are kept in the
   Automation's state, the last 4,000).
2. Creator posts must actually mention the product (one of the `mentions` phrases) and clear a reach bar: 1,000 views on
   TikTok, YouTube and Instagram Reels, 20 likes on X, 20 points (upvotes) on Reddit.
3. When the same post comes from two sources, the official or founder reading wins.
4. At most 60 new posts go into one digest, highest reach first. The rest are marked as seen and counted in the gaps line.
5. One tool-free model call labels every post (launch, feature, pricing, partnership, hiring, event, creator, paid, other),
   writes a one-line "why it matters" from your side, and picks the "what to watch" and "what we could borrow" lines.
   The model refers to posts by number only; every link in the message is the post's own URL, written by the code.
   Every line the model writes ("why it matters", "what to watch", "what we could borrow") passes `cleanModelText`
   first, which removes URLs, bare domains, email addresses and markdown links (keeping the text) and
   drops the @ from mentions, except the handles of the posts it refers to. Post excerpts used as link text are
   cleaned the same way, so a link planted in a post or in the model's answer never reaches the message.

Nothing new: nothing is posted and state is left as it was. If the saved state cannot be read, the run fails instead
of treating it as a first run, so the list of reported URLs is never overwritten.

## What the message looks like

One markdown message, up to six sections:

- **What to watch**: 2 to 4 moves that matter (launches, positioning shifts, big reach, clear paid pushes), with links.
- **By platform**: LinkedIn, TikTok, YouTube, X and Instagram official and founder posts, one line each with label, numbers, why
  it matters and the link; "nothing new" for a quiet platform.
- **Creators and UGC**: creator posts that name a competitor, with sponsor or discount-code mentions flagged.
- **Reddit**: community posts that name a competitor, with the subreddit, points and comment count. Left out on days
  with none.
- **Ads and paid signals**: only when a source itself shows a paid signal (sponsor wording, partner tags such as #ad or
  #sponsored, "paid partnership", or a discount code: "code" followed by a capitalised code with a digit or at least
  five capitals, such as SAVE20; "code with" does not count) or the model reads a post as paid. Left out on days with none.
- **What we could borrow**: 1 or 2 concrete things your team could try, each tied to a specific post.

A closing gaps line names any source that failed and how many lower-reach posts were left out.

## Configuration

- `__COMPETITORS__`: a list of competitors. Each has `name`, `search` (the creator search query), `mentions` (lowercase
  phrases a creator post must contain), and any of `linkedinCompanies`, `linkedinFounders`, `tiktok`, `youtube`
  (channel ids starting with UC), `x`, `instagram` (official handles) and `subreddits` (names without r/; empty means
  every subreddit). Set `creators: false` to skip creator search (and Reddit) for a name that
  collides with common words.
- `__OUR_PRODUCT__`: one line on what you sell, so "why it matters" is written from your side.
- `__MODEL__` (shared helper block): a current Claude Sonnet works well; the call is long but tool-free.
- Defaults at the top of the file: window (48 hours), reach bars, caps per run, lines per section.
- Schedule: once a day, for example 09:00 in your team's time zone. The template ships with `DRY_RUN = true`: it reads
  everything and prints the digest instead of posting. Set it to `false` after the first reviewed run.

## Cost notes

Data calls per run, per competitor: one per LinkedIn company page, one per founder, one per official TikTok account,
zero to six per official YouTube channel (the public feed is free; the catalog fallback reads the list plus up to five
videos), one for official X accounts together, one per official Instagram account, and for creators one
Instagram Reels search, one Reddit search, one TikTok search, one X search and one YouTube search plus up to five video
details. A competitor with a page, one founder and one account per platform is about 9 to 18 calls. The whole run is capped at 120 sources, read four at a time. One model call per run, and none on quiet days.

## What it does not do

- Meta ads. Facebook and Instagram ads are out of scope here because the competitor-radar template in
  KylonAI/self-driving-business already covers them:
  https://github.com/KylonAI/self-driving-business/tree/main/competitor-radar
- The LinkedIn Ad Library. Add it as a further source if you need it.
- Reddit comments. Only posts are read; a thread with a long comment discussion shows its comment count.
- It does not write to an App or a database, reply, follow anyone, or post anything on any social platform.
- It does not track counters over time; a post is reported once, with the numbers it had on the day it was found.
- It does not estimate missing numbers; a source that gives no views shows likes only, or nothing.
