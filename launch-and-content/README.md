# Launch and content

Plan every launch in one calendar, and let the follow-up happen the same way every time.

- **Reminders that show what will go out.** Each morning the team sees the launches for today and the next three days with their copy, assets and link, so an empty field shows up days ahead. On Mondays each recurring series (a feature post, an integration post) gets its record for the week and its owner gets what is still open.
- **The X follow-up, by itself.** When a launch marked Ready to post goes out, the posting account replies with the call to action three minutes later, links tagged for tracking, and the post link is written back to the calendar.
- **What each launch brought.** At 24 hours, 72 hours and 7 days a card in the launch's thread shows impressions, clicks and signups that came from X, and the calendar keeps the numbers.
- **A quote draft for every paid partner.** Before a launch, each paid partner set to quote the post gets an angle no other partner has and a first draft in their own voice, written into their row. The owner reviews and sends it; the partner posts it from their own account with the paid partnership label.
- **Who quoted the post, and how far it went.** At 1, 6, 24, 72 and 168 hours, a card shows every quote, the cumulative views of quotes over time, the quotes that were quoted in turn, and each partner's quote numbers written back to their row.

People decide what goes out and press Post. The Automations remind, follow up and count. There are no automated likes or reposts: X's automation rules do not allow automated likes, and its authenticity policy counts several accounts engaging with the same post as inflating it.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/launch-calendar-template-source](skills/launch-calendar-template-source/) | The Launch Calendar App: launches, creators per launch and Launch Clicks, with an empty database |
| [skills/launch-and-content-practice](skills/launch-and-content-practice/) | The skill an agent follows to set it up, six Automation templates, two prompts and the references |

Automation templates (`skills/launch-and-content-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `launch-reminders.ts` | Daily | Calendar | One message |
| `weekly-series-reminder.ts` | Mondays | Calendar | A record for a series week when it is missing; one message per owner |
| `x-post-follow-up.ts` | Every 10 minutes | Calendar, the posting account on X | One CTA reply per launch, the post link and status on the record, one card |
| `launch-numbers.ts` | Hourly | Calendar, X, product analytics | Launch Clicks rows, a few numbers on the launch, a card per checkpoint |
| `partner-quote-kit.ts` | Every two hours | Calendar, partners' public X posts | An angle and a quote draft on each paid partner's row that has none; one card per launch |
| `quote-graph.ts` | Hourly | Calendar, public quotes of the launch post on X | Partner quote numbers on their rows, one Quote graph line on the launch, a card per checkpoint |

Prompts: a weekly changelog entry from releases, and a pricing article drafted from official sources when a tool your buyers compare changes its plans.

## Set it up for a client

1. Create a custom App from `skills/launch-calendar-template-source` in the Room where launches are planned. Its database starts empty.
2. Add `skills/launch-and-content-practice` as a skill and ask the agent to set it up. It asks for the time zone, the posting accounts and their X API keys, the team's domains, the analytics project and events, and any weekly series, one at a time.
3. The templates ship with `DRY_RUN = true`. Run it once, read the log, then switch it off and schedule it.
4. Attach X API keys and the analytics key through Connections. Keys never go into the code.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| App source | `pnpm validate:push` with the template placeholder id, and the App's unit tests | Pass, 85 of 85 tests |
| App from this package | A fresh App built from this folder, then an end-to-end script through its own API only, with made-up launches: create on each platform, filters, records API used by the Automations, post link write-back, Launch Clicks create and refresh, matching on the launch page, batch creators with an all-or-nothing failure, delete behaviour, clean-up. Run twice | 24 of 24 checks, both runs |
| All six templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `launch-reminders.ts` | Dry run on a real launch calendar | Found 8 launches over 4 days, message printed, nothing posted |
| `weekly-series-reminder.ts` | Dry run on a real calendar with two series | Found this week's and last week's records for both, created nothing, same picks as the live reminder that week |
| `x-post-follow-up.ts` | Dry run on a real post from 14 hours earlier, with the account's real key | Found the post from its link, found the reply already sent and did not reply again, wrote nothing |
| CTA reply text | Throwaway unit checks of the reply builder during packaging (not shipped in the repo) | 9 of 9: tags only your domains, keeps tags a person set, falls back to the landing page, 280-character limit with links counted as 23 |
| `launch-numbers.ts` | Dry run on a real calendar with a real X key and real analytics | Read 2 posted launches, prepared row and launch updates and 2 checkpoint cards, wrote nothing |
| `partner-quote-kit.ts`, `quote-graph.ts` (added later) | Strict TypeScript check; field and option names checked against the App definition in this folder; the quote search parsing checked by hand against a saved real response from the same endpoint | Pass. Not yet dry run on a real calendar |
| Not tested | A live CTA reply from this template (the dry run stops before posting); the weekly series creating a record (it found existing ones); LinkedIn, YouTube and newsletter launches have no follow-up or numbers Automation here; the two prompts have not been run from this package | |

## Not included

Paying creators and granting credits or discount codes stay out of this module. Liking or reposting from team accounts is left out on purpose.
