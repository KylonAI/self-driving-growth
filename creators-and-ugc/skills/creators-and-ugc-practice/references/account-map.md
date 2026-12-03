# Account map

Automation template: `code/automations/account-map.ts`. Runs once a day. It answers two questions for one field: which
accounts the people in that field follow, and how those people are tied to each other. It is the Find step of the growth
engine: the accounts the field already follows are the ones worth asking to take part in a launch.

## How it works

1. You keep seed accounts as rows in the Account map App with `seed` ticked: practitioners in the field, for example the
   accounts on your own target list. The list is the team's. It lives in their workspace App and is never committed,
   pasted into a shared Room or written into a message.
2. Each run reads who the least recently read seeds follow on X (15 seeds a run, up to 5 pages each, again after 14
   days). The follow list is stored on the seed's row with when it was read and whether it was cut off (`capped`).
   A seed whose follows cannot be read three runs in a row is marked `unavailable` and left out; clear that status on
   the row to have it read again.
3. The map is then rebuilt from every seed with follow data:
   - every account followed by at least one seed gets `on_list` (how many seeds follow it), `on_list_share` (that count
     as a percent of seeds with follow data) and a tier;
   - every follow between two seeds becomes one row in `ties`; a tie whose seed stopped following, or stopped being a
     seed, is removed.
4. One message in the Room with counts only: seeds read, accounts per tier, ties added and removed, and a note when the
   list is too small for the tiers to mean much (under 30 seeds with data). It never names a handle.

## Tiers

The same ruler as `code/scripts/list_reach.py` (see `list-reach.md`): S at 13.5% of seeds or more, A at 5%, B at 1.7%
(the pass line), C below that with at least one seed, D with none (an account that dropped off), and S, A and B also need at least 3 seeds. Seeds themselves get
the tier `member`. The 300 accounts most followed by seeds are kept, plus any account already on the map.

## The App

A Database App with two entities. Field keys must match:

| Entity | Field | Type | Written by |
| --- | --- | --- | --- |
| `accounts` | `handle` | text, X handle without @ | you (seeds) and the Automation |
| | `seed` | checkbox | you |
| | `follows` | long text (a JSON list of handles) | the Automation, on seeds |
| | `follows_read_at` | date and time | the Automation |
| | `follows_status` | text: ok, capped, unavailable | the Automation |
| | `follows_count` | number | the Automation |
| | `followers` | number | the Automation |
| | `on_list` | number | the Automation |
| | `on_list_share` | number (percent, one decimal) | the Automation |
| | `tier` | text: S, A, B, C, D, member | the Automation |
| | `refreshed_at` | date and time | the Automation |
| `ties` | `from_handle` | text | the Automation |
| | `to_handle` | text | the Automation |
| | `seen_at` | date and time | the Automation |

## Configuration

- `__ACCOUNT_MAP_APP_ID__`: the App above.
- Defaults at the top of the file: seeds per run, pages per seed, refresh days, accounts kept, writes per run.
- Ships with `DRY_RUN = true`: it reads X and the App, prints the writes and the message, and changes nothing.

## What it does not do

- It does not follow, like, repost or message anyone. Read only on X.
- It does not decide who to work with. The tier is one input; content and audience fit come first
  (`fit-and-sourcing.md`).
- It does not read follower lists of the accounts it finds, only the follows of your seeds.
