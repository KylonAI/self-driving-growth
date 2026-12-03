# Quote graph

Automation template: `code/automations/quote-graph.ts`. Runs hourly. It is the Amplify step: after a launch post goes
out, it shows who quoted it, how far each quote reached, and which quotes were quoted in turn.

## When it reads

For each X launch marked Posted with a post link, at 1, 6, 24, 72 and 168 hours after the post (the time is read from
the post id). A checkpoint that was already more than 3 hours past when the launch was first seen is skipped, and when
several checkpoints passed since the last run only the latest is reported, so a pause never sends a burst of cards.
Launches are tracked for 8 days.

## What it reads

- Every public quote of the launch post, newest first, up to 10 pages (about 200 quotes). If there are more, the card
  says only the newest were read.
- The quotes of the 8 most viewed quotes that were themselves quoted, 2 pages each (the second level).

All through public X search; nothing needs the posting account's key.

## What it builds

- Cumulative quote views by minutes since the post: 15 and 30 minutes, 1, 2, 4 and 8 hours, 1, 2, 3 and 7 days. Views
  are the counts at read time, placed at each quote's post time, so the curve shows where the reach came from, not how
  it grew minute by minute.
- The share of quote views from quotes posted in the first hour.
- Who quoted whom: the launch author is the root, each quote points at the post it quoted. The quotes that drew their
  own quotes are listed as hubs.

## What it writes

- Each creator row of the launch whose account quoted it (matched by the row's post link, or by its X handle when the
  row has no post link): views, likes, replies (`comments`) and the read time, plus the quote link and posted time when
  those are empty.
- The launch's `data_note` gets one Quote graph line, only when that field is empty or already holds a Quote graph
  line. A note a person wrote is never replaced.
- One card in the launch's thread per checkpoint: quotes, quote views, first hour share, partner quotes found, the
  curve, the five most viewed quotes with links, the hubs and any gaps.

## What it does not do

- Nothing is posted, liked or reposted on X.
- It does not count replies or reposts of the launch post; impressions, clicks and signups are `launch-numbers.ts`.
- It does not judge whether a quote was paid. The paid partnership label is on the partner's own post.

Ships with `DRY_RUN = true`: it reads X and the calendar, prints the writes and the card, and changes nothing.
