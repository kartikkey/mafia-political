"""Server-side mini-game generation + validation. Answers never leave the server.

Each generator returns (puzzle for the client, check(payload, elapsed_ms) -> bool, bot_payload(elapsed_ms)).
Seeded schedules (Jumla / Mic) use mulberry32 — the exact same code lives in frontend/src/shared/rules/seeded.ts.
"""
import math
import random
import uuid

from .shared import HOLD_TASK_MS, HOLD_TOLERANCE_MS, MINIGAME_ENABLED

M32 = 0xFFFFFFFF

# type → (minMs, durationMs)
TIMING = {
    "FILE_SORT": (1_000, 15_000),
    "RESTORE_POWER": (1_000, 15_000),
    "JUMLA_CATCHER": (2_000, 20_000),
    "ALLIANCE_JODO": (1_500, 30_000),
    "MIC_SAMBHALO": (2_000, 15_000),
    "MANIFESTO_STAMP": (1_000, 20_000),
    "HOLD": (HOLD_TASK_MS - HOLD_TOLERANCE_MS, 15_000),
}

FOLDERS = [{"id": "BUDGET", "label": "Budget"}, {"id": "DEFENCE", "label": "Defence"}, {"id": "WELFARE", "label": "Welfare"}]
DOC_POOL = {
    "BUDGET": ["Annual Budget Estimates", "Tax Revenue Ledger", "Rupee Spending Plan", "Finance Bill Draft"],
    "DEFENCE": ["Border Patrol Orders", "Army Supply Memo", "Naval Fleet Report", "Air Defence Brief"],
    "WELFARE": ["Rural Health Scheme", "Pension Payout List", "School Meal Programme", "Housing Aid Register"],
}
WIRES = [{"color": "#c0392b", "label": "RED"}, {"color": "#2f6fd1", "label": "BLUE"},
         {"color": "#f2c14e", "label": "YELLOW"}, {"color": "#3f9d4e", "label": "GREEN"}]

# Seeded falling-item games (keep in sync with frontend/src/shared/rules/seeded.ts)
JUMLA = {"count": 26, "start": 400, "interval": 650, "fallMs": 2600, "goodChance": 0.7,
         "good": ["Free Wi-Fi", "Free Bijli", "Free Laptops"], "bad": ["Broken Promise", "Scam"], "target": 8, "prefix": "j"}
MIC = {"count": 18, "start": 300, "interval": 700, "fallMs": 3200, "goodChance": 0.65,
       "good": ["Mic"], "bad": ["Chappal", "Tomato"], "target": 6, "prefix": "m"}

# Alliance Jodo: hand-authored, pre-verified 5x5 layouts. Cells are [row, col].
ALLIANCE_LAYOUTS = [
    {"symbols": [{"id": "STAR", "cell": [0, 0]}, {"id": "SUN", "cell": [2, 4]}, {"id": "LEAF", "cell": [4, 0]}],
     "obstacles": [[1, 1], [1, 2], [3, 2], [3, 3]]},
    {"symbols": [{"id": "STAR", "cell": [0, 4]}, {"id": "SUN", "cell": [4, 4]}, {"id": "LEAF", "cell": [2, 0]}],
     "obstacles": [[1, 2], [2, 2], [3, 1]]},
    {"symbols": [{"id": "STAR", "cell": [4, 2]}, {"id": "SUN", "cell": [0, 0]}, {"id": "LEAF", "cell": [0, 4]}],
     "obstacles": [[2, 1], [2, 3], [1, 2]]},
]
# One known solution per layout (used by bots and tests).
ALLIANCE_SOLUTIONS = [
    [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0]],
    [[2, 0], [1, 0], [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4]],
    [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [3, 4], [2, 4], [1, 4], [0, 4]],
]
STAMPS = [("FREE_WIFI", "FREE WI-FI", "Internet in every village"), ("FREE_BIJLI", "FREE BIJLI", "Power to every home"),
          ("JOBS", "JOBS", "Work for every youth"), ("FREE_WATER", "FREE WATER", "Clean taps for all")]


def _token() -> str:
    return uuid.uuid4().hex[:8]


def _shuffled(arr: list) -> list:
    a = list(arr)
    random.shuffle(a)
    return a


def _imul(a: int, b: int) -> int:
    return (a * b) & M32


def mulberry32(seed: int):
    state = seed & M32

    def rnd() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & M32
        t = _imul(state ^ (state >> 15), 1 | state)
        t = ((t + _imul(t ^ (t >> 7), 61 | t)) & M32) ^ t
        return ((t ^ (t >> 14)) & M32) / 4294967296

    return rnd


def schedule(seed: int, cfg: dict) -> list:
    """[{id, tMs, x (0-100 %), label, good}] — identical on client and server."""
    rnd = mulberry32(seed)
    out = []
    for i in range(cfg["count"]):
        x = math.floor(8 + rnd() * 84 + 0.5)  # JS Math.round semantics
        good = rnd() < cfg["goodChance"]
        pool = cfg["good"] if good else cfg["bad"]
        label = pool[min(len(pool) - 1, int(rnd() * len(pool)))]
        out.append({"id": f"{cfg['prefix']}{i}", "tMs": cfg["start"] + i * cfg["interval"], "x": x, "label": label, "good": good})
    return out


def _score(ids, items: dict, elapsed: float):
    """Net score for submitted ids, or None if any id is unknown, duplicated or not spawned yet."""
    if not isinstance(ids, list) or len(set(map(str, ids))) != len(ids):
        return None
    score = 0
    for i in ids:
        it = items.get(i) if isinstance(i, str) else None
        if not it or it["tMs"] > elapsed:
            return None
        score = score + 1 if it["good"] else max(0, score - 1)
    return score


def _seeded(task_type: str, cfg: dict, key: str, count_key: str):
    seed = random.randint(1, 2**31 - 1)
    _, duration = TIMING[task_type]
    items = {it["id"]: it for it in schedule(seed, cfg)}

    def check(payload, elapsed):
        ids = payload.get(key) if isinstance(payload, dict) else None
        score = _score(ids, items, elapsed)
        return score is not None and score >= cfg["target"]

    def bot(elapsed):
        return {key: [i for i, it in items.items() if it["good"] and it["tMs"] + 500 <= elapsed]}

    ready = sorted(it["tMs"] for it in items.values() if it["good"])
    ready_ms = (ready[cfg["target"] - 1] + 800) if len(ready) >= cfg["target"] else duration
    return {"type": task_type, "seed": seed, "durationMs": duration, count_key: cfg["target"]}, check, bot, ready_ms


def _path_ok(layout: dict, path) -> bool:
    if not isinstance(path, list) or len(path) < 2:
        return False
    cells = []
    for c in path:
        if not (isinstance(c, list) and len(c) == 2 and all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 5 for v in c)):
            return False
        cells.append(tuple(c))
    if len(set(cells)) != len(cells):
        return False  # revisiting a cell = crossing
    obstacles = {tuple(o) for o in layout["obstacles"]}
    if any(c in obstacles for c in cells):
        return False
    if any(abs(a[0] - b[0]) + abs(a[1] - b[1]) != 1 for a, b in zip(cells, cells[1:])):
        return False
    return all(tuple(s["cell"]) in set(cells) for s in layout["symbols"])


def generate_puzzle(task_type: str):
    """Returns dict(puzzle, check, bot, minMs, durationMs, readyMs). check(payload, elapsed) validates server-side."""
    if not MINIGAME_ENABLED.get(task_type) or task_type == "HOLD":
        task_type = "HOLD"
    min_ms, duration = TIMING[task_type]
    ready = min_ms + 500

    if task_type == "HOLD":
        puzzle, check, bot = {"type": "HOLD", "ms": HOLD_TASK_MS}, (lambda p, e: True), (lambda e: {"held": True})
    elif task_type == "FILE_SORT":
        answer, docs = {}, []
        for f in _shuffled(FOLDERS):
            did = f"d-{_token()}"
            answer[did] = f["id"]
            docs.append({"id": did, "title": random.choice(DOC_POOL[f["id"]])})
        puzzle, check, bot = {"type": task_type, "docs": _shuffled(docs), "folders": FOLDERS}, (lambda p, e: exact_map(answer, p)), (lambda e: answer)
    elif task_type == "RESTORE_POWER":
        answer, sources, targets = {}, [], []
        for w in _shuffled(WIRES)[:3]:
            s = {"id": f"s-{_token()}", **w}
            t = {"id": f"t-{_token()}", **w}
            answer[s["id"]] = t["id"]
            sources.append(s)
            targets.append(t)
        puzzle, check, bot = {"type": task_type, "sources": sources, "targets": _shuffled(targets)}, (lambda p, e: exact_map(answer, p)), (lambda e: answer)
    elif task_type == "JUMLA_CATCHER":
        puzzle, check, bot, ready = _seeded(task_type, JUMLA, "caughtSpawnIds", "targetCatches")
    elif task_type == "MIC_SAMBHALO":
        puzzle, check, bot, ready = _seeded(task_type, MIC, "tappedSpawnIds", "requiredMics")
    elif task_type == "ALLIANCE_JODO":
        idx = random.randrange(len(ALLIANCE_LAYOUTS))
        layout = ALLIANCE_LAYOUTS[idx]
        puzzle = {"type": task_type, "size": 5, "layoutId": idx, **layout}
        check = lambda p, e: isinstance(p, dict) and _path_ok(layout, p.get("path"))  # noqa: E731
        bot = lambda e: {"path": ALLIANCE_SOLUTIONS[idx]}  # noqa: E731
    else:  # MANIFESTO_STAMP
        answer, boxes, stamps = {}, [], []
        for sid, label, hint in STAMPS:
            bid, stid = f"b-{_token()}", f"st-{_token()}"
            answer[bid] = stid
            boxes.append({"id": bid, "hint": hint})
            stamps.append({"id": stid, "label": label})
        puzzle = {"type": task_type, "boxes": _shuffled(boxes), "stamps": _shuffled(stamps)}
        check, bot = (lambda p, e: exact_map(answer, p)), (lambda e: answer)
    puzzle["durationMs"] = duration
    return {"puzzle": puzzle, "check": check, "bot": bot, "minMs": min_ms, "durationMs": duration, "readyMs": max(ready, min_ms + 200)}


def exact_map(answer: dict, payload) -> bool:
    if not isinstance(payload, dict) or len(payload) != len(answer):
        return False
    return all(isinstance(payload.get(k), str) and payload.get(k) == v for k, v in answer.items())
