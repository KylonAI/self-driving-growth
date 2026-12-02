# Reach on your list

Follower count tells you how big an account is. It does not tell you whether the people you want to reach listen to it. This check counts how many accounts on **your own target list** follow each candidate.

## Your list

- You write it: the accounts you most want in front of your product, for example operators in your field, buyers at the companies you sell to, people whose opinion your customers follow. One X username per line (`@name`, `name` or a profile link); lines that are not usernames are skipped and reported by line number.
- 30 names or more gives usable tiers; 100 to 300 is better. Under 30 the script still runs and says the tiers are rough.
- It stays in your workspace. Never commit it, never paste it into a prompt that leaves your workspace, never put it in this repo. The follow file and the scored CSV contain names from your list too, so the same goes for them: keep all three outside this repo (the examples use `~/private/`). `code/scripts/.gitignore` ignores the usual file types in that folder only as a backstop.

## How it is scored

`code/scripts/list_reach.py`, standard library only.

1. `fetch` reads who each account on your list follows on X with your own X API bearer token (`X_BEARER_TOKEN`). The token needs an access level that includes the follows lookup. That lookup allows about 15 requests per 15 minutes, so 300 accounts at 5 pages each can take several hours: `fetch` waits out short rate limits, stops on a long one or a usage cap, and picks up where it stopped when you run it again. A bad token or a missing access level stops it without marking anyone. Accounts that are protected, hide who they follow or do not exist are listed as unavailable and not counted; `--retry-unavailable` tries them again. Accounts you remove from the list are dropped from the follow file on the next run. Or bring the same data from another source as `{"members": {"<list handle>": ["<followed handle>", ...]}}`.
2. `score` reads a candidates CSV (a `handle` column; `views` and `likes` optional) and adds:

| Column | Meaning |
| --- | --- |
| `on_list` | How many accounts on your list follow this candidate |
| `on_list_share` | `on_list` divided by the accounts with follow data |
| `tier` | S at 13.5% or more, A at 5%, B at 1.7% (the pass line), C for one or more, D for none. S, A and B also need at least 3 people (`--min-count`). `member` if the candidate is on your list, with or without follow data |
| `is_list_member` | `yes` for those `member` rows |
| `top_on_list` | Up to five list accounts that follow them, the ones your list follows most first |
| `views_per_like` | When `views` and `likes` are given |
| `reach_flag` | Views per like above 100, the same veto as `references/channel-checks.md` |

```
X_BEARER_TOKEN=... python3 list_reach.py fetch --list ~/private/target-list.txt --out ~/private/follows.json
python3 list_reach.py score --follows ~/private/follows.json --candidates ~/private/candidates.csv --out ~/private/scored.csv
```

## How to use the result

- It is one ruler, not a gate on its own. A creator who reaches a new audience can sit at C or D on a list built from your current field; judge them on content and audience (`references/fit-and-sourcing.md`) and say why.
- A big account at C next to a smaller one at A usually means the smaller one is the better spend.
- Counts are lower bounds: following lists over `--max-pages` thousand are cut off, and hidden ones add nothing.
- Someone who already quoted or replied to you on their own is a stronger signal than any count; note it on the desk.
- Accounts on your list are marked `member`, not scored as targets. Reach them directly.
- When an agent runs this in a Room, it reports counts and tiers, not the `top_on_list` names, unless the list owner asks.
