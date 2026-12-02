#!/usr/bin/env python3
"""Score creators by how many people on your own target list follow them.

You bring the list: the accounts you most want to reach (buyers, operators,
people in a field). This repo never ships one. The list, the follow file and
the scored CSV all contain names from your list: keep them in your own
workspace, outside this repo, and do not commit them.

Two steps, standard library only:

  fetch  Read who each account on your list follows on X, using your own
         X API bearer token (env X_BEARER_TOKEN). Writes a follow file and
         resumes where it stopped. You can skip this step and bring a
         follow file from any other source in the same shape.

  score  Read a candidates CSV and the follow file, and add columns:
         on_list, on_list_share, tier, top_on_list, is_list_member,
         views_per_like, reach_flag.

Follow file shape (JSON): {"members": {"<list handle>": ["<followed handle>", ...]}}
A plain {"<list handle>": [...]} object is accepted too.

Counts are lower bounds: following lists can be capped (see --max-pages),
and accounts that hide who they follow add nothing. Needs an X API access
level that includes the follows lookup; at about 15 requests per 15 minutes,
300 accounts at 5 pages each can take several hours (fetch resumes).
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from typing import Callable, Dict, Iterable, List, Optional

API = "https://api.x.com/2"

# Tier by the share of your list that follows a candidate. S, A and B also
# need at least MIN_COUNT followers from the list, so a 20-name list cannot
# put someone in S with 3 follows.
TIERS = [("S", 0.135), ("A", 0.05), ("B", 0.017)]
MIN_COUNT = 3
SMALL_LIST = 30
TOP_N = 5
# Views per like above this usually means bought views (see
# references/channel-checks.md: 50 to 100 is normal for long videos).
VIEWS_PER_LIKE_VETO = 100.0
MAX_WAIT_S = 960.0
HANDLE_RE = re.compile(r"^[a-z0-9_]{1,15}$")


class FetchStop(RuntimeError):
    """A problem with the token, access level or limits: stop, save nothing for the current account."""


def norm(handle: str) -> str:
    """Lowercase handle without @, URL prefix, query or trailing slash."""
    h = (handle or "").strip()
    h = h.lstrip("\ufeff")
    h = re.sub(r"^(https?://)?((www|mobile)\.)?(x|twitter)\.com/", "", h, flags=re.I)
    h = h.split("?")[0].split("/")[0]
    return h.lstrip("@").strip().lower()


def read_list(path: str) -> List[str]:
    """Handles from a list file. Lines that are not X usernames are reported by line number and skipped."""
    out, seen, bad = [], set(), []
    with open(path, encoding="utf-8-sig") as f:
        for n, line in enumerate(f, 1):
            line = line.split("#", 1)[0]
            h = norm(line)
            if not h:
                continue
            if not HANDLE_RE.match(h):
                bad.append(n)
                continue
            if h not in seen:
                seen.add(h)
                out.append(h)
    if bad:
        print(f"skipped {len(bad)} lines that are not X usernames: line {', '.join(map(str, bad[:20]))}"
              + (" ..." if len(bad) > 20 else ""), file=sys.stderr)
    return out


def _load_json(path: str):
    with open(path, encoding="utf-8-sig") as f:
        return json.load(f)


def load_unavailable(path: str) -> List[str]:
    data = _load_json(path)
    vals = data.get("unavailable", []) if isinstance(data, dict) and "members" in data else []
    return [norm(x) for x in vals if isinstance(x, str) and norm(x)]


def load_follows(path: str) -> Dict[str, List[str]]:
    data = _load_json(path)
    members = data.get("members", data) if isinstance(data, dict) else None
    if not isinstance(members, dict):
        raise SystemExit(f"{path}: expected an object of list handles, each with the handles it follows")
    out: Dict[str, List[str]] = {}
    for m, follows in members.items():
        if not isinstance(follows, list):
            raise SystemExit(f"{path}: follows of {m!r} is not a list")
        key = norm(m)
        if not key:
            continue
        merged = out.setdefault(key, [])
        merged.extend(norm(x) for x in follows if isinstance(x, str) and norm(x))
    return out


# ---------------------------------------------------------------- scoring


def build_index(follows: Dict[str, List[str]]) -> Dict[str, List[str]]:
    """followed handle -> list members who follow it (each member once)."""
    idx: Dict[str, set] = defaultdict(set)
    for member, followed in follows.items():
        for h in followed:
            if h != member:
                idx[h].add(member)
    return {h: sorted(ms) for h, ms in idx.items()}


def tier_for(count: int, size: int, min_count: int = MIN_COUNT) -> str:
    if count <= 0 or size <= 0:
        return "D"
    share = count / size
    if count >= min_count:
        for name, floor in TIERS:
            if share >= floor:
                return name
    return "C"


def _num(v) -> Optional[float]:
    if v is None:
        return None
    s = str(v).strip().replace(",", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def score_rows(rows: Iterable[dict], follows: Dict[str, List[str]],
               handle_col: str = "handle", min_count: int = MIN_COUNT,
               top_n: int = TOP_N, also_members: Iterable[str] = ()) -> List[dict]:
    """also_members: list accounts without follow data (hidden or not found); marked member, not scored."""
    size = len(follows)
    extra_members = set(also_members)
    idx = build_index(follows)
    # Members followed by more of the list come first in top_on_list.
    weight = {m: len(idx.get(m, [])) for m in follows}
    out = []
    for row in rows:
        r = dict(row)
        h = norm(r.get(handle_col, ""))
        ms = idx.get(h, [])
        is_member = h in follows or h in extra_members
        count = len(ms)
        r["on_list"] = count
        r["on_list_share"] = f"{count / size:.3f}" if size else "0.000"
        r["tier"] = "member" if is_member else tier_for(count, size, min_count)
        ranked = sorted(ms, key=lambda m: (-weight.get(m, 0), m))[:top_n]
        r["top_on_list"] = " ".join("@" + m for m in ranked)
        r["is_list_member"] = "yes" if is_member else ""
        views, likes = _num(r.get("views")), _num(r.get("likes"))
        vpl = views / likes if views is not None and likes else None
        r["views_per_like"] = f"{vpl:.1f}" if vpl is not None else ""
        r["reach_flag"] = "views per like above 100" if vpl is not None and vpl > VIEWS_PER_LIKE_VETO else ""
        out.append(r)
    order = {"S": 0, "A": 1, "B": 2, "C": 3, "D": 4, "member": 5}
    out.sort(key=lambda r: (order[r["tier"]], -r["on_list"], norm(r.get(handle_col, ""))))
    return out


def cmd_score(a) -> int:
    follows = load_follows(a.follows)
    size = len(follows)
    if size == 0:
        print("follow file has no list members", file=sys.stderr)
        return 2
    unavailable = load_unavailable(a.follows)
    if size < SMALL_LIST:
        print(f"note: only {size} list members with follow data; tiers are rough under {SMALL_LIST}", file=sys.stderr)
    with open(a.candidates, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or a.handle_col not in reader.fieldnames:
            print(f"{a.candidates}: needs a '{a.handle_col}' column", file=sys.stderr)
            return 2
        fields = list(reader.fieldnames)
        rows, seen, dupes = [], set(), 0
        for row in reader:
            h = norm(row.get(a.handle_col, ""))
            if h and h in seen:
                dupes += 1
                continue
            seen.add(h)
            rows.append(row)
    if dupes:
        print(f"dropped {dupes} duplicate candidate rows", file=sys.stderr)
    scored = score_rows(rows, follows, a.handle_col, a.min_count, also_members=unavailable)
    extra = ["on_list", "on_list_share", "tier", "top_on_list", "is_list_member", "views_per_like", "reach_flag"]
    fields += [c for c in extra if c not in fields]
    with open(a.out, "w", newline="", encoding="utf-8") as out:
        w = csv.DictWriter(out, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(scored)
    passed = sum(1 for r in scored if r["tier"] in ("S", "A", "B"))
    print(f"scored {len(scored)} candidates against {size} list members; {passed} at B or above", file=sys.stderr)
    return 0


# ---------------------------------------------------------------- fetching

Getter = Callable[[str], tuple]  # url -> (status, headers, body_bytes)


def _http_get(token: str) -> Getter:
    def get(url: str):
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": "list-reach/1"})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.status, dict(resp.headers), resp.read()
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers or {}), e.read()
        except (urllib.error.URLError, TimeoutError, OSError):
            return 503, {}, b""
    return get


def _body(raw: bytes) -> dict:
    try:
        v = json.loads(raw or b"{}")
        return v if isinstance(v, dict) else {}
    except ValueError:
        return {}


def _get_json(get: Getter, url: str, sleep: Callable[[float], None] = time.sleep,
              now: Callable[[], float] = time.time, max_waits: int = 5) -> Optional[dict]:
    """GET one X API v2 resource.

    200: the body. 404, or 403 for this one resource (a protected account): None.
    401, an access-level 403, a usage cap or a far-off rate reset: FetchStop.
    429 with a near reset and 5xx: wait and retry.
    """
    for attempt in range(max_waits + 1):
        status, headers, raw = get(url)
        body = _body(raw)
        if status == 200:
            return body
        if status == 401:
            raise FetchStop("X API says the token is not valid (401); check X_BEARER_TOKEN")
        if status == 403:
            if body.get("reason") or "client-forbidden" in str(body.get("type", "")):
                raise FetchStop("X API says this token's access level does not include this lookup (403)")
            return None
        if status == 404:
            return None
        if status == 429:
            hdr = {k.lower(): v for k, v in headers.items()}
            reset = _num(hdr.get("x-rate-limit-reset"))
            wait = max(5.0, (reset - now()) + 2) if reset else 60.0
            if wait > MAX_WAIT_S or "UsageCap" in json.dumps(body):
                raise FetchStop(f"rate limit or usage cap resets in {wait / 60:.0f} minutes; run fetch again then, it resumes")
            print(f"rate limited, waiting {wait:.0f}s", file=sys.stderr)
            sleep(wait)
            continue
        if status >= 500:
            sleep(min(60.0, 5.0 * (attempt + 1)))
            continue
        raise FetchStop(f"X API returned {status} for {url.split('?')[0]}")
    raise FetchStop("X API still failing after several retries; run fetch again later, it resumes")


def resolve_ids(get: Getter, handles: List[str], **kw) -> Dict[str, str]:
    ids: Dict[str, str] = {}
    for i in range(0, len(handles), 100):
        batch = handles[i:i + 100]
        url = f"{API}/users/by?" + urllib.parse.urlencode({"usernames": ",".join(batch)})
        data = _get_json(get, url, **kw)
        if data is None:
            raise FetchStop("X API refused the username lookup; check the token and its access level")
        for u in data.get("data", []):
            ids[norm(u.get("username", ""))] = u["id"]
    return ids


def following_of(get: Getter, user_id: str, max_pages: int, **kw) -> tuple:
    """(followed handles, capped?) or (None, False) when the list is hidden."""
    out: List[str] = []
    token = None
    for page in range(max_pages):
        q = {"max_results": 1000}
        if token:
            q["pagination_token"] = token
        data = _get_json(get, f"{API}/users/{user_id}/following?" + urllib.parse.urlencode(q), **kw)
        if data is not None and "data" not in data and data.get("errors"):
            data = None  # 200 with only errors: protected or suspended account
        if data is None:
            return (None, False) if page == 0 else (out, True)
        out += [norm(u.get("username", "")) for u in data.get("data", []) if u.get("username")]
        token = (data.get("meta") or {}).get("next_token")
        if not token:
            return out, False
    return out, True


def fetch(handles: List[str], out_path: str, get: Getter, max_pages: int = 5,
          retry_unavailable: bool = False, **kw) -> dict:
    """Fill the follow file for `handles`. Accounts no longer on the list are dropped from it."""
    state = {"members": {}, "capped": [], "unavailable": []}
    if os.path.exists(out_path):
        prev = _load_json(out_path)
        if not isinstance(prev, dict) or "members" not in prev:
            raise SystemExit(f"{out_path} is not a follow file written by fetch; choose a new --out")
        keep = set(handles)
        state["members"] = {norm(k): v for k, v in prev.get("members", {}).items() if norm(k) in keep}
        state["capped"] = [h for h in prev.get("capped", []) if h in state["members"]]
        state["unavailable"] = [] if retry_unavailable else [h for h in prev.get("unavailable", []) if h in keep]
    done = set(state["members"]) | set(state["unavailable"])
    todo = [h for h in handles if h not in done]
    ids = resolve_ids(get, todo, **kw) if todo else {}

    def save():
        tmp = out_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=1, sort_keys=True)
        os.replace(tmp, out_path)

    save()
    for h in todo:
        uid = ids.get(h)
        follows, capped = following_of(get, uid, max_pages, **kw) if uid else (None, False)
        if follows is None:
            state["unavailable"].append(h)
        else:
            state["members"][h] = follows
            if capped:
                state["capped"].append(h)
        save()
    return state


def cmd_fetch(a) -> int:
    token = os.environ.get("X_BEARER_TOKEN")
    if not token:
        print("set X_BEARER_TOKEN to your own X API bearer token", file=sys.stderr)
        return 2
    handles = read_list(a.list)
    if not handles:
        print(f"{a.list}: no handles", file=sys.stderr)
        return 2
    if a.max_pages < 1:
        print("--max-pages must be 1 or more", file=sys.stderr)
        return 2
    try:
        state = fetch(handles, a.out, _http_get(token), a.max_pages, a.retry_unavailable)
    except FetchStop as e:
        print(f"stopped: {e}", file=sys.stderr)
        return 3
    print(f"{len(state['members'])} accounts with follow data, {len(state['capped'])} capped at "
          f"{a.max_pages * 1000}, {len(state['unavailable'])} hidden, protected or not found; written to {a.out}",
          file=sys.stderr)
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="who each account on your list follows (X API v2)")
    f.add_argument("--list", required=True, help="your target list: one handle per line, kept out of git")
    f.add_argument("--out", required=True, help="follow file to write (JSON); rerun to resume")
    f.add_argument("--max-pages", type=int, default=5, help="pages of 1,000 follows per account (default 5)")
    f.add_argument("--retry-unavailable", action="store_true", help="try hidden or not-found accounts again")
    f.set_defaults(fn=cmd_fetch)
    s = sub.add_parser("score", help="add on-list reach columns to a candidates CSV")
    s.add_argument("--follows", required=True, help="follow file from fetch or another source")
    s.add_argument("--candidates", required=True, help="CSV with a handle column; views and likes columns optional")
    s.add_argument("--out", required=True, help="CSV to write; it names accounts on your list, keep it private")
    s.add_argument("--handle-col", default="handle")
    s.add_argument("--min-count", type=int, default=MIN_COUNT, help="list followers needed for B or above (default 3)")
    s.set_defaults(fn=cmd_score)
    a = p.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
