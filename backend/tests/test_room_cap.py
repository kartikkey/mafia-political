# NETAGIRI iteration 10: MAX_PLAYERS_PER_ROOM=6 cap — full room reject, race for last slot, leave frees slot, bots yield seat, start with 6
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from test_netagiri_socket import C, wait_for, run  # noqa: E402

FULL = "Room is full (6/6 players)"


def lobby(c):
    ups = c.got("LOBBY_UPDATED")
    return ups[-1] if ups else None


async def room(n, prefix):
    cl = [C(f"{prefix}{i}") for i in range(n)]
    for c in cl:
        await c.connect()
    r = await cl[0].call("CREATE_ROOM", {"name": f"{prefix}0", "avatar": 0})
    assert r["ok"], r
    code = r["data"]["roomCode"]
    cl[0].pid = r["data"]["playerId"]
    for i, c in enumerate(cl[1:], 1):
        r = await c.call("JOIN_ROOM", {"roomCode": code, "name": f"{prefix}{i}", "avatar": i % 8}, wait=0.05)
        assert r["ok"], (i, r)
        c.pid = r["data"]["playerId"]
    return code, cl


async def cleanup(cl):
    for x in cl:
        try:
            if x.sio.connected:
                await x.call("LEAVE_ROOM", {}, wait=0)
                await x.sio.disconnect()
        except Exception:
            pass


# 6 humans OK, 7th rejected, maxPlayers==6
def test_seventh_rejected():
    async def go():
        code, cl = await room(6, "TCapA")
        x = C("TCapAx")
        try:
            assert await wait_for(lambda: lobby(cl[0]) and len(lobby(cl[0])["players"]) == 6, 4), lobby(cl[0])
            assert lobby(cl[0])["maxPlayers"] == 6
            await x.connect()
            r = await x.call("JOIN_ROOM", {"roomCode": code, "name": "TCapAx", "avatar": 1})
            assert r == {"ok": False, "reason": FULL}, r
            await asyncio.sleep(0.4)
            assert len(lobby(cl[0])["players"]) == 6
        finally:
            await cleanup(cl + [x])
    run(go())


# Race: two concurrent joins for the last slot -> exactly one wins
def test_race_last_slot():
    async def go():
        code, cl = await room(5, "TCapR")
        a, b = C("TCapRa"), C("TCapRb")
        try:
            await a.connect(); await b.connect()
            ra, rb = await asyncio.gather(
                a.sio.call("JOIN_ROOM", {"roomCode": code, "name": "TCapRa", "avatar": 1}, timeout=6),
                b.sio.call("JOIN_ROOM", {"roomCode": code, "name": "TCapRb", "avatar": 2}, timeout=6))
            oks = [r for r in (ra, rb) if r.get("ok")]
            fails = [r for r in (ra, rb) if not r.get("ok")]
            assert len(oks) == 1 and fails == [{"ok": False, "reason": FULL}], (ra, rb)
            await asyncio.sleep(0.5)
            assert len(lobby(cl[0])["players"]) == 6
        finally:
            await cleanup(cl + [a, b])
    run(go())


# Leave (LEAVE_ROOM) and disconnect both free a slot
def test_leave_frees_slot():
    async def go():
        code, cl = await room(6, "TCapL")
        extra = []
        try:
            r = await cl[5].call("LEAVE_ROOM", {})
            assert await wait_for(lambda: len(lobby(cl[0])["players"]) == 5, 4)
            n = C("TCapLn"); extra.append(n); await n.connect()
            r = await n.call("JOIN_ROOM", {"roomCode": code, "name": "TCapLn", "avatar": 1})
            assert r["ok"], r
            # disconnect path
            await cl[4].sio.disconnect()
            assert await wait_for(lambda: len(lobby(cl[0])["players"]) == 5, 4)
            m = C("TCapLm"); extra.append(m); await m.connect()
            r = await m.call("JOIN_ROOM", {"roomCode": code, "name": "TCapLm", "avatar": 2})
            assert r["ok"], r
            q = C("TCapLq"); extra.append(q); await q.connect()
            r = await q.call("JOIN_ROOM", {"roomCode": code, "name": "TCapLq", "avatar": 3})
            assert r == {"ok": False, "reason": FULL}, r
        finally:
            await cleanup(cl + extra)
    run(go())


# Host + 5 bots: humans replace bots one by one; full once all 6 are human
def test_bots_yield_seats():
    async def go():
        code, cl = await room(1, "TCapB")
        h = cl[0]
        extra = []
        try:
            r = await h.call("ADD_BOTS", {})
            assert r["ok"], r
            assert await wait_for(lambda: lobby(h) and len(lobby(h)["players"]) == 6, 4), lobby(h)
            for i in range(5):
                n = C(f"TCapBh{i}"); extra.append(n); await n.connect()
                r = await n.call("JOIN_ROOM", {"roomCode": code, "name": f"TCapBh{i}", "avatar": i}, wait=0.1)
                assert r["ok"], (i, r)
                await asyncio.sleep(0.4)
                ps = lobby(h)["players"]
                assert len(ps) == 6, (i, len(ps))
                assert sum(1 for p in ps if p.get("isBot")) == 4 - i, ps
            n = C("TCapBx"); extra.append(n); await n.connect()
            r = await n.call("JOIN_ROOM", {"roomCode": code, "name": "TCapBx", "avatar": 1})
            assert r == {"ok": False, "reason": FULL}, r
        finally:
            await cleanup(cl + extra)
    run(go())


# Regression: START_GAME with 6 humans works
def test_start_with_six():
    async def go():
        code, cl = await room(6, "TCapS")
        try:
            r = await cl[0].call("START_GAME", {})
            assert r["ok"], r
            assert await wait_for(lambda: all(x.faction for x in cl), 5)
            assert await wait_for(lambda: all(x.state and x.state["state"] == "PLAYING" for x in cl), 8)
            x = C("TCapSx"); cl.append(x); await x.connect()
            r = await x.call("JOIN_ROOM", {"roomCode": code, "name": "TCapSx", "avatar": 1})
            assert r["ok"] is False and r["reason"] == "Match already in progress", r
        finally:
            await cleanup(cl)
    run(go())
