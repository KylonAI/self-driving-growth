# Search and AI answers

Get pages indexed fast, hear about breakages before your ads waste money, and catch the searches your competitors' names bring.

- **Indexed within a day.** New, changed and removed pages are pushed to IndexNow every day, so Bing and the engines that share it recrawl them quickly.
- **Alerts only when something breaks.** Key pages, the pages paid traffic lands on, redirects and short links, the sitemap and tracking are checked every morning; a message goes out only for a confirmed failure, and once more when it recovers.
- **A plan for competitor searches.** Demand for each competitor's brand, "alternatives", "versus", "pricing" and how-to searches, where your site already ranks, and the few pages worth writing or updating, for a person to approve.

## What is inside

| Path | What it is |
| --- | --- |
| [skills/search-practice](skills/search-practice/) | The skill an agent follows to set it up, three Automation templates, three prompts and the references |

Automation templates (`skills/search-practice/code/automations/`):

| Template | Schedule | Reads | Writes |
| --- | --- | --- | --- |
| `indexnow-push.ts` | Daily | Your sitemaps | One IndexNow submission per run; a message only when it submitted something or failed |
| `site-health-daily.ts` | Daily | Your pages, redirects, sitemap, robots.txt, llms.txt; optionally analytics | A message only for a confirmed failure or a recovery |
| `competitor-keywords.ts` | Every few days | Public launch sources, keyword data, search results | A keyword and page plan for approval |

Prompts: weekly Search Console and Bing numbers, a weekly backlink loop, a daily search opportunity radar.

The weekly SEO and AI answers audit lives in [KylonAI/self-driving-business](https://github.com/KylonAI/self-driving-business/tree/main/seo-geo-audit) and is not repeated here.

## Set it up for a client

1. Add `skills/search-practice` as a skill and ask the agent to set it up. It asks for the site and sitemaps, the pages that matter, the IndexNow key and the competitors, one at a time.
2. The templates ship with `DRY_RUN = true`. Run each once, read the log, then switch it off and schedule it.

## What has been tested

| What | How | Result |
| --- | --- | --- |
| All three templates | Strict TypeScript check against a small declaration of the Automation SDK | Pass |
| `indexnow-push.ts` | Dry runs on a real site's two sitemaps, submitting nothing | First run: 916 URLs read, baseline recorded, nothing to submit. From a made-up earlier state: 12 URLs would be submitted (5 new, 4 changed, 3 removed); a host whose key file is missing is reported as failed and held; a sudden large drop in a sitemap is held back. Against a local test sitemap: a build-time `lastmod` on every URL held 99 changed URLs back while 2 new and 1 removed still went; a 60-of-100 removal was held on runs 1 and 2 and submitted on run 3; a sitemap whose URLs were all on another host failed with a note instead of an empty baseline |
| `site-health-daily.ts` | Dry runs on a real site's configuration (analytics check off), writing nothing | 39 checks; 4 confirmed problems on a re-check (one real 404 and three pages whose redirects had changed); a second run showed "still failing since" and a recovery line, posted only after the recovery passed its re-check |
| `competitor-keywords.ts` | Dry run on a real site with 2 competitors, writing nothing | About 15 data calls and 1 model call; 30 launch candidates triaged, 12 keyword groups, 3 proposed with empty state, 8 keywords without data listed as unavailable rather than as low demand; with those 3 marked as proposed, 1 came back (demand up 118%) and 2 were listed as steady; 0 errors |
| Not tested | A live IndexNow submission from this template; the analytics part of the health check; the three prompts have not been run from this package | |
