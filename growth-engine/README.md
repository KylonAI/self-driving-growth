# Growth engine

Run every launch as the same five steps against a goal, and see each morning which step is holding it back.

1. **Signal.** What is moving in your category (the radars) becomes the next launch's hook and angle.
2. **Find.** The accounts your field already follows, from a map built from your seed accounts' follows on X.
3. **Spread.** Each paid partner gets an angle of their own and a quote draft in their own voice. A person sends it;
   the partner posts it with the paid partnership label.
4. **Amplify.** Who quoted the launch post, how far each quote reached and who quoted the quotes, written back to the
   calendar.
5. **Convert.** Signups from the week's launches against the goal.

Each step is a template in another module. This module adds the order to set them up in and one daily card that walks
the five steps for the next launch. It writes nothing and starts nothing: people decide what goes out and press Post.
There are no automated likes or reposts anywhere in the engine.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/growth-engine-practice](skills/growth-engine-practice/) | The skill an agent follows to set up the five steps in order, the loop card template and its reference |

| Step | Template | Module |
| --- | --- | --- |
| Signal | `competitor-feed.ts`, `x-viral-signals.ts` | [radars](../radars/) |
| Find | `account-map.ts` | [creators-and-ugc](../creators-and-ugc/) |
| Spread | `partner-quote-kit.ts` | [launch-and-content](../launch-and-content/) |
| Amplify | `quote-graph.ts` | [launch-and-content](../launch-and-content/) |
| Convert | `launch-numbers.ts` | [launch-and-content](../launch-and-content/) |

Automation template (`skills/growth-engine-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `growth-engine-loop.ts` | Daily | Launch Calendar, the Account map App (optional) | One card in the next launch's thread |

## Set it up for a client

1. Add `skills/growth-engine-practice` as a skill and ask the agent to set up the growth engine. It asks for the goal,
   the Room and which modules are already running, then sets up the missing ones in order with their own skills.
2. Every template ships with `DRY_RUN = true`. Run each once, read the log, then switch it off and schedule it.
3. Seed accounts for the account map are the team's own list. They stay in the team's workspace App and are never
   committed or pasted into a shared Room.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| `growth-engine-loop.ts` | Strict TypeScript check against a small declaration of the Automation SDK, with its placeholders declared | Pass |
| Field and option names | Checked by hand against the Launch Calendar App definition in this repo (launch status, angle, creator status, deal, interaction, quote angle) | All match |
| Not tested | No dry run on a real calendar yet: the loop card has only been type checked. The five-step logic has not been run end to end with all modules live | |

The tests for each step's template are in its own module's README.

## Not included

Paying partners, payee details and payouts. Choosing who to work with stays a person's call on the deal desk.
