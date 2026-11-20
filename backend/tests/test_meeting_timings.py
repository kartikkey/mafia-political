# NETAGIRI iteration 11: emergency meeting phase timings (transition 3s, discussion 30s, voting 10s, results 6s) via external URL
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, "/app/backend")
from test_netagiri_socket import C, wait_for, run  # noqa: E402
from game import shared as S  # noqa: E402


def test_meeting_timings_30_10():
    assert (S.DISCUSSION_MS, S.VOTING_MS) == (30_000, 10_000)
    out = {}

    async def go():
        cl = [C(f"TEST_Mtg{i}") for i in range(6)]
        for x in cl:
            await x.connect()
        try:
            r = await cl[0].call("CREATE_ROOM", {"name": cl[0].name, "avatar": 0})
            code = r["data"]["roomCode"]
            cl[0].pid = r["data"]["playerId"]
            for x in cl[1:]:
                r = await x.call("JOIN_ROOM", {"roomCode": code, "name": x.name, "avatar": 1}, wait=0.05)
                x.pid = r["data"]["playerId"]
            await asyncio.sleep(0.5)
            assert (await cl[0].call("START_GAME", wait=0))["ok"]
            assert await wait_for(lambda: cl[0].state and cl[0].state["state"] == "PLAYING", 12)
            t0 = time.time()
            r = await cl[1].call("EMERGENCY_MEETING", wait=0)
            assert r["ok"], r
            assert await wait_for(lambda: cl[2].state["state"] == "PLAYING" and time.time() - t0 > 5, 60)
            seen = []
            for t, ev, d in cl[2].events:
                if t >= t0 and ev == "MATCH_STATE" and (not seen or seen[-1][1] != d["state"]):
                    seen.append((t, d["state"]))
            out["seen"] = [(round(t - t0, 2), s) for t, s in seen]
        finally:
            for x in cl:
                try:
                    await x.sio.emit("LEAVE_ROOM")
                except Exception:
                    pass
                await x.sio.disconnect()

    run(go())
    seen = out["seen"]
    print(seen)
    ts = {s: t for t, s in reversed(seen)}
    assert abs((ts["VOTING"] - ts["DISCUSSION"]) - 30) <= 1.0, seen
    assert abs((ts["VOTE_RESULTS"] - ts["VOTING"]) - 10) <= 1.0, seen
    assert abs((ts["PLAYING"] - ts["VOTE_RESULTS"]) - 6) <= 1.0, seen
