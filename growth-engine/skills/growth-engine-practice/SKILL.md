---
name: growth-engine-practice
description: Run a team's launches as one loop of five steps against a goal. Signal (what the radars show is moving becomes the next launch's hook and angle), Find (the accounts a field already follows, from an account map built from seed accounts' follows on X), Spread (paid partners each get an angle and a quote draft in their own voice, sent by a person), Amplify (who quoted the launch post, how far each quote reached and who quoted the quotes) and Convert (signups from the week's launches against the goal). Sets up a daily card that walks the five steps for the next launch, names the step holding the goal back and the one next action. Use when a team wants its launches, creators and numbers to work as one system, asks which step is holding growth back, or wants to set up the whole loop.
---

# Growth engine

The engine is five steps that repeat for every launch, each run by a template in another module. This skill sets them up
in order and adds one daily card that reads what they left in the Apps.

| Step | What happens | Template | Module |
| --- | --- | --- | --- |
| Signal | What is moving in the category becomes the next launch's hook and angle | `competitor-feed.ts`, `x-viral-signals.ts` | radars |
| Find | The accounts the field already follows, ranked by how many seeds follow them | `account-map.ts` | creators-and-ugc |
| Spread | Paid partners each get an angle and a quote draft in their own voice | `partner-quote-kit.ts` | launch-and-content |
| Amplify | Who quoted the post, how far each quote reached, who quoted the quotes | `quote-graph.ts` | launch-and-content |
| Convert | Impressions, clicks and signups at 24 hours, 72 hours and 7 days | `launch-numbers.ts` | launch-and-content |

The loop card: `code/automations/growth-engine-loop.ts`. See `references/engine-loop.md`.

## What to install, in order

1. The Launch Calendar App and `launch-numbers.ts` from `launch-and-content` (Convert needs them first; the calendar is
   where every other step writes).
2. `competitor-feed.ts` and `x-viral-signals.ts` from `radars` (Signal).
3. An Account map Database App and `account-map.ts` from `creators-and-ugc` (Find), with the team's seed accounts as rows.
4. `partner-quote-kit.ts` and `quote-graph.ts` from `launch-and-content` (Spread and Amplify).
5. `growth-engine-loop.ts` from this skill, with the goal filled in.

Each template is saved as TypeScript with every `__PLACEHOLDER__` filled and ships with `DRY_RUN = true`. Before each
dry run, ask the team first: say what it will read and about how long it will take. After it runs, show what it read
and what it would have written or posted. Switch `DRY_RUN` off and schedule it only after the team approves. A step
that is not set up shows as Not set up on the card; the loop still runs.

## Setting it up for a team

Ask one thing at a time and build nothing until the team says yes:
1. The goal: signups from launches in a rolling 7 days, and how many launches a week it takes.
2. The Room where launches are planned (the card goes in the next launch's thread there).
3. Whether each module is already set up; set up the missing ones with their own skills, in the order above.
4. For Find: where the seed accounts come from. They are the team's list; they stay in the Account map App in the
   team's workspace and are never pasted into a shared Room or committed.
5. For Spread: the six quote angles the team uses.

## Rules the templates keep

- People decide and send. The loop card writes nothing to any App and starts no other Automation; partner drafts are
  drafts the owner reviews and the partner posts from their own account with the paid partnership label.
- No automated likes or reposts anywhere in the engine, and nothing is posted on any platform except the CTA reply a
  person approved by setting a launch to Ready to post (`x-post-follow-up.ts`).
- Messages about the account map carry counts only, never handles.
- No prices or payment fields are read into any card.
