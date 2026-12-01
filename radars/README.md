# Radars

Know what competitors and your category are doing without reading every feed. Each radar reads public data and posts only when something is new.

- **A daily competitor digest.** New posts from competitors' LinkedIn pages and founders, their TikTok, YouTube and X accounts, and creators who mention them, sorted into what to watch, by platform, creators and UGC, and what you could borrow, each linked to the source.
- **X posts starting to spread in your category.** An hourly check for posts that are moving faster than their author's normal, with the numbers and one or two ways your team could respond.
- **New model releases, once.** One message per new model when there is first-party evidence, updated as it is confirmed, becomes available or gets attention. Rumours and leaks never count.

None of them posts, replies, likes or quotes on any platform.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/radars-practice](skills/radars-practice/) | The skill an agent follows to set them up, three Automation templates, two prompts and the references |

Automation templates (`skills/radars-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `competitor-feed.ts` | Daily | Public LinkedIn, TikTok, YouTube and X posts | One digest message when there is something new |
| `x-viral-signals.ts` | Hourly | Public X posts and their authors' recent posts | One message per signal worth reacting to |
| `model-release-radar.ts` | Every 30 minutes | Official blogs, changelogs, docs and accounts of the labs you list | One message per release, short updates on the same release |

Prompts: a teardown of a post that already went viral (real or bought heat, how it spread, what is reusable), and a short-video hook radar.

Already open-sourced elsewhere, not repeated here: the Meta ads [competitor radar](https://github.com/KylonAI/self-driving-business/tree/main/competitor-radar) and [social media intelligence](https://github.com/KylonAI/self-driving-business/tree/main/social-media-intelligence) for your own accounts.

## Set it up for a client

1. Add `skills/radars-practice` as a skill and ask the agent to set the radars up. It asks for the Room, the competitors and their accounts, the category and search phrases, and the labs to watch, one at a time.
2. Each Automation is saved with `DRY_RUN = true` first. Run it once, read the log, then switch it off and schedule it.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `competitor-feed.ts` | Dry run on real public data for 3 real competitors, writing nothing | 25 sources read, 0 errors; 24 new posts in a five-section digest (3 LinkedIn, 4 YouTube, 3 X official posts, 14 creator posts, 2 paid signals); every link is the source post |
| `x-viral-signals.ts` | Dry run on real X data with a real configuration (2 keyword queries, 20 watched accounts), writing nothing | 6 sweeps and 8 searches, 25 posts, 4 candidates judged, 0 errors; nothing worth posting on that run. With test-only lower bars in a throwaway copy it produced a launch card and a shadow card with real numbers and two draft responses |
| `model-release-radar.ts` | Dry runs on the real official sources of 5 labs, writing nothing | 11 sources, 636 items, 0 errors, 0 releases on that day (a false positive from a demo post was found and fixed with a rule); from an edited saved state it produced one new-release message and one update line |
| Not tested | A first run with no history (X signals need a few runs of author history before the "faster than usual" test can fire); the two prompts have not been run from this package | |

## Not included

Our internal signal App (it also holds creator, SEO and campaign data) and the teardown App with its collection scripts. The teardown and hook radar are prompts here.
