# Radars

Know what competitors and your category are doing without reading every feed. Each radar reads public data and posts only when something is new.

- **A daily competitor digest.** New posts from competitors' LinkedIn pages and founders, their TikTok, YouTube, X and Instagram accounts, creators who mention them and Reddit posts that name them, sorted into what to watch, by platform, creators and UGC, Reddit, and what you could borrow, each linked to the source.
- **X posts starting to spread in your category.** An hourly check for posts that are moving faster than their author's normal, with the numbers and one or two ways your team could respond.
- **New model releases, once.** One message per new model when there is first-party evidence, updated as it is confirmed, becomes available or gets attention. Rumours and leaks never count.

None of them posts, replies, likes or quotes on any platform. Links in their messages are always the source URLs from the code: anything a model writes has links and @-mentions stripped before it is posted.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/radars-practice](skills/radars-practice/) | The skill an agent follows to set them up, three Automation templates, two prompts and the references |

Automation templates (`skills/radars-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `competitor-feed.ts` | Daily | Public LinkedIn, TikTok, YouTube, X, Instagram and Reddit posts | One digest message when there is something new |
| `x-viral-signals.ts` | Hourly | Public X posts and their authors' recent posts | One message per run with up to 4 cards, one per signal worth reacting to; nothing when there is none |
| `model-release-radar.ts` | Every 30 minutes | Official blogs, changelogs, docs and accounts of the labs you list | One message per release, short updates on the same release |

Prompts: a teardown of a post that already went viral (real or bought heat, how it spread, what is reusable), and a short-video hook radar.

Already open-sourced elsewhere, not repeated here: the Meta ads [competitor radar](https://github.com/KylonAI/self-driving-business/tree/main/competitor-radar) and [social media intelligence](https://github.com/KylonAI/self-driving-business/tree/main/social-media-intelligence) for your own accounts.

## Set it up for a client

1. Add `skills/radars-practice` as a skill and ask the agent to set the radars up. It asks for the Room, the competitors and their accounts, the category and search phrases, and the labs to watch, one at a time.
2. Every template ships with `DRY_RUN = true`: it reads everything and posts nothing. Run it once, review the log, then set `DRY_RUN = false` (otherwise it never posts) and schedule it.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `competitor-feed.ts` | Dry run on real public data for 3 real competitors, writing nothing | 25 sources read, 0 errors; 28 new posts in a five-section digest (4 LinkedIn, 4 YouTube, 3 X official posts, 17 creator posts, 2 paid signals); every link is the source post |
| `x-viral-signals.ts` | Dry run on real X data with a real configuration (2 keyword queries, 20 watched accounts), writing nothing | 6 sweeps and 8 searches, 23 posts, 4 candidates judged, 0 errors; nothing worth posting on that run. With test-only lower bars, a 1-card cap and a small search budget in a throwaway copy it produced one card with a real draft, kept the 3 other launch picks unseen for the next run, and marked the authenticity check as skipped when the search budget ran out |
| `model-release-radar.ts` | Dry runs on the real official sources of 5 labs, writing nothing | 11 sources, 636 items, 0 errors, 0 releases on that day (a false positive from a demo post was found and fixed with a rule); from an edited saved state it produced one new-release message and one update line; with a source missing from the saved state, its 20 undated model ids were recorded as a baseline, not judged |
| `cleanModelText` (shared helper) | Throwaway unit cases: URLs, bare domains, markdown links, autolinks, emails, IPs, mentions, allowed handle and own URL, file names such as skill.md | All pass |
| Model-text cleaner (links only from code) | Throwaway checks during packaging (not shipped in the repo) | 22 of 22: URLs, bare domains, markdown links, emails, IPs and mentions removed; known file names such as SKILL.md and setup.py kept; planted name.md and name.py domains removed |
| Instagram and Reddit sources in `competitor-feed.ts` (added later) | Strict TypeScript check; the parsing was checked by hand against saved real responses from the same data endpoints (an official Instagram account's posts, an Instagram Reels search, a Reddit post search) | Pass. Not yet run end to end: the 3-competitor dry run above was before these sources were added |
| Not tested | A first run with no history (X signals need a few runs of author history before the "faster than usual" test can fire); the two prompts have not been run from this package | |

## Not included

Our internal signal App (it also holds creator, SEO and campaign data) and the teardown App with its collection scripts. The teardown and hook radar are prompts here.
