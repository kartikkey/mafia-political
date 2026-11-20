# NETAGIRI task-system rework over Socket.IO (external URL): protocol, validation, Deep State privacy,
# meeting/death clearing, rejoin, last-unit race, Government victory at 15/15.
import asyncio
import json
import sys
import time

sys.path.insert(0, "/app/backend")
sys.path.insert(0, "/app/backend/tests")
from game import puzzles as P  # noqa: E402
from game import shared as S  # noqa: E402
from test_netagiri_socket import C, run, wait_for  # noqa: E402

POS = {t[0]: S.tile_center(*t[4]) for t in S.GOV_TASKS}
DEEP_LABELS = [d[1] for d in S.DEEP_TASKS]
HINT = {h: lab for _, lab, h in P.STAMPS}


def solve(pz):
    """(payload, seconds to wait after open) derived only from what the client sees."""
    t = pz["type"]
    if t == "RESTORE_POWER":
        return {s["id"]: next(x["id"] for x in pz["targets"] if x["label"] == s["label"]) for s in pz["sources"]}, 1.15
    if t == "FILE_SORT":
        return {d["id"]: next(f for f, titles in P.DOC_POOL.items() if d["title"] in titles) for d in pz["docs"]}, 1.15
    if t == "MANIFESTO_STAMP":
        return {b["id"]: next(s["id"] for s in pz["stamps"] if s["label"] == HINT[b["hint"]]) for b in pz["boxes"]}, 1.15
    if t == "ALLIANCE_JODO":
        return {"path": P.ALLIANCE_SOLUTIONS[pz["layoutId"]]}, 1.7
    cfg, key = (P.JUMLA, "caughtSpawnIds") if t == "JUMLA_CATCHER" else (P.MIC, "tappedSpawnIds")
    good = [i for i in P.schedule(pz["seed"], cfg) if i["good"]][: cfg["target"]]
    return {key: [i["id"] for i in good]}, max(2.2, good[-1]["tMs"] / 1000 + 0.4)


def units(x):
    tp = x.got("TASK_PROGRESS")
    return max([m["completedUnits"] for m in tp] + [x.state["completedUnits"]])


def resync(cl):
    for x in cl:
        me = next(p for p in x.state["players"] if p["id"] == x.pid)
        x.pos = dict(me["position"])


async def do_task(x, tid, log=None):
    """Walk, open, solve, submit. Returns (open_ack, complete_ack)."""
    await x.walk(POS[tid])
    o = await x.call("TASK_OPENED", {"taskId": tid})
    if not o.get("ok"):
        return o, None
    pay, wait = solve(o["data"]["puzzle"])
    await asyncio.sleep(wait)
    r = await x.call("TASK_COMPLETED", {"taskId": tid, "token": o["data"]["token"], "payload": pay}, wait=0)
    return o, r


def test_task_system_full():
    log = []

    def check(name, cond, note=""):
        log.append((name, bool(cond), note))
        print(("PASS " if cond else "FAIL ") + name + " " + str(note)[:300])

    async def go():
        cl = [C(f"TEST_T{i}") for i in range(6)]
        for x in cl:
            await x.connect()
        tokens = {}
        extra = []
        try:
            r = await cl[0].call("CREATE_ROOM", {"name": cl[0].name, "avatar": 0})
            code = r["data"]["roomCode"]
            cl[0].pid = r["data"]["playerId"]
            tokens[cl[0].pid] = r["data"].get("rejoinToken")
            for x in cl[1:]:
                r = await x.call("JOIN_ROOM", {"roomCode": code, "name": x.name, "avatar": 1}, wait=0.05)
                x.pid = r["data"]["playerId"]
                tokens[x.pid] = r["data"].get("rejoinToken")
            await asyncio.sleep(0.4)
            await cl[0].call("START_GAME")
            await wait_for(lambda: all(x.faction for x in cl), 4)
            deep = [x for x in cl if x.faction == "DEEP_STATE"]
            gov = [x for x in cl if x.faction == "GOVERNMENT"]
            await wait_for(lambda: all(x.state and x.state["state"] == "PLAYING" for x in cl), 10)
            resync(cl)

            # ── Start-of-game payloads ──
            ms = cl[0].state
            check("MATCH_STATE totalUnits 15 / completedUnits 0", ms["totalUnits"] == 15 and ms["completedUnits"] == 0, (ms.get("totalUnits"), ms.get("completedUnits")))
            check("MATCH_STATE tasks G1..G6 freq/count/status",
                  [(t["taskId"], t["frequency"], t["completedCount"], t["status"]) for t in ms["tasks"]] ==
                  [(t[0], t[5], 0, "AVAILABLE") for t in S.GOV_TASKS], ms["tasks"])
            for d in deep:
                evs = [e for _, e, _ in d.events]
                ok_order = "DEEP_STATE_TASKS" in evs and "ROLE_ASSIGNED" in evs and evs.index("ROLE_ASSIGNED") < evs.index("DEEP_STATE_TASKS")
                dt = d.got("DEEP_STATE_TASKS")
                check(f"deep {d.name} DEEP_STATE_TASKS after ROLE_ASSIGNED", ok_order, evs[:8])
                exp = [{"taskId": did, "label": lab, "pairedTaskId": pr, "type": S.GOV_BY_ID[pr][2], "roomId": S.GOV_BY_ID[pr][3],
                        "frequency": S.GOV_BY_ID[pr][5], "completedCount": 0} for did, lab, pr in S.DEEP_TASKS]
                check(f"deep {d.name} DEEP_STATE_TASKS payload", dt and dt[0]["tasks"] == exp, dt and dt[0])
            check("gov never got DEEP_STATE_TASKS at start", not any(g.got("DEEP_STATE_TASKS") for g in gov))

            g0, g1, g2, g3 = gov
            dA, dB = deep

            # ── Phase A ──
            async def g0_validation():
                await g0.walk(POS["G5"])
                far = await g0.call("TASK_OPENED", {"taskId": "G1"})
                check("too far", far == {"ok": False, "reason": "Too far away"}, far)
                o = await g0.call("TASK_OPENED", {"taskId": "G5"})
                d = o.get("data") or {}
                check("open ack shape", o["ok"] and set(d) >= {"puzzle", "token", "title", "durationMs"} and d["title"] == "Restore Power"
                      and d["durationMs"] == 15000 and d["puzzle"]["durationMs"] == 15000, o)
                sl = await g0.call("TASK_OPENED", {"taskId": "G5"}, wait=0.05)
                check("rate limit Slow down", sl == {"ok": False, "reason": "Slow down"}, sl)
                pay, _ = solve(d["puzzle"])
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": "bogus", "payload": pay})
                check("wrong token", r == {"ok": False, "reason": "Invalid attempt — reopen the task"}, r)
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": d["token"], "payload": pay})
                check("too fast", r == {"ok": False, "reason": "Too fast — try again"}, r)
                await asyncio.sleep(0.8)
                wrong = {k: "t-nope" for k in pay}
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": d["token"], "payload": wrong})
                check("wrong payload", r == {"ok": False, "reason": "Incorrect — try again"}, r)
                t0 = time.time()
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": d["token"], "payload": pay})
                check("token kept after Incorrect; GOV ack", r.get("ok") and {k: r["data"].get(k) for k in ("kind", "taskId", "completedCount", "frequency")}
                      == {"kind": "GOV", "taskId": "G5", "completedCount": 1, "frequency": 3}, r)
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": d["token"], "payload": pay})
                check("token single-use", r == {"ok": False, "reason": "Open the task first"}, r)
                await wait_for(lambda: all(x.got("TASK_PROGRESS", t0) for x in cl), 3)
                tp = [x.got("TASK_PROGRESS", t0) for x in cl]
                check("TASK_PROGRESS to all 6", all(any(m["taskId"] == "G5" and m["completedCount"] == 1 and m["frequency"] == 3 and m["totalUnits"] == 15 and 1 <= m["completedUnits"] <= 8 for m in t) for t in tp), tp[0])
                o2 = await g0.call("TASK_OPENED", {"taskId": "G5"})
                check("reopen gives different puzzle", o2["ok"] and o2["data"]["puzzle"] != d["puzzle"] and o2["data"]["token"] != d["token"])
                pay2, w = solve(o2["data"]["puzzle"])
                await asyncio.sleep(w)
                r = await g0.call("TASK_COMPLETED", {"taskId": "G5", "token": o2["data"]["token"], "payload": pay2}, wait=0)
                check("G5 2/3", r.get("ok") and r["data"]["completedCount"] == 2, r)
                o, r = await do_task(g0, "G5")
                check("G5 3/3", r and r.get("ok") and r["data"]["completedCount"] == 3, (o, r))
                r = await g0.call("TASK_OPENED", {"taskId": "G5"})
                check("full task -> Task unavailable", r == {"ok": False, "reason": "Task unavailable"}, r)
                # MATCH_STATE is not re-broadcast per completion: clients apply TASK_PROGRESS

            async def g1_timeout_then_jumla():
                await g1.walk(POS["G1"])
                o = await g1.call("TASK_OPENED", {"taskId": "G1"})
                check("Jumla open 20s", o["ok"] and o["data"]["durationMs"] == 20000 and o["data"]["puzzle"]["type"] == "JUMLA_CATCHER", o.get("data", {}).get("durationMs"))
                pay, _ = solve(o["data"]["puzzle"])
                await asyncio.sleep(23.4)
                r = await g1.call("TASK_COMPLETED", {"taskId": "G1", "token": o["data"]["token"], "payload": pay}, wait=0)
                check("late -> Time's up", r == {"ok": False, "reason": "Time's up — Try again"}, r)
                r = await g1.call("TASK_COMPLETED", {"taskId": "G1", "token": o["data"]["token"], "payload": pay})
                check("timed-out token cleared", r == {"ok": False, "reason": "Open the task first"}, r)
                o, r = await do_task(g1, "G1")
                check("G1 Jumla 1/3", r and r.get("ok") and r["data"]["completedCount"] == 1, r)

            async def g2_alliance():
                for n in (1, 2):
                    o, r = await do_task(g2, "G2")
                    check(f"G2 Alliance {n}/2 (30s)", o["data"]["durationMs"] == 30000 and r and r.get("ok") and r["data"]["completedCount"] == n, r)

            async def g3_files():
                for n in (1, 2):
                    o, r = await do_task(g3, "G3")
                    check(f"G3 FileSort {n}/3", r and r.get("ok") and r["data"]["completedCount"] == n, r)

            async def deep_d5():
                await asyncio.sleep(1)
                await dA.walk(POS["G5"])
                units_before = dA.state["completedUnits"]
                o = await dA.call("TASK_OPENED", {"taskId": "G5"})
                check("deep title = D label", o.get("ok") and o["data"]["title"] == "Cross the Wires", o.get("data", {}).get("title"))
                pay, w = solve(o["data"]["puzzle"])
                await asyncio.sleep(w)
                t0 = time.time()
                tp_before = len(cl[0].got("TASK_PROGRESS"))
                r = await dA.call("TASK_COMPLETED", {"taskId": "G5", "token": o["data"]["token"], "payload": pay}, wait=0)
                check("DEEP ack", r.get("ok") and {k: r["data"].get(k) for k in ("kind", "taskId", "completedCount", "frequency")}
                      == {"kind": "DEEP", "taskId": "D5", "completedCount": 1, "frequency": 3}, r)
                await asyncio.sleep(0.8)
                mine = dA.got("DEEP_STATE_TASKS", t0)
                check("own DEEP_STATE_TASKS update", mine and next(t for t in mine[-1]["tasks"] if t["taskId"] == "D5")["completedCount"] == 1, mine)
                check("teammate got no DEEP_STATE_TASKS for it", not dB.got("DEEP_STATE_TASKS", t0))
                news = [n for x in cl for n in x.got("NEWS", t0)]
                check("no NEWS for deep completion", not news, news)
                # TASK_PROGRESS since t0 may come from parallel gov work; none should carry D-ids
                check("no TASK_PROGRESS with D id", not any(t["taskId"].startswith("D") for t in cl[0].got("TASK_PROGRESS", t0)))
                # independent counts: dB does D5 → 1 (not 2)
                await dB.walk(POS["G5"])
                o, r = await do_task(dB, "G5")
                check("teammate independent count D5=1", r and r.get("ok") and r["data"]["completedCount"] == 1, r)
                # deep can still do D5 even though G5 complete (own counter)
                print("units before deep / tp before:", units_before, tp_before)

            await asyncio.gather(g0_validation(), g1_timeout_then_jumla(), g2_alliance(), g3_files(), deep_d5())
            await asyncio.sleep(0.5)
            exp_units = 3 + 1 + 2 + 2
            check("completedUnits counts only gov (8)", units(cl[0]) == exp_units, units(cl[0]))

            # ── Rejoin: dB re-binds on a new socket → gets DEEP_STATE_TASKS with own counts ──
            nb = C("TEST_T_rejoin")
            nb.pid = dB.pid
            await nb.connect()
            extra.append(nb)
            r = await nb.call("REJOIN", {"roomCode": code, "playerId": dB.pid, "token": tokens[dB.pid]})
            check("rejoin ok", r.get("ok"), r)
            await wait_for(lambda: nb.got("DEEP_STATE_TASKS"), 3)
            dt = nb.got("DEEP_STATE_TASKS")
            check("rejoin DEEP_STATE_TASKS own counts", dt and {t["taskId"]: t["completedCount"] for t in dt[-1]["tasks"]}["D5"] == 1, dt)
            nb.faction, nb.team, nb.state = dB.faction, dB.team, dB.state
            nb.pos = dict(dB.pos)
            extra.append(dB)
            dB = nb
            deep = [dA, dB]
            cl = [x for x in cl if x.pid != dB.pid] + [dB]

            # ── Phase B: meeting clears open attempts; counts persist ──
            await g0.walk(POS["G6"])
            o_g0 = await g0.call("TASK_OPENED", {"taskId": "G6"})
            check("Mic open 15s", o_g0["ok"] and o_g0["data"]["durationMs"] == 15000 and o_g0["data"]["puzzle"]["type"] == "MIC_SAMBHALO", o_g0.get("data", {}).get("durationMs"))
            t0 = time.time()
            r = await dA.call("EMERGENCY_MEETING")
            check("emergency meeting called", r.get("ok"), r)
            await wait_for(lambda: g0.state["state"] == "VOTING", 45)
            for x in cl:
                await x.call("VOTE_SUBMITTED", {"choice": "SKIP"}, wait=0.05)
            await wait_for(lambda: g0.state["state"] == "PLAYING" and time.time() - t0 > 5, 15)
            await asyncio.sleep(0.4)
            resync(cl)
            check("back to PLAYING", g0.state["state"] == "PLAYING", g0.state["state"])
            pay, _ = solve(o_g0["data"]["puzzle"])
            r = await g0.call("TASK_COMPLETED", {"taskId": "G6", "token": o_g0["data"]["token"], "payload": pay})
            check("meeting cleared open attempt", r == {"ok": False, "reason": "Open the task first"}, r)
            counts = {t["taskId"]: t["completedCount"] for t in g0.state["tasks"]}
            check("counts persist after meeting", counts == {"G1": 1, "G2": 2, "G3": 2, "G4": 0, "G5": 3, "G6": 0} and g0.state["completedUnits"] == 8, counts)

            # ── Phase C: death clears open attempt; finish all but final unit ──
            async def kill_g3():
                await g3.walk(POS["G3"])
                o = await g3.call("TASK_OPENED", {"taskId": "G3"})
                await dB.walk(POS["G3"])
                cds = dB.got("COOLDOWN")
                ready = cds[-1]["eliminationReadyAt"] / 1000 if cds else time.time()
                await asyncio.sleep(max(0, ready - time.time() + 0.3))
                t1 = time.time()
                r = await dB.call("PLAYER_ELIMINATE_REQUEST", {"targetId": g3.pid})
                check("kill g3 while tasking", r.get("ok"), r)
                await asyncio.sleep(0.6)
                pi = [m for m in g0.got("PLAYER_INTERACTING", t1) if m["playerId"] == g3.pid]
                check("death clears interacting", pi and pi[-1]["taskId"] is None, pi)
                if o.get("ok"):
                    pay, _ = solve(o["data"]["puzzle"])
                    r = await g3.call("TASK_COMPLETED", {"taskId": "G3", "token": o["data"]["token"], "payload": pay})
                    check("dead cannot complete", not r["ok"], r)

            async def g0_mics():
                for n in (1, 2):
                    o, r = await do_task(g0, "G6")
                    check(f"G6 Mic {n}/2", r and r.get("ok") and r["data"]["completedCount"] == n, r)

            async def g1_jumla():
                for n in (2, 3):
                    o, r = await do_task(g1, "G1")
                    check(f"G1 Jumla {n}/3", r and r.get("ok") and r["data"]["completedCount"] == n, r)

            async def g2_manifesto():
                for n in (1, 2):
                    o, r = await do_task(g2, "G4")
                    check(f"G4 Manifesto {n}/2 (20s)", o["data"]["durationMs"] == 20000 and r and r.get("ok") and r["data"]["completedCount"] == n, r)

            await asyncio.gather(kill_g3(), g0_mics(), g1_jumla(), g2_manifesto())
            await asyncio.sleep(0.5)
            check("14/15 before final", units(g0) == 14 and g0.state["state"] == "PLAYING", (units(g0), g0.state["state"]))

            # ── Phase D: last-unit race on G3 by g0 + g2 ──
            await asyncio.gather(g0.walk(POS["G3"]), g2.walk(POS["G3"]))
            oa, ob = await asyncio.gather(g0.call("TASK_OPENED", {"taskId": "G3"}), g2.call("TASK_OPENED", {"taskId": "G3"}))
            check("both opened final unit", oa.get("ok") and ob.get("ok"), (oa, ob))
            await asyncio.sleep(1.2)
            t0 = time.time()
            ra, rb = await asyncio.gather(
                g0.call("TASK_COMPLETED", {"taskId": "G3", "token": oa["data"]["token"], "payload": solve(oa["data"]["puzzle"])[0]}, wait=0),
                g2.call("TASK_COMPLETED", {"taskId": "G3", "token": ob["data"]["token"], "payload": solve(ob["data"]["puzzle"])[0]}, wait=0))
            oks = [x for x in (ra, rb) if x.get("ok")]
            check("last-unit race exactly one ok", len(oks) == 1, (ra, rb))
            await wait_for(lambda: g1.got("GAME_OVER", t0), 4)
            go_ = g1.got("GAME_OVER", t0)
            check("GOVERNMENT_WINS at 15/15", go_ and go_[0]["result"] == "GOVERNMENT_WINS", go_ and go_[0].get("result"))
            check("final MATCH_STATE 15/15", g1.state["completedUnits"] == 15, g1.state["completedUnits"])

            # ── Privacy scan ──
            for g in gov:
                blob = json.dumps([(e, d) for _, e, d in g.events])
                leaks = [lab for lab in DEEP_LABELS if lab in blob] + [f'"D{i}"' for i in range(1, 7) if f'"D{i}"' in blob]
                check(f"gov {g.name} received no Deep labels/ids/events", "DEEP_STATE_TASKS" not in blob and not leaks, leaks)
            check("deep sees gov list in MATCH_STATE", all(len(d.state["tasks"]) == 6 for d in deep))
        finally:
            for x in cl + extra:
                try:
                    await x.sio.disconnect()
                except Exception:
                    pass

    run(go())
    fails = [n for n, ok, _ in log if not ok]
    assert not fails, f"failed checks: {fails}"
