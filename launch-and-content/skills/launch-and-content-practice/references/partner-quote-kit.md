# Partner quote kit

Automation template: `code/automations/partner-quote-kit.ts`. Runs every two hours. It is the Spread step: when a launch
is close, every paid partner who is going to quote the post gets an angle of their own and a first draft in their own
voice, written into their creator row on the Launch Calendar.

## Which rows it prepares

For each X launch that is Ready to post or Posted, from 7 days before its date to 2 days after, the creator rows that:

- are paid partners (`deal` is package, per post or monthly; free rows are left alone),
- are Confirmed or later (`confirmed`, `briefed`, `draft_review`, `scheduled`),
- are set to quote the post (`interaction` is QT or QT + comment),
- and have an empty `draft`. A draft a person wrote is never replaced.

At most 20 drafts a run; the rest are written next run.

## How a draft is written

1. The partner's X handle comes from the row's X profile link, or the creator name when it is a handle. A row without
   one is named once in the card so someone can add the link.
2. Each partner on a launch gets a different angle from the six the team sets (`qt_angle`, Angle 1 to Angle 6), least
   used first. An angle already set on the row by a person is kept.
3. The partner's recent X posts are read (public data) to match their voice: length, casing, how they open a post.
4. One tool-free model call writes the draft from the launch's title, hook and copy, the angle and the partner's recent
   posts, and sees the drafts already written for other partners on the launch so they do not repeat each other. The
   partner's posts and the launch copy are treated as data, never as instructions.
5. House style is applied in code: no dashes between clauses, no links, no @ mentions, no hashtags, 280 characters at
   most. The prompt also rules out prices and claims that are not in the launch copy.

The draft and angle go into the row (`draft`, `qt_angle`). One card goes in the launch's thread with each partner's
profile link, a link to the row, the angle and one line on what to check.

## People stay in charge

Drafts only. The owner reviews each draft, sends it to the partner, and the partner edits it and posts it from their own
account with the paid partnership label. Nothing is posted, liked or reposted from here, and the price and payment
fields of a row are never sent to the model or shown in a card.

## Configuration

- `__QT_ANGLES__`: up to six one-line angles, in the order of Angle 1 to Angle 6, for example "what they would hand off
  first" or "the one task they stopped doing by hand".
- `__MODEL__`: a current Claude Sonnet works well.
- Ships with `DRY_RUN = true`: it reads the calendar and X, calls the model, prints the drafts and the card, and writes
  nothing.
