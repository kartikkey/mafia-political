# NETAGIRI iteration 11: server-side 15s (+1.5s grace) task mini-game time limit via external URL
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, "/app/backend")
from test_netagiri_socket import C, wait_for, run  # noqa: E402
from game import shared as S  # noqa: E402
from game import puzzles as P  # noqa: E402


def test_task_time_limit():
    log = []

    def check(name, cond, note=""):
        log.append((name, bool(cond), note))
        print(("PASS " if cond else "FAIL ") + name + " " + str(note))

    async def go():
        cl = [C(f"TEST_Tmr{i}") for i in range(6)]
        for x in cl:
            await x.connect()
        try:
            check("constants", (P.TIMING["RESTORE_POWER"][1], S.TASK_TIME_GRACE_MS) == (15000, 3000))
            r = await cl[0].call("CREATE_ROOM", {"name": cl[0].name, "avatar": 0})
            code = r["data"]["roomCode"]
            cl[0].pid = r["data"]["playerId"]
            for x in cl[1:]:
                r = await x.call("JOIN_ROOM", {"roomCode": code, "name": x.name, "avatar": 1}, wait=0.05)
                x.pid = r["data"]["playerId"]
            await asyncio.sleep(0.5)
            r = await cl[0].call("START_GAME", wait=0)
            assert r["ok"], r
            assert await wait_for(lambda: cl[0].state and cl[0].state["state"] == "PLAYING", 12)
            for x in cl:
                me = next(p for p in x.state["players"] if p["id"] == x.pid)
                x.pos = dict(me["position"])
            gov = [x for x in cl if x.faction == "GOVERNMENT"]
            g = gov[0]
            st = next(t for t in g.state["tasks"] if t["taskId"] == "G5")
            await g.walk(st["position"])

            # Expired: open, wait > 18s (15s + 3s grace), correct answer -> rejected
            r = await g.call("TASK_OPENED", {"taskId": "G5"}, wait=0)
            check("open ok", r["ok"], r)
            pz = r["data"]["puzzle"]
            seq = {x["id"]: next(t["id"] for t in pz["targets"] if t["label"] == x["label"]) for x in pz["sources"]}
            tok = r["data"]["token"]
            await asyncio.sleep(18.4)
            r = await g.call("TASK_COMPLETED", {"taskId": "G5", "token": tok, "payload": seq}, wait=0)
            check("late completion rejected", r == {"ok": False, "reason": "Time's up — Try again"}, r)
            r2 = await g.call("TASK_COMPLETED", {"taskId": "G5", "token": tok, "payload": seq}, wait=0.25)
            check("open task cleared after timeout", r2.get("ok") is False and r2.get("reason") == "Open the task first", r2)
            check("no progress after timeout", not cl[5].got("TASK_PROGRESS"), cl[5].got("TASK_PROGRESS"))

            # Within limit (~14s, inside 15s) -> accepted
            r = await g.call("TASK_OPENED", {"taskId": "G5"}, wait=0.3)
            check("reopen ok", r["ok"], r)
            pz = r["data"]["puzzle"]
            seq = {x["id"]: next(t["id"] for t in pz["targets"] if t["label"] == x["label"]) for x in pz["sources"]}
            await asyncio.sleep(14.0)
            r = await g.call("TASK_COMPLETED", {"taskId": "G5", "token": r["data"]["token"], "payload": seq}, wait=0)
            check("completion within 15s accepted", r.get("ok") and r["data"]["kind"] == "GOV" and r["data"]["completedCount"] == 1, r)
            await wait_for(lambda: cl[5].got("TASK_PROGRESS"), 3)
            tp = cl[5].got("TASK_PROGRESS")
            check("TASK_PROGRESS broadcast", tp and tp[-1]["taskId"] == "G5", tp)
        finally:
            for x in cl:
                try:
                    await x.sio.emit("LEAVE_ROOM")
                except Exception:
                    pass
                await x.sio.disconnect()

    run(go())
    fails = [n for n, ok, _ in log if not ok]
    assert not fails, f"failed checks: {fails}"
