/**
 * T1 iteration 11: radial action cluster (Gov / Deep layouts, handlers, hotkeys, blur, cooldown, dead/meeting reasons,
 * viewport overlap + sizes, z-index vs task modal) + 15s task mini-game timer UI.
 *   node e2e/t1-iter11-cluster-timer.cjs <baseUrl> [gov|deep|phone|all]
 * Host = Playwright page; 5 idle python-like socket.io clients (TEST_ names) fill the room so nobody acts on their own.
 */
const { chromium } = require('playwright')
const { io } = require('/app/frontend/node_modules/socket.io-client')
const BASE = process.argv[2]
const MODE = process.argv[3] || 'all'
const T = 32, SPEED = 180
const results = []
const rec = (name, ok, note = '') => { results.push([name, !!ok, note]); console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] ${typeof note === 'string' ? note : JSON.stringify(note)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const st = (page) => page.evaluate(() => window.__netagiri.store.getState())
async function until(fn, ms = 10000, step = 150) {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(step) }
  return null
}
const t0 = Date.now()
const mark = (x) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${x}`)
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter11_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})

// grid replica for BFS
const COLS = 40, ROWS = 26
const ROOMS = [[1, 1, 10, 9], [14, 1, 12, 11], [29, 1, 10, 9], [1, 15, 10, 10], [14, 15, 25, 10]]
const PASS = [[1, 12, 38, 2], [5, 10, 2, 2], [19, 12, 2, 1], [33, 10, 2, 2], [5, 14, 2, 1], [19, 14, 2, 1], [33, 14, 2, 1], [11, 4, 3, 2], [26, 4, 3, 2]]
const FURN = [[19, 2, 2, 1], [16, 5, 3, 1], [21, 5, 3, 1], [16, 8, 3, 1], [21, 8, 3, 1], [3, 3, 3, 1], [32, 3, 4, 1], [2, 17, 1, 6], [9, 17, 1, 6], [24, 19, 3, 2]]
const G = Array.from({ length: ROWS }, () => Array(COLS).fill(1))
const fill = ([x, y, w, h], v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) G[j][i] = v }
ROOMS.forEach((r) => fill(r, 0)); PASS.forEach((r) => fill(r, 0)); FURN.forEach((r) => fill(r, 2))
function bfs(from, to) {
  const key = (x, y) => y * COLS + x
  const prev = new Map([[key(...from), null]]); const q = [from]
  while (q.length) {
    const [x, y] = q.shift(); if (x === to[0] && y === to[1]) break
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (G[ny]?.[nx] !== 0 || prev.has(key(nx, ny))) continue
      prev.set(key(nx, ny), [x, y]); q.push([nx, ny])
    }
  }
  const path = []; let c = to
  while (c) { path.unshift(c); c = prev.get(key(...c)) }
  const out = []
  for (let i = 0; i < path.length; i++) { const a = path[i - 1], b = path[i], n = path[i + 1]; if (!a || !n || (a[0] !== n[0] && a[1] !== n[1])) out.push(b) }
  return out
}

const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })

// ── one match: host page + 5 socket clients ──
async function startMatch(browser, ctxOpts, tag) {
  const ctx = await browser.newContext(ctxOpts)
  const H = await ctx.newPage(); H.setDefaultTimeout(8000)
  const errs = []
  H.on('pageerror', (e) => errs.push(e.message))
  await H.goto(BASE, { waitUntil: 'domcontentloaded' })
  await H.fill('[data-testid="join-name-input"]', `TEST${tag}`)
  await until(async () => H.isEnabled('[data-testid="create-room-btn"]'))
  await H.click('[data-testid="create-room-btn"]')
  await until(async () => /lobby/.test(H.url()))
  await sleep(400)
  const code = (await st(H)).join.roomCode
  const hostId = (await st(H)).join.playerId
  const socks = []
  const pos = {}
  for (let i = 0; i < 5; i++) {
    const s = await client()
    s.info = { faction: null }
    s.on('ROLE_ASSIGNED', (d) => { s.info.faction = d.faction })
    s.on('GAME_STARTED', (d) => d.players.forEach((p) => { pos[p.id] = p.position }))
    s.on('MATCH_STATE', (d) => { if (i === 0) d.players.forEach((p) => { pos[p.id] = p.position }) })
    s.on('PLAYER_MOVED', (d) => { pos[d.playerId] = d.position })
    const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST${tag}${i}`, avatar: i })
    s.pid = r.data && r.data.playerId
    socks.push(s)
  }
  await sleep(600)
  await H.click('[data-testid="start-game-btn"]')
  await until(async () => (await st(H)).game.role, 10000, 100)
  const role = (await st(H)).game.role.faction
  return { ctx, H, socks, pos, hostId, role, errs, code }
}
async function endMatch(m) {
  for (const s of m.socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
  await m.ctx.close().catch(() => {})
}

async function walkStraight(m, tx, ty, range = 10) {
  for (let n = 0; n < 30; n++) {
    const p = m.pos[m.hostId]
    const dx = tx - p.x, dy = ty - p.y
    if (Math.abs(dx) <= range && Math.abs(dy) <= range) return true
    const horiz = Math.abs(dx) > range
    const key = horiz ? (dx > 0 ? 'KeyD' : 'KeyA') : dy > 0 ? 'KeyS' : 'KeyW'
    const dist = horiz ? Math.abs(dx) : Math.abs(dy)
    await m.H.keyboard.down(key)
    await sleep(Math.max(40, Math.min(600, ((dist - range / 2) / SPEED) * 1000)))
    await m.H.keyboard.up(key)
    await sleep(160)
  }
  return false
}
async function goTile(m, tx, ty, finalRange = 12) {
  const p = m.pos[m.hostId]
  const path = bfs([Math.floor(p.x / T), Math.floor(p.y / T)], [tx, ty])
  for (const [k, [x, y]] of path.entries()) await walkStraight(m, x * T + 16, y * T + 16, k === path.length - 1 ? finalRange : 4)
  return m.pos[m.hostId]
}
// socket client walks (server-validated speed: 8u / 60ms)
async function sockWalk(m, s, target) {
  let p = { ...m.pos[s.pid] }
  const path = bfs([Math.floor(p.x / T), Math.floor(p.y / T)], [Math.floor(target.x / T), Math.floor(target.y / T)]).map(([x, y]) => ({ x: x * T + 16, y: y * T + 16 }))
  for (const wp of [...path, target]) {
    for (;;) {
      const dx = wp.x - p.x, dy = wp.y - p.y, d = Math.hypot(dx, dy)
      if (d < 0.5) break
      const step = Math.min(8, d)
      p = { x: p.x + (dx / d) * step, y: p.y + (dy / d) * step }
      s.emit('PLAYER_MOVED', { position: p, facing: 'down' })
      await sleep(60)
    }
  }
  m.pos[s.pid] = p
  await sleep(200)
}

const clusterInfo = (H) => H.evaluate(() => {
  const c = document.querySelector('[data-testid="action-cluster"]')
  if (!c) return null
  const btns = [...c.querySelectorAll('button[data-testid^="action-"]')].map((b) => {
    const r = b.getBoundingClientRect()
    return { id: b.dataset.testid.replace('action-', ''), w: Math.round(r.width), h: Math.round(r.height), cx: r.x + r.width / 2, cy: r.y + r.height / 2, primary: !!b.closest('.is-primary'), disabled: b.disabled, title: b.title, aria: b.getAttribute('aria-label'), label: b.querySelector('.cluster-btn__label')?.textContent, key: b.querySelector('.cluster-btn__key')?.textContent, opacity: getComputedStyle(b).opacity }
  })
  return { btns, z: getComputedStyle(c).zIndex }
})

// geometry: union of cluster parts vs other HUD elements
async function layoutCheck(H, label) {
  const g = await H.evaluate(() => {
    const vw = innerWidth, vh = innerHeight
    const parts = [...document.querySelectorAll('[data-testid="action-cluster"] button, [data-testid="action-cluster"] .cluster-btn__key')].map((e) => e.getBoundingClientRect())
    if (!parts.length) return null
    const u = { l: Math.min(...parts.map((r) => r.left)), t: Math.min(...parts.map((r) => r.top)), r: Math.max(...parts.map((r) => r.right)), b: Math.max(...parts.map((r) => r.bottom)) }
    const others = {}
    for (const id of ['hud-tasks', 'hud-players', 'news-ticker', 'controls-legend', 'interaction-prompt', 'joystick', 'phone-top-bar', 'phone-progress-chip', 'task-progress-text', 'ghost-chat', 'leak-banner']) {
      const e = document.querySelector(`[data-testid="${id}"]`)
      if (!e || !e.offsetParent && getComputedStyle(e).position !== 'fixed') continue
      const r = e.getBoundingClientRect(); if (!r.width) continue
      const hits = parts.filter((p) => p.left < r.right && p.right > r.left && p.top < r.bottom && p.bottom > r.top).length
      others[id] = { box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], hits }
    }
    // also progress bars inside hud
    const minBtn = Math.min(...[...document.querySelectorAll('[data-testid="action-cluster"] button')].map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)))
    return { vw, vh, union: u, wPct: (((u.r - u.l) / vw) * 100).toFixed(1), hPct: (((u.b - u.t) / vh) * 100).toFixed(1), rightGap: Math.round(vw - u.r), bottomGap: Math.round(vh - u.b), minBtn: Math.round(minBtn), others, overflow: document.documentElement.scrollWidth > vw }
  })
  if (!g) { rec(`${label}: cluster present`, false); return null }
  rec(`${label}: all buttons >= 44px`, g.minBtn >= 44, `min ${g.minBtn}px`)
  rec(`${label}: cluster bottom-right`, g.rightGap >= 0 && g.rightGap < 40 && g.bottomGap >= 0 && g.bottomGap < 40 && g.union.l > g.vw / 2 && g.union.t > g.vh / 3, `rightGap ${g.rightGap}, bottomGap ${g.bottomGap}, union ${JSON.stringify(g.union)}`)
  const hit = Object.entries(g.others).filter(([, v]) => v.hits)
  rec(`${label}: no overlap with HUD`, hit.length === 0, `hits: ${JSON.stringify(hit)} | checked: ${Object.keys(g.others).join(',')}`)
  console.log(`${label}: cluster ${g.wPct}% x ${g.hPct}% of viewport ${g.vw}x${g.vh}; overflow=${g.overflow}`)
  return g
}

function arcCheck(info, label, expectPrimary, expectSecondary) {
  const p = info.btns.find((b) => b.primary)
  const sec = info.btns.filter((b) => !b.primary)
  rec(`${label}: primary is ${expectPrimary}`, p && p.id === expectPrimary, p && p.id)
  rec(`${label}: secondaries = ${expectSecondary.join(',')}`, JSON.stringify(sec.map((b) => b.id)) === JSON.stringify(expectSecondary), sec.map((b) => b.id))
  rec(`${label}: primary largest`, p && sec.every((b) => p.w > b.w), `primary ${p && p.w}px, secondaries ${sec.map((b) => b.w).join('/')}`)
  const ang = sec.map((b) => { let a = (Math.atan2(-(b.cy - p.cy), b.cx - p.cx) * 180) / Math.PI; if (a < 0) a += 360; return Math.round(a) })
  const n = sec.length, exp = sec.map((_, i) => (n > 1 ? 90 + (i * 90) / (n - 1) : 135))
  rec(`${label}: arc angles 90..180`, ang.every((a, i) => Math.abs(a - exp[i]) <= 3), `got ${ang.join(',')} expected ${exp.map(Math.round).join(',')}`)
  // no button overlap within cluster
  let ov = 0
  for (let i = 0; i < info.btns.length; i++) for (let j = i + 1; j < info.btns.length; j++) {
    const a = info.btns[i], b = info.btns[j]
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) < (a.w + b.w) / 2 - 1) ov++
  }
  rec(`${label}: buttons do not overlap each other`, ov === 0, `${ov} overlapping pairs`)
}

async function viewportSuite(m, label) {
  for (const [w, h] of [[1280, 720], [1024, 600]]) {
    await m.H.setViewportSize({ width: w, height: h }); await sleep(500)
    await layoutCheck(m.H, `${label} ${w}x${h}`)
    await SHOT(m.H, `${label}_${w}x${h}`)
  }
  await m.H.setViewportSize({ width: 1280, height: 720 }); await sleep(400)
}

// ── GOVERNMENT ──
async function govRun(m) {
  const H = m.H
  // during role reveal: disabled with Meeting in progress
  const rr = await clusterInfo(H)
  if (rr) rec('gov ROLE_ASSIGNMENT: buttons disabled "Meeting in progress"', rr.btns.every((b) => b.disabled && /Meeting in progress/.test(b.title)), rr.btns.map((b) => b.title))
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 14000, 100)
  await sleep(900)
  const info = await clusterInfo(H)
  rec('gov: cluster has only use/report/emergency', JSON.stringify(info.btns.map((b) => b.id).sort()) === JSON.stringify(['emergency', 'report', 'use']), info.btns.map((b) => b.id))
  arcCheck(info, 'gov', 'use', ['report', 'emergency'])
  console.log('gov buttons', JSON.stringify(info.btns.map(({ id, w, title, label, key, opacity, disabled }) => ({ id, w, title, label, key, opacity, disabled }))))
  rec('gov: semi-transparent', info.btns.every((b) => Number(b.opacity) < 1), info.btns.map((b) => b.opacity))
  rec('gov: title==aria-label with reason', info.btns.every((b) => b.title === b.aria) && /Use — Move closer to interact/.test(info.btns.find((b) => b.id === 'use').title) && /Report — No body nearby/.test(info.btns.find((b) => b.id === 'report').title), info.btns.map((b) => b.title))
  await viewportSuite(m, 'gov')

  // disabled click does nothing
  await H.click('[data-testid="action-report"]', { force: true }); await sleep(600)
  rec('gov: disabled report click does nothing', (await st(H)).game.match.state === 'PLAYING')

  // walk to ls-motion (15,3)
  mark('gov walk to station')
  await goTile(m, 15, 3)
  await until(async () => !(await H.isDisabled('[data-testid="action-use"]')), 3000)
  const useEnabled = !(await H.isDisabled('[data-testid="action-use"]'))
  rec('gov: use enabled near station', useEnabled, await H.getAttribute('[data-testid="action-use"]', 'title'))
  await layoutCheck(H, 'gov 1280x720 with prompt')
  await SHOT(H, 'gov_prompt')

  // mouse click use -> modal + timer
  await H.click('[data-testid="action-use"]')
  const opened = await until(async () => H.isVisible('[data-testid="task-modal"]'), 3000, 100)
  const tOpen = Date.now()
  rec('gov: click action-use opens task modal', !!opened)
  const active = await H.evaluate(() => document.activeElement?.dataset?.testid || document.activeElement?.tagName)
  rec('gov: focus not on action button after click', !/^action-/.test(active || ''), active)
  const s1 = await H.textContent('[data-testid="task-timer-seconds"]').catch(() => null)
  rec('gov: task-timer visible starting ~15s', await H.isVisible('[data-testid="task-timer"]') && /^(15|14)s$/.test(s1 || ''), s1)
  // z-index: modal covers cluster
  const cover = await H.evaluate(() => {
    const b = document.querySelector('[data-testid="action-use"]').getBoundingClientRect()
    const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
    return { top: e?.className?.toString?.().slice(0, 60), inCluster: !!e?.closest('[data-testid="action-cluster"]') }
  })
  rec('gov: task modal covers cluster', !cover.inCluster, cover)
  await sleep(4000)
  const s5 = await H.textContent('[data-testid="task-timer-seconds"]').catch(() => null)
  rec('gov: timer counting down', /^(11|10)s$/.test(s5 || ''), `after ~4s: ${s5}`)
  await SHOT(H, 'gov_task_timer')
  await sleep(6500)
  const low = await H.getAttribute('[data-testid="task-timer"]', 'class').catch(() => '')
  rec('gov: timer is-low <=5s', /is-low/.test(low || ''), low)
  const closed = await until(async () => !(await H.isVisible('[data-testid="task-modal"]')), 8000, 100)
  const elapsed = (Date.now() - tOpen) / 1000
  const fb = await H.textContent('[data-testid="action-feedback"]').catch(() => null)
  rec('gov: modal auto-closes at 15s', closed && elapsed > 13.5 && elapsed < 16.5, `closed after ${elapsed.toFixed(1)}s`)
  rec('gov: feedback Time\'s up', /Time's up — try the task again/.test(fb || ''), fb)
  await SHOT(H, 'gov_timeup')
  // toast placement above cluster
  const tb = await H.evaluate(() => { const t = document.querySelector('[data-testid="action-feedback"]')?.getBoundingClientRect(); const bs = [...document.querySelectorAll('[data-testid="action-cluster"] button')].map((b) => b.getBoundingClientRect().top); return t && { bottom: t.bottom, minTop: Math.min(...bs), right: innerWidth - t.right } })
  if (tb) rec('gov: feedback toast sits above cluster', tb.bottom <= tb.minTop, tb)

  // E hotkey opens task, Escape closes
  await sleep(500)
  await H.keyboard.press('KeyE')
  rec('gov: E hotkey opens task', !!(await until(async () => H.isVisible('[data-testid="task-modal"]'), 3000, 100)))
  await H.keyboard.press('Escape'); await sleep(400)
  rec('gov: Escape closes task', !(await H.isVisible('[data-testid="task-modal"]')))

  // mouse click -> Escape -> Space should not refire use
  await H.click('[data-testid="action-use"]')
  await until(async () => H.isVisible('[data-testid="task-modal"]'), 3000, 100)
  await H.keyboard.press('Escape'); await sleep(400)
  const act2 = await H.evaluate(() => document.activeElement?.dataset?.testid || document.activeElement?.tagName)
  await H.keyboard.press('Space'); await sleep(600)
  const refired = await H.isVisible('[data-testid="task-modal"]')
  rec('gov: Space after mouse click does not re-trigger use', !refired && !/^action-/.test(act2 || ''), `activeElement=${act2}, modal reopened=${refired}`)
  await H.keyboard.press('Enter'); await sleep(500)
  rec('gov: Enter after mouse click does not re-trigger use', !(await H.isVisible('[data-testid="task-modal"]')))
  if (await H.isVisible('[data-testid="task-modal"]')) { await H.keyboard.press('Escape'); await sleep(300) }

  // emergency via button
  const em = await clusterInfo(H)
  const emb = em.btns.find((b) => b.id === 'emergency')
  rec('gov: emergency available', !emb.disabled, emb.title)
  await H.click('[data-testid="action-emergency"]')
  const met = await until(async () => { const s = (await st(H)).game.match?.state; return s && s !== 'PLAYING' && s }, 4000, 100)
  rec('gov: click action-emergency starts meeting', /MEETING_TRANSITION|DISCUSSION/.test(met || ''), met)
  // wait meeting end: 3 + 30 + 10 + 6
  mark('gov waiting meeting to end')
  const tm = Date.now()
  await until(async () => (await st(H)).game.match?.state === 'DISCUSSION', 6000, 200)
  const td = Date.now()
  await until(async () => (await st(H)).game.match?.state === 'VOTING', 40000, 200)
  const tv = Date.now()
  await until(async () => (await st(H)).game.match?.state === 'VOTE_RESULTS', 20000, 200)
  const tr = Date.now()
  rec('gov UI: discussion ~30s, voting ~10s', Math.abs((tv - td) / 1000 - 30) < 1.5 && Math.abs((tr - tv) / 1000 - 10) < 1.5, `discussion ${((tv - td) / 1000).toFixed(1)}s, voting ${((tr - tv) / 1000).toFixed(1)}s`)
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 15000, 200)
  await sleep(1500)
  // emergency cooldown number vs server-derived
  const ec = await H.evaluate(() => { const s = window.__netagiri.store.getState(); const b = document.querySelector('[data-testid="action-emergency"]'); return { title: b.title, cd: document.querySelector('[data-testid="action-emergency-cooldown"]')?.textContent, at: s.game.match.emergencyAvailableAt } })
  rec('gov: emergency cooldown shown (~75s) with sweep', /Meeting — Cooldown: (7[3-5])s/.test(ec.title) && /^(7[3-5])s$/.test(ec.cd || ''), ec)

  // deep socket kills host
  mark('gov: deep socket kills host')
  const killer = m.socks.find((s) => s.info.faction === 'DEEP_STATE')
  await sockWalk(m, killer, m.pos[m.hostId])
  let kr
  for (let i = 0; i < 40; i++) {
    await sockWalk(m, killer, m.pos[m.hostId])
    kr = await call(killer, 'PLAYER_ELIMINATE_REQUEST', { targetId: m.hostId })
    if (kr.ok) break
    await sleep(1000)
  }
  rec('gov: host eliminated by deep socket', kr && kr.ok, kr)
  await until(async () => H.isVisible('[data-testid="eliminated-banner"]'), 4000)
  await sleep(500)
  const dead = await clusterInfo(H)
  rec('gov dead: all buttons disabled with eliminated reason', dead.btns.every((b) => b.disabled && /You are eliminated|You have been eliminated/.test(b.title)), dead.btns.map((b) => b.title))
  await SHOT(H, 'gov_dead')
}

// ── DEEP STATE ──
async function deepRun(m) {
  const H = m.H
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 14000, 100)
  await sleep(900)
  const info = await clusterInfo(H)
  arcCheck(info, 'deep', 'eliminate', ['sabotage', 'leak', 'use', 'report', 'emergency'])
  console.log('deep buttons', JSON.stringify(info.btns.map(({ id, w, title, label, key, disabled }) => ({ id, w, title, label, key, disabled }))))
  // cooldown vs eliminationReadyAt
  const cd = await H.evaluate(async () => {
    const s = window.__netagiri.store.getState()
    const b = document.querySelector('[data-testid="action-eliminate"]')
    return { title: b.title, cd: document.querySelector('[data-testid="action-eliminate-cooldown"]')?.textContent, readyAt: s.game.eliminationReadyAt, sweep: !!b.querySelector('.cluster-btn__sweep'), cooling: b.classList.contains('is-cooling') }
  })
  const offs = await H.evaluate(() => (window.__netagiri.clockOffset ? window.__netagiri.clockOffset() : null))
  const m1 = /Eliminate — Cooldown: (\d+)s/.exec(cd.title)
  rec('deep: eliminate title shows cooldown', !!m1 && cd.sweep && cd.cooling, cd)
  rec('deep: cooldown number == title seconds', m1 && cd.cd === `${m1[1]}s`, `${cd.cd} vs ${m1 && m1[1]}`)
  // server-derived: initial 18s from PLAYING; ~17s after 0.9s
  rec('deep: cooldown ~ initial 18s', m1 && Number(m1[1]) >= 14 && Number(m1[1]) <= 18, m1 && m1[1])
  await viewportSuite(m, 'deep')
  await SHOT(H, 'deep_cluster')
  // compare later with derived from the socket-client clock: compute secondsUntil in page
  const cmp = await H.evaluate(() => {
    const s = window.__netagiri.store.getState(); const t = document.querySelector('[data-testid="action-eliminate-cooldown"]')?.textContent
    return { text: t, readyAt: s.game.eliminationReadyAt }
  })
  const srvNowEst = await (async () => { const s = m.socks[0]; const r = await call(s, 'TIME_SYNC', { clientTime: Date.now() }).catch(() => null); return r })()
  console.log('deep cooldown cmp', JSON.stringify(cmp), 'TIME_SYNC', JSON.stringify(srvNowEst))
  if (srvNowEst && srvNowEst.data && srvNowEst.data.serverNow && cmp.text) {
    const derived = Math.ceil((cmp.readyAt - srvNowEst.data.serverNow) / 1000)
    rec('deep: cooldown matches server-derived seconds (±1)', Math.abs(derived - parseInt(cmp.text)) <= 1, `ui ${cmp.text}, derived ${derived}`)
  }

  // disabled eliminate click does nothing
  await H.click('[data-testid="action-eliminate"]', { force: true }); await sleep(300)
  rec('deep: disabled eliminate click no-op', (await st(H)).game.match.players.every((p) => p.alive))

  // walk to station: use + leak enabled
  mark('deep walk to station')
  await goTile(m, 15, 3)
  await sleep(500)
  const nearSt = await clusterInfo(H)
  const u = nearSt.btns.find((b) => b.id === 'use'), lk = nearSt.btns.find((b) => b.id === 'leak'), sb = nearSt.btns.find((b) => b.id === 'sabotage')
  rec('deep: use + leak enabled at station; sabotage disabled (Go to the power panel)', !u.disabled && !lk.disabled && sb.disabled && /Go to the power panel/.test(sb.title), [u.title, lk.title, sb.title])
  await layoutCheck(H, 'deep 1280x720 with prompt')
  await H.click('[data-testid="action-use"]')
  rec('deep: click action-use opens (fake) task modal', !!(await until(async () => H.isVisible('[data-testid="task-modal"]'), 3000, 100)))
  rec('deep: task timer visible', await H.isVisible('[data-testid="task-timer"]'))
  await H.keyboard.press('Escape'); await sleep(300)

  // walk to a gov socket, wait cooldown, Q kills
  const victim = m.socks.find((s) => s.info.faction === 'GOVERNMENT')
  const vp = m.pos[victim.pid]
  mark('deep walk to victim')
  await goTile(m, Math.floor(vp.x / T), Math.floor(vp.y / T), 14)
  await walkStraight(m, vp.x, vp.y, 12)
  await until(async () => !(await H.isDisabled('[data-testid="action-eliminate"]')), 20000, 200)
  const en = await H.getAttribute('[data-testid="action-eliminate"]', 'title')
  rec('deep: eliminate enabled near target after cooldown', !(await H.isDisabled('[data-testid="action-eliminate"]')), en)
  await H.keyboard.press('KeyQ')
  const killed = await until(async () => (await st(H)).game.match.bodies.length > 0, 3000, 100)
  rec('deep: Q hotkey eliminates', !!killed)
  await sleep(600)
  const cd2 = await H.evaluate(() => ({ t: document.querySelector('[data-testid="action-eliminate"]').title, c: document.querySelector('[data-testid="action-eliminate-cooldown"]')?.textContent }))
  rec('deep: post-kill cooldown ~35s shown', /Cooldown: (3[3-5])s/.test(cd2.t) && /^(3[3-5])s$/.test(cd2.c || ''), cd2)
  await SHOT(H, 'deep_after_kill')
  const rp = await clusterInfo(H)
  rec('deep: report enabled near body', !rp.btns.find((b) => b.id === 'report').disabled, rp.btns.find((b) => b.id === 'report').title)
  await H.keyboard.press('Space')
  const met = await until(async () => { const s = (await st(H)).game.match?.state; return s !== 'PLAYING' && s }, 3000, 100)
  rec('deep: SPACE reports body -> meeting', !!met, met)
}

// ── PHONE ──
async function phoneRun(m) {
  const H = m.H
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 14000, 100)
  await sleep(900)
  const info = await clusterInfo(H)
  rec(`phone (${m.role}): full role cluster`, m.role === 'DEEP_STATE' ? info.btns.length === 6 : info.btns.length === 3, info.btns.map((b) => b.id))
  await layoutCheck(H, `phone 390x844 ${m.role}`)
  await SHOT(H, `phone_${m.role}`)
  await goTile(m, 15, 3)
  await sleep(500)
  await layoutCheck(H, `phone 390x844 ${m.role} with prompt`)
  await SHOT(H, `phone_${m.role}_prompt`)
  await H.tap('[data-testid="action-use"]').catch(async () => H.click('[data-testid="action-use"]'))
  rec('phone: tap use opens task', !!(await until(async () => H.isVisible('[data-testid="task-modal"]'), 3000, 100)))
  const cover = await H.evaluate(() => { const b = document.querySelector('[data-testid="action-use"]').getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!e?.closest('[data-testid="action-cluster"]') })
  rec('phone: modal covers cluster', !cover)
  await SHOT(H, 'phone_task')
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  const desk = { viewport: { width: 1280, height: 720 } }
  const want = MODE === 'all' ? ['gov', 'deep', 'phone'] : [MODE]
  try {
    for (const w of want) {
      const need = w === 'gov' ? 'GOVERNMENT' : w === 'deep' ? 'DEEP_STATE' : null
      let m
      for (let a = 0; a < 8; a++) {
        m = await startMatch(browser, w === 'phone' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : desk, `C${w.slice(0, 2)}${a}`)
        mark(`${w} attempt ${a}: role ${m.role}`)
        if (!need || m.role === need) break
        await endMatch(m); m = null
      }
      if (!m) { rec(`${w}: got role`, false); continue }
      try {
        if (w === 'gov') await govRun(m)
        else if (w === 'deep') await deepRun(m)
        else await phoneRun(m)
      } catch (e) { rec(`${w} script error`, false, e.message) }
      if (m.errs.length) console.log(`${w} PAGEERRORS`, m.errs)
      await endMatch(m)
    }
  } catch (e) {
    rec('script error', false, e.message)
  } finally {
    await browser.close()
    const f = results.filter((r) => !r[1])
    console.log(`\nRESULT ${results.length - f.length}/${results.length} passed`)
    f.forEach((r) => console.log('  FAILED', r[0], JSON.stringify(r[2])))
    process.exit(0)
  }
})()
