# NETAGIRI iteration 15: votes for a player who leaves during VOTING become SKIP (voter stays voted)
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from test_rejoin_kick import make_room, start, cleanup  # noqa: E402
from test_netagiri_socket import wait_for, run  # noqa: E402
from test_leave_votes import to_voting  # noqa: E402


# A votes B, B leaves → A's vote = SKIP, re-vote rejected, B's own vote dropped, results once all remaining voted
def test_vote_for_leaver_becomes_skip():
    async def go():
        code, cl = await make_room(6, "TESTLvs")
        try:
            await start(cl)
            await to_voting(cl)
            A, B, X = cl[0], cl[1], cl[2]
            rest = [x for x in cl if x not in (A, B)]
            assert (await A.call("VOTE_SUBMITTED", {"choice": B.pid}, wait=0.05))["ok"]
            assert (await B.call("VOTE_SUBMITTED", {"choice": X.pid}, wait=0.05))["ok"]
            await B.sio.emit("LEAVE_ROOM", {})
            await asyncio.sleep(0.6)
            rv = await A.call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.05)
            print("A re-vote:", rv)
            assert not rv["ok"] and "already" in (rv.get("reason") or "").lower(), rv
            # remaining 4 vote for X? no: vote SKIP except the last one for someone else
            for v in rest[:-1]:
                r = await v.call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.05)
                assert r["ok"], r
            t1 = time.time()
            r = await rest[-1].call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.0)
            assert r["ok"], r
            assert await wait_for(lambda: A.got("VOTE_RESULTS", t1 - 0.5), 3), "VOTE_RESULTS not immediate"
            res = A.got("VOTE_RESULTS", t1 - 0.5)[0]
            print("VOTE_RESULTS", res, "after", round(time.time() - t1, 2), "s")
            assert res["ejectedPlayerId"] is None
            assert B.pid not in res["counts"]
            assert res["counts"].get(X.pid, 0) == 0, "leaver's own vote counted"
            assert res["counts"].get("SKIP") == 5, res["counts"]  # A's converted vote + 4 skips
        finally:
            await cleanup(cl)
    run(go())


# All others already voted (some for L); L leaves → VOTE_RESULTS fires immediately, L never ejected
def test_leave_completes_voting_immediately():
    async def go():
        code, cl = await make_room(6, "TESTLvi")
        try:
            await start(cl)
            await to_voting(cl)
            L = cl[1]
            others = [x for x in cl if x is not L]
            for i, v in enumerate(others):
                choice = L.pid if i < 4 else "SKIP"
                r = await v.call("VOTE_SUBMITTED", {"choice": choice}, wait=0.05)
                assert r["ok"], r
            t1 = time.time()
            await L.sio.emit("LEAVE_ROOM", {})
            obs = others[0]
            assert await wait_for(lambda: obs.got("VOTE_RESULTS", t1), 3), "VOTE_RESULTS not immediate"
            res = obs.got("VOTE_RESULTS", t1)[0]
            dt = time.time() - t1
            print("VOTE_RESULTS", res, "after", round(dt, 2), "s")
            assert res["ejectedPlayerId"] is None
            assert L.pid not in res["counts"]
            assert res["counts"].get("SKIP") == 5, res["counts"]
        finally:
            await cleanup(cl)
    run(go())
