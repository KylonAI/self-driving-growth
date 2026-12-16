---
name: creators-and-ugc-practice
description: Run a paid creator program from one deal desk. Sets up the YouTube deal desk App (candidate pool, outreach, replies, quotes, counter rounds, slots, live videos), finds creators by content and audience fit before size, ranks them by how many accounts on the team's own target list follow them, runs a free fake-views pre-check on every new candidate, syncs creator replies from the outreach mailbox into each creator's thread and the desk, and posts a weekday card of replies waiting, follow-ups due and price calls. Includes prompts for discovery, first and follow-up emails, counter-offers, post numbers, a UGC weekly report and a UGC approval email, all drafts a person sends. Use when a team wants to source, vet and negotiate with creators in one place, or asks whether a creator fits or a price is fair.
---

# Creators and UGC

One desk holds every creator from candidate to live video. Each creator has one thread bound to their record. Automations find, check and follow up; people decide who to contact, what status a reply means, and what price to accept, and they send every email.

## What to install

1. The App: `../deal-desk-template-source/` (deal desk: creators and their activity log). Create a custom App from it in the Room where the program runs. The database starts empty.
2. The Automations in `code/automations/`, each saved as TypeScript with every `__PLACEHOLDER__` filled and `DRY_RUN = true` for the first run:
   - `channel-precheck.ts`: hourly, the free fake-views pre-check on new candidates. See `references/channel-checks.md`.
   - `reply-sync.ts`: every 30 minutes, creator replies from the outreach mailbox onto the desk and into each creator's thread. See `references/replies-and-follow-ups.md`.
   - `follow-ups-and-todo.ts`: weekday mornings, the to-do card and the follow-up lines. See `references/replies-and-follow-ups.md`.
   - `account-map.ts` (optional): daily, who the team's seed accounts follow on X, kept as a map with tiers and ties in an Account map Database App. See `references/account-map.md`.
3. The prompts in `prompts/` for the agent's drafting and reporting work: `discovery.md`, `first-email.md`, `follow-up-email.md`, `counter-email.md`, `post-metrics.md`, `ugc-weekly-report.md`, `ugc-approval-email.md`.
4. How to judge fit and price: `references/fit-and-sourcing.md`, `references/negotiation.md`.
5. Optional, reach on your list: `code/scripts/list_reach.py` counts how many accounts on the team's own target list follow each candidate. See `references/list-reach.md`. The list is the team's; it stays in their workspace and is never committed.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The Room, the owner who makes the calls under Today, and the approver for price calls and last nudges.
2. Who the creators are for: buyers, fields, languages and regions, exclusions (competitors, content types).
3. The outreach mailbox (a Gmail Connection the owner authorises) and the team's own email domains.
4. The target price per 1,000 views (default $200), any currencies creators quote in, and the desk's time zone (`DESK_TIMEZONE` on the App, for example America/New_York; UTC if unset).
5. Optional: whether they keep a target list for reach on your list, where it lives in their workspace, and whose X API token fetches the follow data. Never ask them to paste the list into a shared Room.
Then create the App and save each Automation with `DRY_RUN = true`. Before each dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read and what it would have written or posted. Switch `DRY_RUN` off and schedule it only after the team approves.

## Rules the templates keep

- Nothing is sent. Emails are drafts in the sender's own mailbox; a person presses Send.
- Automations never set `round_no` or `decision`, and never move a creator back. Logging a reply moves `sent` to `replied` or `quoted` (the desk's own rule for every reply); every other status is the owner's call, under Today.
- Each mail message is handled once: its id is stored with the activity, so a rerun after a failure does not log it again.
- The seed list and the account map stay in the team's workspace App; messages about them carry counts only, never handles.
- Paying creators, payee details and payouts are not part of this module.
