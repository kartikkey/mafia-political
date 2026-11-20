# NETAGIRI iteration 8/11: "Calmer pace" (meeting 30s discussion / 10s voting since iter 11) server timings (phases, cooldowns, move speed) via external URL
import asyncio
import os
import math
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, "/app/backend")
from test_netagiri_socket import C, wait_for, run  # noqa: E402
from game import shared as S  # noqa: E402


def approx(v, target, tol):
    return abs(v - target) <= tol


def test_calmer_pace_timings():
    log = []

    def check(name, cond, note=""):
        log.append((name, bool(cond), note))
        print(("PASS " if cond else "FAIL ") + name + " " + str(note))

    def first_state_time(x, state, since=0):
        for t, ev, d in x.events:
            if t >= since and ev == "MATCH_STATE" and d and d.get("state") == state:
                return t
        return None

    async def go():
        cl = [C(f"TEST_Pace{i}") for i in range(6)]
        for x in cl:
            await x.connect()
        try:
            # constants
            check("constants", (S.MOVE_SPEED, S.ELIMINATION_COOLDOWN_MS, S.INITIAL_ELIMINATION_COOLDOWN_MS, S.SABOTAGE_COOLDOWN_MS,
                                S.POWER_CUT_DURATION_MS, S.DOCUMENT_LEAK_DURATION_MS, S.EMERGENCY_MEETING_COOLDOWN_MS, S.ROLE_REVEAL_MS,
                                S.MEETING_TRANSITION_MS, S.DISCUSSION_MS, S.VOTING_MS, S.VOTE_RESULTS_MS)
                  == (180, 35000, 18000, 45000, 18000, 25000, 75000, 6000, 3000, 30000, 10000, 6000))
            r = await cl[0].call("CREATE_ROOM", {"name": cl[0].name, "avatar": 0})
            code = r["data"]["roomCode"]
            cl[0].pid = r["data"]["playerId"]
            for x in cl[1:]:
                r = await x.call("JOIN_ROOM", {"roomCode": code, "name": x.name, "avatar": 1}, wait=0.05)
                x.pid = r["data"]["playerId"]
            await asyncio.sleep(0.5)
            r = await cl[0].call("START_GAME", wait=0)
            assert r["ok"], r
            assert await wait_for(lambda: cl[0].got("GAME_STARTED"), 4)
            t_gs = next(t for t, ev, _ in cl[0].events if ev == "GAME_STARTED")
            assert await wait_for(lambda: cl[0].state and cl[0].state["state"] == "PLAYING", 10)
            t_play = first_state_time(cl[0], "PLAYING")
            check("GAME_STARTED->PLAYING ~6s", t_play and approx(t_play - t_gs, 6.0, 0.8), t_play and round(t_play - t_gs, 2))
            deep = [x for x in cl if x.faction == "DEEP_STATE"]
            gov = [x for x in cl if x.faction == "GOVERNMENT"]
            await wait_for(lambda: deep[0].got("COOLDOWN"), 3)
            cd = deep[0].got("COOLDOWN")[-1]
            check("initial elim cooldown ~18s", approx(cd["eliminationReadyAt"] / 1000 - t_play, 18.0, 1.0), round(cd["eliminationReadyAt"] / 1000 - t_play, 2))
            for x in cl:
                me = next(p for p in x.state["players"] if p["id"] == x.pid)
                x.pos = dict(me["position"])

            # Move-speed enforcement: 180 u/s + 8 slack. Wait 0.5s then jump 120 units (max ~98) -> reject; 60 -> accept
            g0 = gov[0]
            start = dict(g0.pos)
            # find a walkable horizontal target
            def walkable_offset(d):
                for sx in (1, -1):
                    for axis in ("x", "y"):
                        q = dict(start)
                        q[axis] += sx * d
                        if S.is_walkable(q):
                            return q
                return None
            await asyncio.sleep(0.5)
            near = walkable_offset(40)
            t0 = time.time()
            await g0.sio.emit("PLAYER_MOVED", {"position": near, "facing": "right"})
            await asyncio.sleep(0.5)
            obs = [m for m in cl[0 if cl[0] is not g0 else 1].got("PLAYER_MOVED", t0) if m["playerId"] == g0.pid]
            check("move 40u after 0.5s accepted", obs and obs[-1]["position"] == near and not g0.got("PLAYER_MOVED", t0), obs)
            g0.pos = dict(near)
            # now last_move_at is fresh: 120u within ~0.5s (max 180*0.5+8=98) must be rejected
            start = dict(near)
            far = walkable_offset(120)
            if far:
                t0 = time.time()
                await g0.sio.emit("PLAYER_MOVED", {"position": far, "facing": "right"})
                await asyncio.sleep(0.5)
                sb = g0.got("PLAYER_MOVED", t0)
                check("move too fast (120u in ~0.5s) rejected", sb and sb[-1]["position"] == start, sb)
            # 60u after ~0.5s (<= 98) accepted
            await asyncio.sleep(0.05)
            ok62 = walkable_offset(60)
            if ok62:
                t0 = time.time()
                await g0.sio.emit("PLAYER_MOVED", {"position": ok62, "facing": "right"})
                await asyncio.sleep(0.4)
                check("move 60u after ~1s accepted (within 180u/s+8)", not g0.got("PLAYER_MOVED", t0), g0.got("PLAYER_MOVED", t0))
                if not g0.got("PLAYER_MOVED", t0):
                    g0.pos = dict(ok62)

            # Sabotage cooldown 45s: deep[0] leaks nearest station
            dA = deep[0]
            st = min(dA.state["tasks"], key=lambda t: math.hypot(t["position"]["x"] - dA.pos["x"], t["position"]["y"] - dA.pos["y"]))
            await dA.walk(st["position"])
            t0 = time.time()
            r = await dA.call("SABOTAGE_REQUEST", {"type": "DOCUMENT_LEAK", "targetTaskId": st["taskId"]}, wait=0)
            check("leak ok", r["ok"], r)
            await asyncio.sleep(0.5)
            sab = cl[5].state["sabotage"]
            check("leak duration ~25s", sab.get("leakEndsAt") and approx(sab["leakEndsAt"] / 1000 - t0, 25, 1.2), sab)
            cds = dA.got("COOLDOWN", t0)
            check("sabotage cooldown ~45s", cds and approx(cds[-1]["sabotageReadyAt"] / 1000 - t0, 45, 1.2), cds and cds[-1])

            # Elimination after initial cooldown -> +35s
            victim = gov[3]
            await dA.walk(victim.pos)
            ready = cd["eliminationReadyAt"] / 1000
            if time.time() < ready - 1.5:
                r = await dA.call("PLAYER_ELIMINATE_REQUEST", {"targetId": victim.pid}, wait=0)
                check("initial cooldown enforced", (r.get("reason") or "").startswith("Cooldown:"), r)
            await asyncio.sleep(max(0, ready - time.time() + 0.3))
            t0 = time.time()
            r = await dA.call("PLAYER_ELIMINATE_REQUEST", {"targetId": victim.pid}, wait=0)
            check("kill ok", r["ok"], r)
            await wait_for(lambda: dA.got("COOLDOWN", t0), 3)
            c2 = dA.got("COOLDOWN", t0)
            check("post-kill cooldown ~35s", c2 and approx(c2[-1]["eliminationReadyAt"] / 1000 - t0, 35, 1.2), c2 and c2[-1])

            # Emergency meeting phases
            caller = gov[0]
            t0 = time.time()
            r = await caller.call("EMERGENCY_MEETING", wait=0)
            check("emergency ok", r["ok"], r)
            obs = cl[1]
            assert await wait_for(lambda: first_state_time(obs, "DISCUSSION", t0), 6)
            t_tr = first_state_time(obs, "MEETING_TRANSITION", t0)
            t_di = first_state_time(obs, "DISCUSSION", t0)
            check("MEETING_TRANSITION ~3s", t_tr and approx(t_di - t_tr, 3, 0.6), t_tr and round(t_di - t_tr, 2))
            assert await wait_for(lambda: first_state_time(obs, "VOTING", t0), 40)
            t_vo = first_state_time(obs, "VOTING", t0)
            check("DISCUSSION ~30s", approx(t_vo - t_di, 30, 1.0), round(t_vo - t_di, 2))
            assert await wait_for(lambda: first_state_time(obs, "VOTE_RESULTS", t0), 16)
            t_vr = first_state_time(obs, "VOTE_RESULTS", t0)
            check("VOTING ~10s (nobody votes)", approx(t_vr - t_vo, 10, 1.0), round(t_vr - t_vo, 2))
            assert await wait_for(lambda: first_state_time(obs, "PLAYING", t_vr), 10)
            t_pl = first_state_time(obs, "PLAYING", t_vr)
            check("VOTE_RESULTS ~6s", approx(t_pl - t_vr, 6, 0.8), round(t_pl - t_vr, 2))
            await asyncio.sleep(0.3)
            em = obs.state["emergencyAvailableAt"] / 1000
            check("emergency cooldown ~75s after meeting", approx(em - t_pl, 75, 1.2), round(em - t_pl, 2))
            r = await caller.call("EMERGENCY_MEETING", wait=0)
            check("emergency rejected on cooldown", (r.get("reason") or "").startswith("Cooldown:"), r)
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
