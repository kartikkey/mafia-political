# NETAGIRI iteration 13: mid-match LEAVE_ROOM (PLAYER_LEFT, host transfer, victory re-check, vote resolution, grace regression)
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from test_rejoin_kick import make_room, start, cleanup, me_in  # noqa: E402
from test_netagiri_socket import wait_for, run  # noqa: E402


def by_faction(cl, f):
    return [x for x in cl if x.faction == f]


# Gov leaves: others get PLAYER_LEFT, leaver gets nothing further, connected False, match continues; host leaves → transfer
def test_leave_midmatch_notice_host_transfer_and_deep_win():
    async def go():
        code, cl = await make_room(6, "TESTLv")
        try:
            await start(cl)
            gov, deep = by_faction(cl, "GOVERNMENT"), by_faction(cl, "DEEP_STATE")
            assert len(deep) == 2 and len(gov) == 4, [x.faction for x in cl]
            host = cl[0]
            # 1) a non-host gov leaves
            g = next(x for x in gov if x is not host)
            t0 = time.time()
            await g.sio.emit("LEAVE_ROOM", {})
            others = [x for x in cl if x is not g]
            assert await wait_for(lambda: all(any(e["playerId"] == g.pid for e in x.got("PLAYER_LEFT", t0)) for x in others), 4)
            await asyncio.sleep(0.8)
            st = others[0].state
            p = me_in(st, g.pid)
            assert p is not None and p["connected"] is False, p
            assert st["state"] == "PLAYING", st["state"]
            n_before = len(g.got("MATCH_STATE", t0 + 0.5))
            await asyncio.sleep(1.5)
            assert len(g.got("MATCH_STATE", t0 + 0.5)) == n_before, "leaver still receives MATCH_STATE"
            # 2) host leaves (whatever faction) → next connected human becomes host
            t1 = time.time()
            await host.sio.emit("LEAVE_ROOM", {})
            rest = [x for x in cl if x not in (g, host)]
            assert await wait_for(lambda: rest[0].state and not me_in(rest[0].state, host.pid)["connected"], 4)
            await asyncio.sleep(0.5)
            st = rest[0].state
            hosts = [p for p in st["players"] if p.get("isHost")]
            print("after host leave state", st["state"], "hosts", [(h["name"], h["connected"]) for h in hosts])
            assert len(hosts) == 1 and hosts[0]["id"] != host.pid and hosts[0]["connected"], hosts
            # remaining: if host was gov → 2 gov vs 2 deep → DEEP_STATE_WINS; if host was deep → 3 gov vs 1 deep → playing
            if host.faction == "GOVERNMENT":
                assert await wait_for(lambda: rest[0].got("GAME_OVER", t1), 4)
                assert rest[0].got("GAME_OVER", t1)[0]["result"] == "DEEP_STATE_WINS"
            else:
                assert st["state"] == "PLAYING", st["state"]
                # last deep leaves → GOVERNMENT_WINS
                last = next(x for x in deep if x is not host)
                t2 = time.time()
                await last.sio.emit("LEAVE_ROOM", {})
                rest = [x for x in rest if x is not last]
                assert await wait_for(lambda: rest[0].got("GAME_OVER", t2), 4)
                assert rest[0].got("GAME_OVER", t2)[0]["result"] == "GOVERNMENT_WINS"
            # results stats include leavers
            go_ev = rest[0].got("GAME_OVER", t1)[0]
            assert any(s["playerId"] == g.pid for s in go_ev["stats"]), "leaver missing from stats"
            # new host returns to lobby; leavers removed, new host shown
            new_host = next(x for x in rest if x.pid == hosts[0]["id"])
            t3 = time.time()
            r = await new_host.call("RETURN_TO_LOBBY", {})
            assert r["ok"], r
            assert await wait_for(lambda: rest[0].got("LOBBY_UPDATED", t3), 4)
            lob = rest[0].got("LOBBY_UPDATED", t3)[-1]
            print("lobby", lob.get("hostId"), [p.get("name") for p in lob["players"]])
            assert lob["hostId"] == new_host.pid
            ids = {p["id"] for p in lob["players"]}
            assert g.pid not in ids and host.pid not in ids
        finally:
            await cleanup(cl)
    run(go())


# Two gov leave → deep >= gov → DEEP_STATE_WINS (other humans see GAME_OVER)
def test_leave_triggers_deep_state_win():
    async def go():
        code, cl = await make_room(6, "TESTLd")
        try:
            await start(cl)
            gov = by_faction(cl, "GOVERNMENT")
            t0 = time.time()
            await gov[0].sio.emit("LEAVE_ROOM", {})
            await asyncio.sleep(0.6)
            assert cl[[i for i, x in enumerate(cl) if x is not gov[0]][0]].state["state"] == "PLAYING"
            await gov[1].sio.emit("LEAVE_ROOM", {})
            rest = [x for x in cl if x not in gov[:2]]
            assert await wait_for(lambda: all(x.got("GAME_OVER", t0) for x in rest), 4)
            assert rest[0].got("GAME_OVER", t0)[0]["result"] == "DEEP_STATE_WINS"
            assert not gov[1].got("GAME_OVER", t0), "leaver received GAME_OVER"
        finally:
            await cleanup(cl)
    run(go())


# During VOTING: all remaining voted, the last non-voter leaves → vote resolves immediately
def test_leave_during_voting_resolves():
    async def go():
        code, cl = await make_room(6, "TESTLvote")
        try:
            await start(cl)
            gov = by_faction(cl, "GOVERNMENT")
            r = None
            for _ in range(30):
                r = await gov[0].call("EMERGENCY_MEETING", wait=0.5)
                if r["ok"]:
                    break
                if not (r.get("reason") or "").startswith("Cooldown"):
                    break
                await asyncio.sleep(1.5)
            assert r and r["ok"], r
            assert await wait_for(lambda: cl[0].state["state"] == "VOTING", 50)
            leaver = gov[3]
            t0 = time.time()
            for x in cl:
                if x is leaver:
                    continue
                rr = await x.call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.05)
                assert rr["ok"], rr
            await asyncio.sleep(0.5)
            assert not cl[0].got("VOTE_RESULTS", t0), "resolved before leaver voted"
            t1 = time.time()
            await leaver.sio.emit("LEAVE_ROOM", {})
            assert await wait_for(lambda: cl[0].got("VOTE_RESULTS", t1), 2.5), "vote did not resolve after leave"
            print("resolved in", round(time.time() - t1, 2), "s", cl[0].got("VOTE_RESULTS", t1)[0])
        finally:
            await cleanup(cl)
    run(go())


# Regression: disconnect keeps seat (reconnecting) for 30s, then counts as left (PLAYER_LEFT)
def test_disconnect_grace_then_left():
    async def go():
        code, cl = await make_room(6, "TESTLg")
        try:
            await start(cl)
            x = by_faction(cl, "GOVERNMENT")[1]
            obs = next(c for c in cl if c is not x)
            t0 = time.time()
            await x.sio.disconnect()
            assert await wait_for(lambda: (me_in(obs.state, x.pid) or {}).get("reconnecting") is True, 5)
            assert not obs.got("PLAYER_LEFT", t0)
            await asyncio.sleep(25)
            assert not obs.got("PLAYER_LEFT", t0), "left before 30s"
            assert await wait_for(lambda: obs.got("PLAYER_LEFT", t0), 10)
            el = time.time() - t0
            print("PLAYER_LEFT after", round(el, 1))
            assert 28 <= el <= 34
            assert me_in(obs.state, x.pid)["connected"] is False
        finally:
            await cleanup(cl)
    run(go())
