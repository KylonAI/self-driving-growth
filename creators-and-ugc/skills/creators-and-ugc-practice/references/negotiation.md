# Price and negotiation rounds

The desk computes a target price and a tier for every quoted creator and shows the suggested next step; these are the rules behind it (`lib/creators/logic.ts` in the App).

- **Target price** = median views of settled videos x $200 per 1,000 views (change `TARGET_CPM` in the App and in `follow-ups-and-todo.ts` together).
- **Tier A:** quote up to 1.2x the target. Do not haggle; move to the contract.
- **Tier B:** up to 2.5x. Negotiate in rounds (below).
- **Tier C:** above 2.5x, or the fake-views check failed. Try another format once (for example an integration instead of a dedicated video); otherwise park with a reopen date and the gap written down.

## Rounds for tier B (`round_no` counts counters sent)

1. Counter at the target, but never below about 30% of their quote: early-stage company, limited budget, want to test one video first. Never put your CPM or their median views in the email.
2. Meet halfway between your last counter and their latest quote.
3. Accept a 6 to 8 minute integration instead of a dedicated video (it may cover other products too), and counter again.
4. Stop drafting. The approver decides: accept their price, one more counter, or pause. `follow-ups-and-todo.ts` posts that ask in the creator's thread.

When the quote is ten times the target or more, the first reply names no number: say the company is early, budget is small, and ask for the lowest price for this format.

Every email is a draft a person reviews and sends (`prompts/counter-email.md`). Be friendly when it does not work out: thank them, say one specific thing you like about the channel, leave the door open.
