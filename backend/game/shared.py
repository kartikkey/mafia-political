"""Match settings, the Parliament map and pure rules (port of the former shared TS package)."""
import math
import random
import time

MIN_PLAYERS = 6
MAX_PLAYERS_PER_ROOM = 6  # room cap incl. host; frontend mirrors it in shared/constants/settings.ts
MOVE_SPEED = 180  # PLAYER_SPEED (world units/s); keep equal to moveSpeed in frontend/src/shared/constants/settings.ts
ELIMINATION_COOLDOWN_MS = 35_000
INITIAL_ELIMINATION_COOLDOWN_MS = 18_000
ELIMINATION_RANGE = 40
INTERACTION_RANGE = 48
REPORT_RANGE = 56
ROLE_REVEAL_MS = 6_000
MEETING_TRANSITION_MS = 3_000
DISCUSSION_MS = 30_000
VOTING_MS = 10_000
VOTE_RESULTS_MS = 6_000
EMERGENCY_MEETING_COOLDOWN_MS = 75_000
POWER_CUT_DURATION_MS = 18_000
SABOTAGE_COOLDOWN_MS = 45_000
DOCUMENT_LEAK_DURATION_MS = 25_000
HOLD_TASK_MS = 4_000
TASK_TIME_GRACE_MS = 3_000  # accepted lateness after a game's durationMs
HOLD_TOLERANCE_MS = 300
ACTION_RATE_LIMIT_MS = 200
CHAT_MAX_LENGTH = 140
CHAT_MIN_INTERVAL_MS = 750
BOT_TICK_MS = 200
REPLAY_WINDOW_MS = 10_000
REPLAY_FRAME_MS = 200
REPLAY_RADIUS = 224
REJOIN_GRACE_MS = 30_000

MINIGAME_ENABLED = {"FILE_SORT": True, "RESTORE_POWER": True, "JUMLA_CATCHER": True, "ALLIANCE_JODO": True, "MIC_SAMBHALO": True, "MANIFESTO_STAMP": True, "HOLD": True}
TILE_SIZE = 32
ROOM_CODE_LENGTH = 5

ROLE_DISTRIBUTION = {6: (4, 2), 7: (5, 2), 8: (6, 2), 9: (6, 3), 10: (7, 3)}


def now_ms() -> int:
    return int(time.time() * 1000)


def distance(a: dict, b: dict) -> float:
    return math.hypot(a["x"] - b["x"], a["y"] - b["y"])


def within_range(a: dict, b: dict, rng: float) -> bool:
    return distance(a, b) <= rng


# ── Map ────────────────────────────────────────────────────────────────
MAP_COLS = 40
MAP_ROWS = 26
MAP_WIDTH = MAP_COLS * TILE_SIZE
MAP_HEIGHT = MAP_ROWS * TILE_SIZE

ROOMS = [
    ("FINANCE_MINISTRY", (1, 1, 10, 9)),
    ("LOK_SABHA", (14, 1, 12, 11)),
    ("PM_OFFICE", (29, 1, 10, 9)),
    ("RECORDS_ROOM", (1, 15, 10, 10)),
    ("CENTRAL_HALL", (14, 15, 25, 10)),
]
PASSAGES = [(1, 12, 38, 2), (5, 10, 2, 2), (19, 12, 2, 1), (33, 10, 2, 2), (5, 14, 2, 1),
            (19, 14, 2, 1), (33, 14, 2, 1), (11, 4, 3, 2), (26, 4, 3, 2)]
FURNITURE = [(19, 2, 2, 1), (16, 5, 3, 1), (21, 5, 3, 1), (16, 8, 3, 1), (21, 8, 3, 1),
             (3, 3, 3, 1), (32, 3, 4, 1), (2, 17, 1, 6), (9, 17, 1, 6), (24, 19, 3, 2)]


def _build_grid():
    grid = [[1] * MAP_COLS for _ in range(MAP_ROWS)]

    def fill(r, v):
        x0, y0, w, h = r
        for y in range(y0, y0 + h):
            for x in range(x0, x0 + w):
                grid[y][x] = v

    for _, r in ROOMS:
        fill(r, 0)
    for r in PASSAGES:
        fill(r, 0)
    for r in FURNITURE:
        fill(r, 2)
    return grid


GRID = _build_grid()


def tile_center(tx: int, ty: int) -> dict:
    return {"x": tx * TILE_SIZE + TILE_SIZE / 2, "y": ty * TILE_SIZE + TILE_SIZE / 2}


# ── Tasks ──
# Government tasks: (taskId, label, type, roomId, tile, frequency). `frequency` (2 or 3) is the
# SINGLE source of truth for how many times a task must be done; Deep State tasks inherit it.
GOV_TASKS = [
    ("G1", "Approve the Budget", "JUMLA_CATCHER", "FINANCE_MINISTRY", (4, 4), 3),
    ("G2", "Pass the Bill", "ALLIANCE_JODO", "PM_OFFICE", (33, 4), 2),
    ("G3", "Organize Files", "FILE_SORT", "RECORDS_ROOM", (5, 18), 3),
    ("G4", "Verify Records", "MANIFESTO_STAMP", "RECORDS_ROOM", (7, 22), 2),
    ("G5", "Restore Power", "RESTORE_POWER", "CENTRAL_HALL", (16, 17), 3),
    ("G6", "Repair Communications", "MIC_SAMBHALO", "CENTRAL_HALL", (36, 22), 2),
]
# Deep State tasks: (taskId, label, pairedTaskId) — same station, type and frequency as the pair.
DEEP_TASKS = [
    ("D1", "Leak the Budget", "G1"),
    ("D2", "Rig the Coalition", "G2"),
    ("D3", "Misfile the Documents", "G3"),
    ("D4", "Forge the Manifesto", "G4"),
    ("D5", "Cross the Wires", "G5"),
    ("D6", "Bug the Microphones", "G6"),
]


def validate_task_config(gov=None, deep=None):
    gov = GOV_TASKS if gov is None else gov
    deep = DEEP_TASKS if deep is None else deep
    ids = {t[0] for t in gov}
    for t in gov:
        if t[5] not in (2, 3) or isinstance(t[5], bool):
            raise ValueError(f"Task {t[0]} frequency must be 2 or 3, got {t[5]!r}")
    for d in deep:
        if d[2] not in ids:
            raise ValueError(f"Deep State task {d[0]} pairs with unknown task {d[2]}")


validate_task_config()
GOV_BY_ID = {t[0]: t for t in GOV_TASKS}
DEEP_BY_PAIR = {d[2]: d for d in DEEP_TASKS}
TOTAL_UNITS = sum(t[5] for t in GOV_TASKS)

REPAIR_TASK_ID = "power-panel"
POWER_PANEL = tile_center(15, 22)
EMERGENCY_BUTTON = tile_center(20, 4)
SPAWN_POINTS = [tile_center(*t) for t in [(17, 3), (18, 3), (21, 3), (22, 3), (17, 7), (18, 7), (21, 7), (22, 7), (17, 10), (22, 10)]]


def is_solid_tile(tx: int, ty: int) -> bool:
    if tx < 0 or ty < 0 or tx >= MAP_COLS or ty >= MAP_ROWS:
        return True
    return GRID[ty][tx] != 0


def in_map_bounds(pos: dict, margin: float = 16) -> bool:
    return margin <= pos["x"] <= MAP_WIDTH - margin and margin <= pos["y"] <= MAP_HEIGHT - margin


def is_walkable(pos: dict, radius: float = 10) -> bool:
    corners = [(pos["x"] - radius, pos["y"] - radius), (pos["x"] + radius, pos["y"] - radius),
               (pos["x"] - radius, pos["y"] + radius), (pos["x"] + radius, pos["y"] + radius)]
    return all(not is_solid_tile(math.floor(x / TILE_SIZE), math.floor(y / TILE_SIZE)) for x, y in corners)


def room_at(pos: dict):
    tx = math.floor(pos["x"] / TILE_SIZE)
    ty = math.floor(pos["y"] / TILE_SIZE)
    for rid, (x, y, w, h) in ROOMS:
        if x <= tx < x + w and y <= ty < y + h:
            return rid
    return None


# ── Rules ──────────────────────────────────────────────────────────────
def assign_roles(player_ids: list) -> dict:
    dist = ROLE_DISTRIBUTION.get(len(player_ids))
    if not dist:
        raise ValueError(f"Unsupported player count: {len(player_ids)}")
    shuffled = list(player_ids)
    random.shuffle(shuffled)
    return {pid: ("DEEP_STATE" if i < dist[1] else "GOVERNMENT") for i, pid in enumerate(shuffled)}


def check_victory(players: list, completed: int, total: int) -> str:
    living = [p for p in players if p["alive"] and p["connected"]]
    gov = sum(1 for p in living if p["faction"] == "GOVERNMENT")
    deep = sum(1 for p in living if p["faction"] == "DEEP_STATE")
    if total > 0 and completed >= total:
        return "GOVERNMENT_WINS"
    if deep == 0:
        return "GOVERNMENT_WINS"
    if deep >= gov:
        return "DEEP_STATE_WINS"
    return "NO_WINNER"


def tally_votes(votes: dict):
    """Ejected only if strictly more votes than every other option (incl. Skip)."""
    counts = {"SKIP": 0}
    for choice in votes.values():
        counts[choice] = counts.get(choice, 0) + 1
    top, top_count, tied = None, -1, False
    for choice, count in counts.items():
        if count > top_count:
            top, top_count, tied = choice, count, False
        elif count == top_count:
            tied = True
    ejected = top if (not tied and top and top != "SKIP" and top_count > 0) else None
    return counts, ejected
