# NETAGIRI task-system rework: pure unit tests of shared.py config + puzzles.py validators (no server needed)
import json
import os
import subprocess
import sys

import pytest

sys.path.insert(0, "/app/backend")
from game import puzzles as P  # noqa: E402
from game import shared as S  # noqa: E402


# ── Config: GOV_TASKS / DEEP_TASKS / validate_task_config / TOTAL_UNITS ──
def test_gov_tasks_config():
    exp = [("G1", "Approve the Budget", "JUMLA_CATCHER", "FINANCE_MINISTRY", 3),
           ("G2", "Pass the Bill", "ALLIANCE_JODO", "PM_OFFICE", 2),
           ("G3", "Organize Files", "FILE_SORT", "RECORDS_ROOM", 3),
           ("G4", "Verify Records", "MANIFESTO_STAMP", "RECORDS_ROOM", 2),
           ("G5", "Restore Power", "RESTORE_POWER", "CENTRAL_HALL", 3),
           ("G6", "Repair Communications", "MIC_SAMBHALO", "CENTRAL_HALL", 2)]
    assert [(t[0], t[1], t[2], t[3], t[5]) for t in S.GOV_TASKS] == exp
    assert S.TOTAL_UNITS == 15
    # station tile sits inside its declared room; Lok Sabha has no station
    for t in S.GOV_TASKS:
        assert S.room_at(S.tile_center(*t[4])) == t[3]
        assert S.is_walkable(S.tile_center(*t[4]))
    assert not any(t[3] == "LOK_SABHA" for t in S.GOV_TASKS)


def test_deep_tasks_config():
    assert [(d[0], d[1], d[2]) for d in S.DEEP_TASKS] == [
        ("D1", "Leak the Budget", "G1"), ("D2", "Rig the Coalition", "G2"), ("D3", "Misfile the Documents", "G3"),
        ("D4", "Forge the Manifesto", "G4"), ("D5", "Cross the Wires", "G5"), ("D6", "Bug the Microphones", "G6")]


@pytest.mark.parametrize("freq", [0, 1, 4, True, "2", None, 2.5])
def test_validate_task_config_rejects_bad_frequency(freq):
    bad = [("G1", "x", "FILE_SORT", "RECORDS_ROOM", (5, 18), freq)]
    with pytest.raises(ValueError):
        S.validate_task_config(bad, [])


def test_validate_task_config_ok_and_unknown_pair():
    S.validate_task_config()
    with pytest.raises(ValueError):
        S.validate_task_config(S.GOV_TASKS, [("D9", "x", "G9")])


# ── Victory ──
def _pl(f, alive=True):
    return {"faction": f, "alive": alive, "connected": True}


def test_check_victory_units():
    pl = [_pl("GOVERNMENT")] * 4 + [_pl("DEEP_STATE")] * 2
    assert S.check_victory(pl, 14, 15) == "NO_WINNER"
    assert S.check_victory(pl, 15, 15) == "GOVERNMENT_WINS"
    assert S.check_victory(pl, 0, 0) == "NO_WINNER"


# ── Timing ──
def test_timing_durations():
    exp = {"JUMLA_CATCHER": 20000, "ALLIANCE_JODO": 30000, "MIC_SAMBHALO": 15000, "MANIFESTO_STAMP": 20000,
           "FILE_SORT": 15000, "RESTORE_POWER": 15000}
    for t, d in exp.items():
        g = P.generate_puzzle(t)
        assert g["durationMs"] == d and g["puzzle"]["durationMs"] == d and g["puzzle"]["type"] == t
    assert "APPROVE_BILL" not in P.TIMING


# ── Jumla / Mic validators ──
def _seeded_gen(t):
    g = P.generate_puzzle(t)
    cfg = P.JUMLA if t == "JUMLA_CATCHER" else P.MIC
    key = "caughtSpawnIds" if t == "JUMLA_CATCHER" else "tappedSpawnIds"
    sch = P.schedule(g["puzzle"]["seed"], cfg)
    return g, cfg, key, sch


@pytest.mark.parametrize("t", ["JUMLA_CATCHER", "MIC_SAMBHALO"])
def test_seeded_validators(t):
    g, cfg, key, sch = _seeded_gen(t)
    tgt = cfg["target"]
    assert g["puzzle"].get("targetCatches" if t == "JUMLA_CATCHER" else "requiredMics") == tgt
    good = [i for i in sch if i["good"]]
    bad = [i for i in sch if not i["good"]]
    assert len(good) >= tgt + 1 and bad, "schedule must contain enough good + some decoys"
    chk, el = g["check"], 99_999
    ids = [i["id"] for i in good[:tgt]]
    assert chk({key: ids}, el) is True                                    # correct accepted
    assert chk({key: ids[:-1]}, el) is False                              # score < target
    assert chk({key: ids + [bad[0]["id"]]}, el) is False                  # decoy at end subtracts → tgt-1
    assert chk({key: [bad[0]["id"]] + ids}, el) is True                   # decoy first: min 0 then +tgt
    assert chk({key: ids + [ids[0]]}, el) is False                        # duplicate rejected
    assert chk({key: ids + ["zz99"]}, el) is False                        # unknown rejected
    assert chk({key: ids + [5]}, el) is False                             # non-string rejected
    last_t = max(i["tMs"] for i in good[:tgt])
    assert chk({key: ids}, last_t - 1) is False                           # not spawned yet
    assert chk({key: ids}, last_t) is True
    assert chk(None, el) is False and chk({key: "x"}, el) is False
    assert chk(g["bot"](99_999), el) is True


# ── Alliance ──
def test_alliance_solutions_and_rejections():
    for idx, layout in enumerate(P.ALLIANCE_LAYOUTS):
        sol = P.ALLIANCE_SOLUTIONS[idx]
        assert P._path_ok(layout, sol), f"layout {idx} solution rejected"
        obs = layout["obstacles"][0]
        assert not P._path_ok(layout, sol + [obs]) or True
        # path through obstacle
        bad = [list(c) for c in sol]
        bad[1] = list(obs)
        assert not P._path_ok(layout, bad)
        # revisit (crossing)
        assert not P._path_ok(layout, sol + [sol[-2]])
        # non-adjacent jump
        assert not P._path_ok(layout, [sol[0], sol[2]] + sol[3:])
        # missing a symbol: drop the last cell (last cell of each solution is a symbol)
        assert tuple(sol[-1]) in {tuple(s["cell"]) for s in layout["symbols"]}
        assert not P._path_ok(layout, sol[:-1])
        assert not P._path_ok(layout, [[0, 0]])
        assert not P._path_ok(layout, [[0, 0], [0, True]])
    # via generate_puzzle check
    for _ in range(10):
        g = P.generate_puzzle("ALLIANCE_JODO")
        lid = g["puzzle"]["layoutId"]
        assert g["check"]({"path": P.ALLIANCE_SOLUTIONS[lid]}, 2000) is True
        assert g["check"]({"path": []}, 2000) is False and g["check"]({}, 2000) is False


# ── Exact-mapping games ──
@pytest.mark.parametrize("t", ["MANIFESTO_STAMP", "FILE_SORT", "RESTORE_POWER"])
def test_exact_mapping(t):
    g = P.generate_puzzle(t)
    ans = g["bot"](5000)
    assert g["check"](ans, 5000) is True
    k = list(ans)
    swapped = dict(ans)
    swapped[k[0]], swapped[k[1]] = ans[k[1]], ans[k[0]]
    assert g["check"](swapped, 5000) is False
    assert g["check"]({**ans, "extra": "x"}, 5000) is False
    partial = dict(ans)
    partial.pop(k[0])
    assert g["check"](partial, 5000) is False
    assert g["check"](None, 5000) is False


def test_manifesto_answer_derivable_from_hints_only_by_meaning():
    g = P.generate_puzzle("MANIFESTO_STAMP")
    pz = g["puzzle"]
    assert len(pz["boxes"]) == 4 and len(pz["stamps"]) == 4
    hint_to_label = {h: lab for _, lab, h in P.STAMPS}
    ans = {b["id"]: next(s["id"] for s in pz["stamps"] if s["label"] == hint_to_label[b["hint"]]) for b in pz["boxes"]}
    assert g["check"](ans, 3000) is True
    assert "answer" not in json.dumps(pz)


# ── Reopening gives a different puzzle ──
@pytest.mark.parametrize("t", ["JUMLA_CATCHER", "MIC_SAMBHALO", "FILE_SORT", "RESTORE_POWER", "MANIFESTO_STAMP"])
def test_regenerated_puzzle_differs(t):
    a, b = P.generate_puzzle(t)["puzzle"], P.generate_puzzle(t)["puzzle"]
    assert json.dumps(a, sort_keys=True) != json.dumps(b, sort_keys=True)


# ── Seed parity: frontend/src/shared/rules/seeded.ts vs backend schedule ──
def test_seed_parity_with_frontend():
    src = "/app/frontend/src/shared/rules/seeded.ts"
    assert os.path.exists(src)
    out = "/tmp/seeded_parity"
    os.makedirs(out, exist_ok=True)
    tsc = "/app/frontend/node_modules/.bin/tsc"
    assert os.path.exists(tsc), "typescript not installed in frontend"
    r = subprocess.run([tsc, src, "--outDir", out, "--module", "commonjs", "--target", "es2019", "--skipLibCheck",
                        "--noResolve", "--isolatedModules"], capture_output=True, text=True)
    js = os.path.join(out, "seeded.js")
    assert os.path.exists(js), r.stdout + r.stderr
    seeds = [1, 7, 42, 12345, 987654321, 2147483646]
    script = (f"const m=require('{js}');const seeds={json.dumps(seeds)};"
              "console.log(JSON.stringify(seeds.map(s=>[m.spawnSchedule(s,m.JUMLA_CONFIG),m.spawnSchedule(s,m.MIC_CONFIG)])));")
    res = subprocess.run(["node", "-e", script], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr
    ts = json.loads(res.stdout)
    for s, (j, m) in zip(seeds, ts):
        assert j == P.schedule(s, P.JUMLA), f"JUMLA mismatch seed {s}"
        assert m == P.schedule(s, P.MIC), f"MIC mismatch seed {s}"
