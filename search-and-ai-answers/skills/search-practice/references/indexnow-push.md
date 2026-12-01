# IndexNow push

Automation template: `code/automations/indexnow-push.ts`. Runs once a day.

## What it watches

The sitemaps of each site you list (for example the main site and a docs site). For every URL it keeps the `<lastmod>`
seen on the last run. Each run it finds:

- **new** URLs: in the sitemap now, not last time;
- **changed** URLs: the `<lastmod>` moved;
- **removed** URLs: in the sitemap last time, gone now.

All three go to IndexNow (`api.indexnow.org`), which shares each submission with Bing, Yandex, Seznam, Naver and other
participating engines, so they recrawl within about a day. Removed URLs are submitted too, so engines see the 404 or 410
and drop the page sooner. Google does not take part in IndexNow.

## How it decides

- **First run per host:** records a baseline and submits nothing (submit the whole sitemap by hand once if you want).
- **Nothing new:** no submission, no message.
- **Something new:** checks that the key file is live on that host, then submits up to `MAX_URLS_PER_RUN` URLs in
  requests of at most 10,000 (the protocol limit). The rest wait in state and go first next run, oldest first. When more
  than `MAX_PENDING` are waiting, the oldest waiting URLs are dropped and the message says how many.
- **Build-time lastmod:** some sitemaps stamp every URL with the build time, so every deploy looks like every page
  changed. When more than half of the known URLs changed (and at least 20) and at least 80% of them carry one and the
  same `<lastmod>`, the changed URLs are held back and not submitted (they are not sent later either); new and removed
  URLs still go, and the message names the host and asks for real per-page dates in the sitemap.
- **Guards** (nothing submitted for that host, its last state kept so the next run finds the same changes):
  - any sitemap file unreadable, empty, or gzipped;
  - a sitemap that lost at least 30% of its URLs (and at least 50) at once, which is usually a broken build. When the
    same URLs are still gone on 3 runs in a row (`REMOVAL_ACCEPT_RUNS`), the removal is taken as deliberate and
    submitted on the third run; a different removed set starts the count again. The count is kept in state;
    a dry run saves no state, so it never gets past the first run;
  - no key in the environment variable, or the key file not served with exactly the key;
  - IndexNow answers anything but 200 or 202 (400, 403 key not valid, 422 wrong host, 429 too many requests).
- URLs on another host than the site's are skipped, because IndexNow rejects mixed-host requests. List each subdomain as
  its own site. If every sitemap URL is on another host (usually `www.` against the bare domain), the host fails with a
  note naming the host the sitemap uses, and no empty baseline is recorded.

## The message

Posted in the Automation's Room only when something was submitted, a host failed or changed URLs were held back:

```
**IndexNow, 2026-12-01:** submitted 12 URLs on 1 host, 1 host failed

- **acme.example**: 12 sent (new 5, changed 4, removed 3)
  - https://acme.example/blog/spring-launch
  - https://acme.example/pricing
- **docs.acme.example**: failed, key file not live at the key location (HTTP 404); 9 URLs not submitted, state kept
```

A one-line summary per host is always written to the run log.

## Configuration

| Setting | Meaning |
| --- | --- |
| `SITES` | `[{ host, sitemaps: [...] }]`; a sitemap index is followed to its child sitemaps |
| `INDEXNOW_KEY_ENV` | name of the environment variable (workspace secret) that holds the key; the key is never in the code |
| `KEY_FILE_URL` | where each host serves the key file, default `https://{host}/{key}.txt` (keep it at the root, see Setup) |
| `MAX_URLS_PER_RUN`, `MAX_PENDING` | per host batch cap and waiting-list cap |
| `MAX_SITEMAP_FILES`, `MAX_URLS_PER_SITE` | read caps; over them the host stops with a note |
| `REMOVAL_GUARD_SHARE`, `REMOVAL_GUARD_MIN`, `REMOVAL_ACCEPT_RUNS` | broken-sitemap guard, and the runs in a row after which the same removal is accepted |
| `STAMP_CHANGED_SHARE`, `STAMP_SAME_SHARE`, `STAMP_MIN` | build-time lastmod guard |
| `DRY_RUN` | ships `true`: reads everything, logs the request it would send, submits nothing, saves no state |

**Setup:** generate a key (8 to 128 letters, digits or hyphens), save it as a workspace secret, and publish a text file containing
only the key at the root of **every** host you list (`https://{host}/{key}.txt`). A key file under a path only covers
URLs under that same path: a key at `https://docs.acme.example/guides/{key}.txt` is valid for `/guides/...` URLs only,
and engines reject the rest. Hosted docs platforms often cannot serve arbitrary root files; leave such a host out (or
move `KEY_FILE_URL` only to a path above every URL in its sitemap), or it reports a failure every day.

## State

Per host: last-seen `lastmod` per URL, baseline time, last push time, the waiting list, and while a large removal is
held back its size, a fingerprint of the removed URLs and how many runs in a row saw it. Hosts removed from `SITES` are
dropped from the state. State is saved after the message is posted. If the post fails, the same URLs are submitted again next run, which IndexNow tolerates.

## Cost

No data-catalog calls and no model calls. Per host per run: one GET per sitemap file, one GET for the key file when
something changed, and one POST per 10,000 URLs. A typical day is a handful of plain HTTP requests.

## What it does not do

- It does not ping Google (no IndexNow support) or use any search console API.
- It does not detect content changes the sitemap does not show: pages without `<lastmod>` are caught only when they
  appear or disappear.
- It does not fall back to a search engine's own URL submission API when a host cannot serve the key file.
- It does not read gzipped sitemaps or follow sitemap indexes beyond `MAX_SITEMAP_FILES` files.
