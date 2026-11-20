# NETAGIRI iteration 14: leaving during VOTING drops the leaver's own vote and votes cast for them
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from test_rejoin_kick import make_room, start, cleanup, me_in  # noqa: E402
from test_netagiri_socket import wait_for, run  # noqa: E402


async def to_voting(cl):
    gov = [x for x in cl if x.faction == "GOVERNMENT"]
    r = None
    for _ in range(30):
        r = await gov[0].call("EMERGENCY_MEETING", wait=0.5)
        if r["ok"] or not (r.get("reason") or "").startswith("Cooldown"):
            break
        await asyncio.sleep(1.5)
    assert r and r["ok"], r
    assert await wait_for(lambda: cl[0].state["state"] == "VOTING", 50)


# Majority votes for L, then L leaves: L not ejected, tally has no L, L's own vote (for X) not counted
def test_leaver_not_ejected_and_own_vote_dropped():
    async def go():
        code, cl = await make_room(6, "TESTLvv")
        try:
            await start(cl)
            await to_voting(cl)
            L, X = cl[1], cl[2]
            rest = [x for x in cl if x not in (L, X)]
            rr = await L.call("VOTE_SUBMITTED", {"choice": X.pid}, wait=0.05)
            assert rr["ok"], rr
            for v in rest[:3]:
                rr = await v.call("VOTE_SUBMITTED", {"choice": L.pid}, wait=0.05)
                assert rr["ok"], rr
            t1 = time.time()
            await L.sio.emit("LEAVE_ROOM", {})
            obs = rest[0]
            # voters for L lost their vote → server accepts a re-vote
            await asyncio.sleep(0.5)
            rv = await rest[0].call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.05)
            print("re-vote after target left:", rv)
            rl = await rest[1].call("VOTE_SUBMITTED", {"choice": L.pid}, wait=0.05)
            print("vote for leaver:", rl)
            assert not rl["ok"], "vote for a left player accepted"
            assert await wait_for(lambda: obs.got("VOTE_RESULTS", t1), 14)
            res = obs.got("VOTE_RESULTS", t1)[0]
            print("VOTE_RESULTS", res, "after", round(time.time() - t1, 1), "s")
            assert res["ejectedPlayerId"] != L.pid
            assert L.pid not in res["counts"], res["counts"]
            assert res["counts"].get(X.pid, 0) == 0, "leaver's own vote still counted"
            assert res["ejectedPlayerId"] is None
        finally:
            await cleanup(cl)
    run(go())
