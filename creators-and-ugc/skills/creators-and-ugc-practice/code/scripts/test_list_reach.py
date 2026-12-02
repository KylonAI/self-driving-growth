"""Tests for list_reach.py. Every handle here is made up (.demo).

Run: python3 -m unittest discover -s creators-and-ugc/skills/creators-and-ugc-practice/code/scripts
"""

import csv
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import list_reach as lr  # noqa: E402


def demo_list(n):
    return [f"member{i:02d}.demo" for i in range(n)]


def follows_for(members, followers_of):
    """followers_of: {candidate: count}; the first `count` members follow it."""
    out = {m: [] for m in members}
    for cand, k in followers_of.items():
        for m in members[:k]:
            out[m].append(cand)
    return out


class Norm(unittest.TestCase):
    def test_forms(self):
        for raw in ["@Kenji.Audio.demo", "https://x.com/kenji.audio.demo", "https://twitter.com/Kenji.Audio.demo/status/1?s=2",
                    " kenji.audio.demo/ ", "https://www.x.com/kenji.audio.demo", "x.com/kenji.audio.demo",
                    "twitter.com/kenji.audio.demo", "https://mobile.twitter.com/kenji.audio.demo", "\ufeffkenji.audio.demo"]:
            self.assertEqual(lr.norm(raw), "kenji.audio.demo", raw)
        self.assertEqual(lr.norm(""), "")

    def test_read_list_dedupes_skips_comments_and_bad_lines(self):
        # list files hold X usernames, so these use the username form (no dots)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "list.txt")
            with open(path, "w", encoding="utf-8-sig") as f:
                f.write("# my list\n@a_demo\nA_demo\n\nb_demo  # note\nnot-a-handle\nx.com/c_demo\n")
            err = io.StringIO()
            with redirect_stderr(err):
                self.assertEqual(lr.read_list(path), ["a_demo", "b_demo", "c_demo"])
            self.assertIn("line 6", err.getvalue())
            self.assertNotIn("not-a-handle", err.getvalue())


class Tiers(unittest.TestCase):
    def test_thresholds_on_100(self):
        self.assertEqual(lr.tier_for(14, 100), "S")
        self.assertEqual(lr.tier_for(13, 100), "A")
        self.assertEqual(lr.tier_for(5, 100), "A")
        self.assertEqual(lr.tier_for(4, 100), "B")
        self.assertEqual(lr.tier_for(2, 100), "C")
        self.assertEqual(lr.tier_for(0, 100), "D")

    def test_min_count_on_small_list(self):
        # 2 of 10 is 20%, but fewer than 3 people is never above C.
        self.assertEqual(lr.tier_for(2, 10), "C")
        self.assertEqual(lr.tier_for(3, 10), "S")
        self.assertEqual(lr.tier_for(2, 10, min_count=2), "S")

    def test_empty(self):
        self.assertEqual(lr.tier_for(3, 0), "D")


class Score(unittest.TestCase):
    def setUp(self):
        self.members = demo_list(60)
        self.follows = follows_for(self.members, {"big.reach.demo": 2, "fit.creator.demo": 12, "mid.creator.demo": 4})
        # a list member followed by others: excluded from targets, ranked first in top_on_list
        for m in self.members[:9]:
            self.follows[m].append("member59.demo")
        self.follows["member59.demo"].append("member59.demo")  # self follow ignored

    def rows(self):
        return [
            {"handle": "@Big.Reach.demo", "followers": "5700000", "views": "90000", "likes": "300"},
            {"handle": "https://x.com/fit.creator.demo", "followers": "306000", "views": "40000", "likes": "800"},
            {"handle": "mid.creator.demo"},
            {"handle": "nobody.demo"},
            {"handle": "member59.demo"},
        ]

    def test_columns_and_order(self):
        out = lr.score_rows(self.rows(), self.follows)
        by = {lr.norm(r["handle"]): r for r in out}
        self.assertEqual(by["fit.creator.demo"]["on_list"], 12)
        self.assertEqual(by["fit.creator.demo"]["tier"], "S")  # 12/60 = 20%
        self.assertEqual(by["mid.creator.demo"]["tier"], "A")  # 4/60 = 6.7%
        self.assertEqual(by["big.reach.demo"]["tier"], "C")    # big but only 2 on the list
        self.assertEqual(by["nobody.demo"]["tier"], "D")
        self.assertEqual(by["member59.demo"]["tier"], "member")
        self.assertEqual(by["member59.demo"]["is_list_member"], "yes")
        self.assertEqual(by["member59.demo"]["on_list"], 9)
        self.assertEqual([lr.norm(r["handle"]) for r in out],
                         ["fit.creator.demo", "mid.creator.demo", "big.reach.demo", "nobody.demo", "member59.demo"])
        self.assertEqual(by["fit.creator.demo"]["on_list_share"], "0.200")

    def test_top_on_list_most_connected_first(self):
        out = lr.score_rows(self.rows(), self.follows)
        by = {lr.norm(r["handle"]): r for r in out}
        top = by["fit.creator.demo"]["top_on_list"].split()
        self.assertEqual(len(top), 5)
        self.assertTrue(all(t.startswith("@member") for t in top))
        # once member59 (followed by 9 list members) also follows the candidate, it ranks first
        follows = dict(self.follows)
        follows["member59.demo"] = follows["member59.demo"] + ["fit.creator.demo"]
        top2 = {lr.norm(r["handle"]): r for r in lr.score_rows(self.rows(), follows)}["fit.creator.demo"]["top_on_list"].split()
        self.assertEqual(top2[0], "@member59.demo")

    def test_views_per_like_flag(self):
        by = {lr.norm(r["handle"]): r for r in lr.score_rows(self.rows(), self.follows)}
        self.assertEqual(by["big.reach.demo"]["views_per_like"], "300.0")
        self.assertEqual(by["big.reach.demo"]["reach_flag"], "views per like above 100")
        self.assertEqual(by["fit.creator.demo"]["views_per_like"], "50.0")
        self.assertEqual(by["fit.creator.demo"]["reach_flag"], "")
        self.assertEqual(by["mid.creator.demo"]["views_per_like"], "")

    def test_zero_likes_no_crash(self):
        out = lr.score_rows([{"handle": "x.demo", "views": "100", "likes": "0"}], self.follows)
        self.assertEqual(out[0]["views_per_like"], "")

    def test_list_member_without_follow_data_is_member(self):
        out = lr.score_rows([{"handle": "hidden.member.demo"}], self.follows, also_members=["hidden.member.demo"])
        self.assertEqual(out[0]["tier"], "member")
        self.assertEqual(out[0]["is_list_member"], "yes")

    def test_cli_round_trip(self):
        d = self.tmp()
        fpath, cpath, opath = (os.path.join(d, n) for n in ("follows.json", "cands.csv", "out.csv"))
        with open(fpath, "w") as f:
            json.dump({"members": self.follows}, f)
        with open(cpath, "w", newline="", encoding="utf-8-sig") as f:  # Excel-style BOM
            w = csv.DictWriter(f, fieldnames=["handle", "followers", "views", "likes"])
            w.writeheader()
            w.writerows(self.rows())
            w.writerow({"handle": "@FIT.creator.demo"})  # duplicate
        err = io.StringIO()
        with redirect_stderr(err):
            rc = lr.main(["score", "--follows", fpath, "--candidates", cpath, "--out", opath])
        self.assertEqual(rc, 0)
        self.assertIn("2 at B or above", err.getvalue())
        self.assertIn("dropped 1 duplicate", err.getvalue())
        with open(opath) as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(rows[0]["tier"], "S")
        self.assertIn("followers", rows[0])

    def tmp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        return t.name

    def test_plain_follow_object_and_small_list_note(self):
        d = self.tmp()
        fpath, cpath, opath = os.path.join(d, "f.json"), os.path.join(d, "c.csv"), os.path.join(d, "o.csv")
        with open(fpath, "w") as f:
            json.dump({"@A.demo": ["x.demo", 7], "b.demo": ["X.demo"]}, f)  # non-string entries are skipped
        with open(cpath, "w") as f:
            f.write("handle\nx.demo\n")
        err = io.StringIO()
        with redirect_stderr(err):
            rc = lr.main(["score", "--follows", fpath, "--candidates", cpath, "--out", opath])
        self.assertEqual(rc, 0)
        self.assertIn("only 2 list members", err.getvalue())
        with open(opath) as f:
            self.assertIn("x.demo,2,1.000,C", f.read())

    def test_out_is_required(self):
        with redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                lr.main(["score", "--follows", "f.json", "--candidates", "c.csv"])

    def test_missing_handle_column(self):
        d = self.tmp()
        fpath, cpath = os.path.join(d, "f.json"), os.path.join(d, "c.csv")
        with open(fpath, "w") as f:
            json.dump({"a.demo": []}, f)
        with open(cpath, "w") as f:
            f.write("name\nx.demo\n")
        with redirect_stderr(io.StringIO()):
            self.assertEqual(lr.main(["score", "--follows", fpath, "--candidates", cpath, "--out", os.path.join(d, "o.csv")]), 2)


class FakeX:
    """Stands in for the X API: users, follow lists, one 429, one hidden account."""

    def __init__(self):
        self.users = {"a.demo": "1", "b.demo": "2", "hidden.demo": "3", "protected.demo": "4"}
        self.mode = "ok"
        self.follows = {"1": [f"f{i}.demo" for i in range(2500)], "2": ["fit.creator.demo"]}
        self.calls = []
        self.limited_once = False

    def __call__(self, url):
        self.calls.append(url)
        from urllib.parse import urlparse, parse_qs
        u = urlparse(url)
        q = parse_qs(u.query)
        if self.mode == "bad_token":
            return 401, {}, b'{"title":"Unauthorized"}'
        if self.mode == "tier":
            return 403, {}, json.dumps({"title": "Client Forbidden", "reason": "client-not-enrolled",
                                        "type": "https://api.x.com/2/problems/client-forbidden"}).encode()
        if u.path.endswith("/users/by"):
            names = q["usernames"][0].split(",")
            return 200, {}, json.dumps({"data": [{"id": self.users[n], "username": n.upper()} for n in names if n in self.users]}).encode()
        uid = u.path.split("/")[-2]
        if uid == "3":
            return 403, {}, b"{}"
        if uid == "4":
            return 200, {}, json.dumps({"errors": [{"title": "Authorization Error"}]}).encode()
        if uid == "2" and not self.limited_once:
            self.limited_once = True
            return 429, {"x-rate-limit-reset": "1030"}, b"{}"
        start = int(q.get("pagination_token", ["0"])[0])
        allf = self.follows[uid]
        page = allf[start:start + 1000]
        meta = {"next_token": str(start + 1000)} if start + 1000 < len(allf) else {}
        return 200, {}, json.dumps({"data": [{"username": h} for h in page], "meta": meta}).encode()


class Fetch(unittest.TestCase):
    def tmp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        return t.name

    def test_fetch_resume_capped_hidden_protected_and_rate_limit(self):
        out = os.path.join(self.tmp(), "follows.json")
        api, slept = FakeX(), []
        handles = ["a.demo", "b.demo", "hidden.demo", "protected.demo", "missing.demo"]
        with redirect_stderr(io.StringIO()):
            st = lr.fetch(handles, out, api, max_pages=2, sleep=slept.append, now=lambda: 1000.0)
        self.assertEqual(len(st["members"]["a.demo"]), 2000)
        self.assertEqual(st["capped"], ["a.demo"])
        self.assertEqual(st["members"]["b.demo"], ["fit.creator.demo"])
        self.assertEqual(sorted(st["unavailable"]), ["hidden.demo", "missing.demo", "protected.demo"])
        self.assertEqual(slept, [32.0])
        # rerun does no work for accounts already done; accounts removed from the list are dropped
        api2 = FakeX()
        with redirect_stderr(io.StringIO()):
            st2 = lr.fetch(["a.demo", "hidden.demo", "c.demo"], out, api2, max_pages=2)
        self.assertEqual(len(api2.calls), 1)  # only resolving c.demo
        self.assertEqual(sorted(st2["members"]), ["a.demo"])
        self.assertEqual(st2["unavailable"], ["hidden.demo", "c.demo"])
        with open(out) as f:
            self.assertNotIn("b.demo", json.load(f)["members"])

    def test_bad_token_and_access_level_stop_without_marking_anyone(self):
        out = os.path.join(self.tmp(), "follows.json")
        for mode in ("bad_token", "tier"):
            api = FakeX()
            api.mode = mode
            with redirect_stderr(io.StringIO()):
                with self.assertRaises(lr.FetchStop):
                    lr.fetch(["a.demo", "b.demo"], out, api, max_pages=2)
            if os.path.exists(out):
                with open(out) as f:
                    self.assertEqual(json.load(f)["unavailable"], [])
        # with a good token the same file fills in
        with redirect_stderr(io.StringIO()):
            st = lr.fetch(["a.demo", "b.demo"], out, FakeX(), max_pages=1, sleep=lambda s: None, now=lambda: 1000.0)
        self.assertEqual(sorted(st["members"]), ["a.demo", "b.demo"])

    def test_far_rate_reset_stops(self):
        api = FakeX()
        api.users = {"b.demo": "2"}
        out = os.path.join(self.tmp(), "follows.json")
        with redirect_stderr(io.StringIO()):
            with self.assertRaises(lr.FetchStop):
                lr.fetch(["b.demo"], out, api, max_pages=1, sleep=lambda s: None, now=lambda: 0.0)

    def test_retry_unavailable(self):
        out = os.path.join(self.tmp(), "follows.json")
        with redirect_stderr(io.StringIO()):
            lr.fetch(["hidden.demo"], out, FakeX(), max_pages=1)
            api = FakeX()
            api.follows["3"] = ["x.demo"]
            api.users["hidden.demo"] = "3b"  # now visible under a stub id
            api.follows["3b"] = ["x.demo"]
            self.assertEqual(lr.fetch(["hidden.demo"], out, api, max_pages=1)["members"], {})
            st = lr.fetch(["hidden.demo"], out, api, max_pages=1, retry_unavailable=True)
        self.assertEqual(st["members"], {"hidden.demo": ["x.demo"]})

    def test_fetch_cli_checks(self):
        old = os.environ.pop("X_BEARER_TOKEN", None)
        self.addCleanup(lambda: old is not None and os.environ.__setitem__("X_BEARER_TOKEN", old))
        with redirect_stderr(io.StringIO()):
            self.assertEqual(lr.main(["fetch", "--list", "nope.txt", "--out", "x.json"]), 2)


if __name__ == "__main__":
    unittest.main()
