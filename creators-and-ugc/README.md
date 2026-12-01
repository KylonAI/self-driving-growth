# Creators and UGC

Run a paid creator program from one desk, with people making every call that matters.

- **Find creators who fit, not just big ones.** Candidates are judged on what their videos show and who watches before size or price, then land on the desk for the owner to say send or skip.
- **Catch bought views before you pay.** Every new candidate gets a free pre-check (views per like, suspiciously identical view counts); the paid hourly-views check is kept for creators you are about to price.
- **Every reply in the right place.** Replies from the outreach mailbox are matched to each creator, logged on the desk with any quote, and written into the creator's own thread. A weekday card shows who is waiting on you, which follow-ups are due and which price calls need the approver.

Nothing here sends email: every message is a draft a person reviews and sends.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/deal-desk-template-source](skills/deal-desk-template-source/) | The deal desk App: creators (stage, quote, counter rounds, slot, live video, checks) and their activity log, with Today, List, Deals, Slots, Sourcing and Review pages and an empty database |
| [skills/creators-and-ugc-practice](skills/creators-and-ugc-practice/) | The skill an agent follows to set it up, three Automation templates, seven prompts and the references |

Automation templates (`skills/creators-and-ugc-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `channel-precheck.ts` | Hourly | Desk, public YouTube data | `check_status`, `check_note`, subscribers and median views on new candidates |
| `reply-sync.ts` | Every 30 minutes | Desk, the outreach mailbox (read only) | One desk activity per reply, quote and last contact on the creator, one line in the creator's thread |
| `follow-ups-and-todo.ts` | Weekday mornings | Desk | One to-do card in the Room, one line per due follow-up in the creator's thread |

Prompts: daily discovery, first email, second email and last nudge, counter-offer, post numbers, UGC weekly report, UGC approval email.

## Set it up for a client

1. Create a custom App from `skills/deal-desk-template-source` in the Room where the program runs. Its database starts empty.
2. Add `skills/creators-and-ugc-practice` as a skill and ask the agent to set it up. It asks for the owner and approver, who the creators are for, the outreach mailbox and the target price, one at a time.
3. Set `DESK_TIMEZONE` on the App to the team's time zone (for example America/New_York); it decides what "today" means on the desk.
4. Each Automation is saved with `DRY_RUN = true` first. Run it once, read the log, then switch it off and schedule it.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| App source | `pnpm validate:push` with the template placeholder id, and the App's unit tests | Pass, 85 of 85 tests |
| App from this package | A fresh App built from this folder, then an end-to-end script through its own API only, with made-up creators: create and validation, the send call, each activity kind moving the stage forward (sent, quoted with amount, counter rounds capped at 4, won), a later reply never moving a stage back, a reply waiting under Today, a thread on an emailed creator counting as a reply, delete removing the activity log, clean-up. Run twice | 18 of 18 checks, both runs |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `channel-precheck.ts` | Dry run on a real deal desk with real public data, writing nothing (Shorts left out by length) | Checked 5 new candidates: 4 passed (one with doubts), 1 failed at 149 views per like |
| Pre-check verdict | Throwaway unit checks of the verdict rules during packaging (not shipped in the repo) | 6 of 6, including likes that do not move with views |
| `follow-ups-and-todo.ts` | Dry run on a real deal desk, writing nothing | Card prepared: 7 replies waiting, 1 price call; no follow-ups due (102 creators waiting on a reply, all emailed in the last 2 days or with no logged email); nothing posted |
| Follow-up rules | Throwaway unit checks of what is due when, counted from logged emails (not shipped in the repo) | 12 of 12 |
| `reply-sync.ts` | Dry runs on a real Gmail mailbox (counts only), writing nothing | Read 662 messages over 14 days and 125 over the default 3, none from a creator on that desk, nothing logged |
| Reply reader | The model reading five made-up replies (throwaway script, not shipped) | 5 of 5: quotes in USD and EUR, a question, a decline, an out-of-office |
| Not tested | A real creator reply going through `reply-sync.ts` end to end (the mailbox tested had none); the paid hourly-views check (described, not packaged); the seven prompts have not been run from this package | |

## Not included

Paying creators, payee details and payouts. Our larger creator CRM (all platforms, payments, agencies) stays internal; this module works from the YouTube deal desk alone.
