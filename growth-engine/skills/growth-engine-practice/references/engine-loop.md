# Engine loop

Automation template: `code/automations/growth-engine-loop.ts`. Runs once a day, before the launch stand-up. One card
that walks the five steps for the next launch and names the step holding the goal back.

## What it reads

- Launch Calendar: launches on X (not dropped) and their creator rows. These carry what the other templates wrote:
  hook and angle (a person, from the radars), partner drafts (`partner-quote-kit.ts`), partner quote numbers and the
  Quote graph line (`quote-graph.ts`), signups (`launch-numbers.ts`).
- The Account map App (`account-map.ts`), if `__ACCOUNT_MAP_APP_ID__` is set. Read only.

## The five steps

Each step gets a state (Done, In progress, Needs a person, Not set up), one line and one next action.

1. **Signal.** Is there an X launch in the next 7 days, and does it have a hook and an angle? With none, it counts the
   ideas and planned launches in the next two weeks and asks for one from the radars.
2. **Find.** Seeds in the account map, how many have follow data, accounts at B or above, ties between seeds, whether
   the map refreshed in the last 3 days, and how many creator rows the next launch has.
3. **Spread.** On the next launch: paid partners, how many are set to quote, how many have a draft, and how many are
   not confirmed yet.
4. **Amplify.** On the last X launch posted in 8 days: how many paid partners have a live post, their views, and the
   Quote graph line.
5. **Convert.** Signups from X launches posted in the last 7 days (the 7-day number when there is one, else the latest)
   and the number of launches, against the goal.

The first step that needs a person, else the first in progress, is named as the step holding it back.

## Where the card goes

In the next launch's thread on the calendar, or as a Room message when there is no next launch.

## Configuration

- `__GOAL_SIGNUPS_7D__` and `__GOAL_LAUNCHES_PER_WEEK__`: the goal.
- `__ACCOUNT_MAP_APP_ID__`: the Account map App, or leave the placeholder for no Find step.
- The shared helper block (workspace, calendar App, Room) is the same as in `launch-and-content`.
- Ships with `DRY_RUN = true`: prints the card and saves nothing.

## What it does not do

It writes to no App, starts no other Automation, and posts nothing on any platform. Each step's work is done by its own
template; this card only reads what they left.
