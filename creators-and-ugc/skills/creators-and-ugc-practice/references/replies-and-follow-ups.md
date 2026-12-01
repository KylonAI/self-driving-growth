# Replies and follow-ups

## Who does what

- **The desk** holds one record per creator: stage, quote, counter rounds, next step, and a `reply_pending` flag that puts a creator under Today until the owner sets the status.
- **Each creator has one thread** bound to their desk record. Every reply, follow-up note and draft lives there.
- **`reply-sync.ts`** (every 30 minutes) reads the outreach mailbox, matches each reply to a creator by their email address, records it on the desk (a quote with its USD amount, or an email received), writes one line in the creator's thread, and sets `last_contacted` and the quote. It skips bounces and automatic replies, never sends or changes mail, and handles each message once. A reply it cannot read after three tries is posted for a person to log by hand.
- **`follow-ups-and-todo.ts`** (weekday mornings) posts one card in the Room: replies waiting for a status, second emails due, last nudges due and price calls for the approver; and one line in each due creator's thread so the draft is written there.
- **The owner** sets the status under Today after each reply (stage, round, decision). Automations never set `round_no` or `decision`; logging a reply moves `sent` to `replied` (or `quoted` with a price), the desk's own rule, and nothing ever moves back.

## Cadence when nobody replies

| Day after the first email | What happens |
| --- | --- |
| 3 | Second email due: short, a different recent video of theirs, no price. Drafted in the thread for review. |
| 7 | Last nudge after two emails, from someone senior (for example the founder), very short, no price. |
| After that | Nothing more. The owner decides. |

Any reply stops the cadence. Mail from the team's own domains is never treated as a creator reply. `reply-sync.ts` reads one mailbox: if follow-ups go out from other mailboxes (a teammate's second email, the approver's nudge), run one copy per mailbox, or log their replies by hand, or the cadence will not see them.

The cadence counts the `email_sent` entries in the creator's activity log (record one each time an email goes out); `round_no` counts counter-offers only.

## Sending

Nothing in this module sends email. Drafts come from the mailbox owner's own account (a Draft Card or the mail client's drafts), and a person presses Send. After it is sent, record `email_sent` on the desk so the cadence counts from that day.
