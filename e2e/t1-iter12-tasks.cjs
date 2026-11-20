/**
 * T1 iteration 12: task-system rework UI (HUD circles, per-game modals, Deep State ops list).
 * viewport overlap + sizes, z-index vs task modal) + 15s task mini-game timer UI.
 *   node e2e/t1-iter12-tasks.cjs <baseUrl> [gov|deep]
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
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter12_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})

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

const TASK_TILE = { G1: [4, 4], G2: [33, 4], G3: [5, 18], G4: [7, 22], G5: [16, 17], G6: [36, 22] }
const FREQ = { G1: 3, G2: 2, G3: 3, G4: 2, G5: 3, G6: 2 }
const LABEL = { G1: 'Approve the Budget', G2: 'Pass the Bill', G3: 'Organize Files', G4: 'Verify Records', G5: 'Restore Power', G6: 'Repair Communications' }
const DLABEL = { D1: 'Leak the Budget', D2: 'Rig the Coalition', D3: 'Misfile the Documents', D4: 'Forge the Manifesto', D5: 'Cross the Wires', D6: 'Bug the Microphones' }
const ALLIANCE_SOLUTIONS = [
  [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0]],
  [[2, 0], [1, 0], [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [3, 4], [2, 4], [1, 4], [0, 4]]]
const HINT = { 'Internet in every village': 'FREE WI-FI', 'Power to every home': 'FREE BIJLI', 'Work for every youth': 'JOBS', 'Clean taps for all': 'FREE WATER' }
const DOCS = { BUDGET: ['Annual Budget Estimates', 'Tax Revenue Ledger', 'Rupee Spending Plan', 'Finance Bill Draft'], DEFENCE: ['Border Patrol Orders', 'Army Supply Memo', 'Naval Fleet Report', 'Air Defence Brief'], WELFARE: ['Rural Health Scheme', 'Pension Payout List', 'School Meal Programme', 'Housing Aid Register'] }
const tid = (s) => `[data-testid="${s}"]`
const row = (H, id) => H.evaluate((id) => { const e = document.querySelector(`[data-testid="${id}"]`); if (!e) return null; return { done: +e.dataset.done, freq: +e.dataset.frequency, aria: e.getAttribute('aria-label'), circles: e.querySelectorAll('.task-circle').length, filled: e.querySelectorAll('.task-circle.is-filled').length, doneTag: !!e.querySelector('.task-row__done'), strike: getComputedStyle(e.querySelector('.task-row__label')).textDecorationLine } }, id)

async function openAt(m, id) {
  await goTile(m, ...TASK_TILE[id], 10)
  const prompt = await until(async () => (await m.H.textContent(tid('interaction-prompt')).catch(() => null)), 4000)
  await m.H.keyboard.press('KeyE')
  const ok = await until(async () => m.H.isVisible(tid('task-modal')), 4000)
  return { prompt, ok }
}
async function solveOpen(H) {
  const g = (await st(H)).game
  const pz = g.activePuzzle
  await sleep(1200)
  if (pz.type === 'RESTORE_POWER') for (const s of pz.sources) { await H.click(tid(`wire-source-${s.label}`)); await H.click(tid(`wire-target-${s.label}`)) }
  else if (pz.type === 'FILE_SORT') for (const d of pz.docs) { const f = Object.keys(DOCS).find((k) => DOCS[k].includes(d.title)); await H.click(tid(`file-doc-${d.id}`)); await H.click(tid(`file-folder-${f}`)) }
  else if (pz.type === 'MANIFESTO_STAMP') for (const b of pz.boxes) { const s = pz.stamps.find((x) => x.label === HINT[b.hint]); await H.click(tid(`manifesto-stamp-${s.id}`)); await H.click(tid(`manifesto-box-${b.id}`)) }
  else if (pz.type === 'ALLIANCE_JODO') for (const [r, c] of ALLIANCE_SOLUTIONS[pz.layoutId]) await H.click(tid(`alliance-cell-${r}-${c}`))
  else if (pz.type === 'MIC_SAMBHALO') {
    const end = Date.now() + 14000
    while (Date.now() < end && await H.isVisible(tid('mic-game')).catch(() => false)) {
      const pts = await H.$$eval('[data-testid^="mic-item-"].is-good', (es) => es.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2 + 3] }).filter(([, y]) => y > 0))
      for (const [x, y] of pts) await H.mouse.click(x, y)
      await sleep(120)
    }
  }
  const fb = await until(async () => { const t = await H.textContent(tid('action-feedback')).catch(() => null); return t && /Done|complete/.test(t) ? t : null }, 5000, 80)
  const closed = !(await H.isVisible(tid('task-modal')).catch(() => false))
  return { fb, closed, type: pz.type }
}

async function govFlow(m) {
  const { H, socks } = m
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 12000)
  await sleep(800)
  await H.screenshot({ path: '/app/.screenshots/iter12_gov_hud.jpeg', quality: 40, type: 'jpeg' })
  for (const id of Object.keys(FREQ)) {
    const r = await row(H, `task-item-${id}`)
    rec(`HUD row ${id}`, r && r.freq === FREQ[id] && r.circles === FREQ[id] && r.filled === 0 && r.aria === `${LABEL[id]}: 0 of ${FREQ[id]} done`, r)
  }
  rec('progress text 0/15', /^0\/15/.test(await H.textContent(tid('task-progress-text'))), await H.textContent(tid('task-progress-text')))
  rec('no ops tab for gov', !(await H.$(tid('hud-tab-ops'))))
  // socket gov client does G2 via socket → host HUD updates (TASK_PROGRESS fan-out)
  const sg = socks.find((s) => s.info.faction === 'GOVERNMENT')
  const sockTask = (async () => {
    await sockWalk(m, sg, { x: TASK_TILE.G2[0] * T + 16, y: TASK_TILE.G2[1] * T + 16 })
    const o = await call(sg, 'TASK_OPENED', { taskId: 'G2' }); await sleep(1700)
    return call(sg, 'TASK_COMPLETED', { taskId: 'G2', token: o.data.token, payload: { path: ALLIANCE_SOLUTIONS[o.data.puzzle.layoutId] } })
  })()

  // G1 Jumla: timer 20s, basket, M/Z/H no-ops + no movement, timeout → fresh puzzle
  let o = await openAt(m, 'G1')
  rec('G1 prompt label', o.prompt && o.prompt.includes('Approve the Budget'), o.prompt)
  rec('G1 jumla modal', o.ok && await H.isVisible(tid('jumla-game')), (await st(H)).game.activeTitle)
  rec('G1 timer 20s', /^(20|19)s$/.test(await H.textContent(tid('task-timer-seconds'))), await H.textContent(tid('task-timer-seconds')))
  const bl = () => H.$eval(tid('jumla-basket'), (e) => parseFloat(e.style.left))
  const b0 = await bl(); await H.keyboard.down('ArrowRight'); await sleep(500); await H.keyboard.up('ArrowRight'); const b1 = await bl()
  await H.keyboard.down('ArrowLeft'); await sleep(900); await H.keyboard.up('ArrowLeft'); const b2 = await bl()
  const box = await (await H.$(tid('jumla-game'))).boundingBox()
  await H.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.7); await sleep(300); const b3 = await bl()
  rec('jumla basket arrows + mouse', b1 > b0 && b2 < b1 && b3 > 70, { b0, b1, b2, b3 })
  const score = await H.textContent(tid('jumla-score')); rec('jumla-score visible', /\/8/.test(score), score)
  const p0 = { ...m.pos[m.hostId] }
  const tc0 = await H.evaluate(() => document.querySelectorAll('[data-testid]').length)
  for (const k of ['KeyM', 'KeyZ', 'KeyH']) { await H.keyboard.press(k); await sleep(200) }
  await H.keyboard.down('KeyW'); await sleep(500); await H.keyboard.up('KeyW'); await sleep(300)
  const p1 = m.pos[m.hostId]
  rec('M/Z/H/W ignored while task open', Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1 && await H.isVisible(tid('task-modal')), { p0, p1, tc0, tc1: await H.evaluate(() => document.querySelectorAll('[data-testid]').length), zoom: (await st(H)).game.zoom })
  const tok0 = (await st(H)).game.activeToken
  const to = await until(async () => H.isVisible(tid('task-timeout')), 24000, 250)
  await sleep(800)
  const tok1 = (await st(H)).game.activeToken
  rec('timeout message + fresh puzzle', to && (await H.textContent(tid('task-timeout'))) === "Time's up — Try again" && tok1 && tok1 !== tok0, { tok0, tok1 })
  await H.screenshot({ path: '/app/.screenshots/iter12_jumla_timeout.jpeg', quality: 40, type: 'jpeg' })
  await H.click(tid('modal-close')); await sleep(300)
  rec('close button closes modal', !(await H.isVisible(tid('task-modal')).catch(() => false)))
  const sr = await sockTask
  rec('socket G2 completed', sr && sr.ok, sr)
  await sleep(500)
  const r2 = await row(H, 'task-item-G2')
  rec('host HUD updated from other client TASK_PROGRESS', r2 && r2.done === 1 && r2.filled === 1, r2)

  // G3 File sort, G4 manifesto (wrong mapping first), G5 restore power x? , G6 mic
  for (const id of ['G3', 'G4', 'G5', 'G6']) {
    o = await openAt(m, id)
    const g = (await st(H)).game
    rec(`${id} modal title`, o.ok && g.activeTitle === LABEL[id] && (await H.textContent('.px-modal__title, .px-modal h2').catch(() => '')).includes(LABEL[id]), g.activeTitle)
    const secs = await H.textContent(tid('task-timer-seconds'))
    rec(`${id} timer`, secs === `${g.activePuzzle.durationMs / 1000}s` || secs === `${g.activePuzzle.durationMs / 1000 - 1}s`, secs)
    if (id === 'G4') {
      const pz = g.activePuzzle
      await sleep(1100)
      const wrong = pz.stamps.slice(1).concat(pz.stamps[0])
      for (const [i, b] of pz.boxes.entries()) { await H.click(tid(`manifesto-stamp-${wrong[i].id}`)); await H.click(tid(`manifesto-box-${b.id}`)) }
      const err = await until(async () => H.textContent(tid('task-error')).catch(() => null), 3000)
      await sleep(300)
      const filled = await H.$$eval('.manifesto__box.is-filled', (e) => e.length)
      rec('manifesto wrong mapping → error + reset', err && /Incorrect/.test(err) && filled === 0, { err, filled })
    }
    const res = await solveOpen(H)
    rec(`${id} solved via UI → modal closed + Done 1/${FREQ[id]}`, res.closed && res.fb === `Done 1/${FREQ[id]}`, res)
    const r = await row(H, `task-item-${id}`)
    rec(`${id} HUD circle filled`, r && r.done === 1 && r.filled === 1 && r.aria === `${LABEL[id]}: 1 of ${FREQ[id]} done`, r)
    await sleep(300)
  }
  // G6 again → full row Done + strike
  o = await openAt(m, 'G6')
  const res = await solveOpen(H)
  const r6 = await row(H, 'task-item-G6')
  rec('G6 2/2 Done + strike-through', res.fb === 'Done 2/2' && r6.doneTag && r6.filled === 2 && /line-through/.test(r6.strike), { res, r6 })
  // G2 alliance (PM office) to finish row via UI
  o = await openAt(m, 'G2')
  rec('alliance cells/undo/clear present', await H.isVisible(tid('alliance-undo')) && await H.isVisible(tid('alliance-clear')) && await H.isVisible(tid('alliance-cell-0-0')))
  await H.click(tid('alliance-cell-0-0')).catch(() => {}); await H.click(tid('alliance-clear'))
  const ra = await solveOpen(H)
  rec('G2 alliance via clicks auto-submits → Done 2/2', ra.closed && ra.fb === 'Done 2/2', ra)
  const txt = await H.textContent(tid('task-progress-text'))
  rec('progress text 7/15', /^7\/15/.test(txt), txt)
  await H.screenshot({ path: '/app/.screenshots/iter12_gov_after.jpeg', quality: 40, type: 'jpeg' })
}

async function deepFlow(m) {
  const { H } = m
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 12000)
  await sleep(800)
  await H.click(tid('hud-tab-ops'))
  await sleep(300)
  rec('deep-task-list visible', await H.isVisible(tid('deep-task-list')))
  for (const [i, id] of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'].entries()) {
    const r = await row(H, `deep-task-item-${id}`); const f = FREQ[`G${i + 1}`]
    rec(`deep row ${id}`, r && r.freq === f && r.circles === f && r.done === 0 && r.aria === `${DLABEL[id]}: 0 of ${f} done`, r)
  }
  await H.screenshot({ path: '/app/.screenshots/iter12_deep_ops.jpeg', quality: 40, type: 'jpeg' })
  const o = await openAt(m, 'G5')
  rec('deep prompt shows D label', o.prompt && o.prompt.includes('Cross the Wires') && !o.prompt.includes('Restore Power'), o.prompt)
  rec('deep modal title D label', (await st(H)).game.activeTitle === 'Cross the Wires')
  const res = await solveOpen(H)
  rec('deep solve → Done 1/3', res.closed && res.fb === 'Done 1/3', res)
  await sleep(400)
  const r = await row(H, 'deep-task-item-D5')
  rec('deep D5 circle filled', r && r.done === 1 && r.filled === 1, r)
  rec('progress unchanged 0/15', /^0\/15/.test(await H.textContent(tid('task-progress-text'))))
  await H.click(tid('hud-tab-gov')); await sleep(200)
  const g5 = await row(H, 'task-item-G5')
  rec('gov G5 unchanged for deep completion', g5 && g5.done === 0, g5)
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  const want = MODE === 'deep' ? 'DEEP_STATE' : 'GOVERNMENT'
  let m = null
  for (let i = 0; i < 6; i++) {
    m = await startMatch(browser, { viewport: { width: 1920, height: 800 } }, `${MODE[0]}${i}`)
    if (m.role === want) break
    await endMatch(m); m = null
  }
  if (!m) { rec('got role', false, want); process.exit(1) }
  mark(`role ${m.role}`)
  try { MODE === 'deep' ? await deepFlow(m) : await govFlow(m) } catch (e) { rec('exception', false, e.message) }
  rec('no page errors', m.errs.length === 0, m.errs)
  await endMatch(m); await browser.close()
  const f = results.filter((r) => !r[1])
  console.log(`\nRESULT ${results.length - f.length}/${results.length} passed`, f.map((x) => x[0]))
  process.exit(0)
})()
