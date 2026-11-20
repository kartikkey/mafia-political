/**
 * T1 iteration 8: desktop regression for, joystick, sheets, compact actions, full-screen mini-game,
 * meeting grid/chat drawer, Join/Lobby/Results at 390px.
 *   node e2e/t1-iter8-phone.cjs <baseUrl>
 */
const { chromium } = require('playwright')
const { io } = require('/app/frontend/node_modules/socket.io-client')
const BASE = process.argv[2]
const results = []
const rec = (name, ok, note = '') => { results.push([name, !!ok, note]); console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] ${typeof note === 'string' ? note : JSON.stringify(note)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const st = (page) => page.evaluate(() => window.__netagiri.store.getState())
async function until(fn, ms = 10000, step = 150) {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(step) }
  return null
}
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter8_${n}.jpeg`, quality: 40, type: 'jpeg' })

// grid port (backend/game/shared.py) for BFS
const COLS = 40, ROWS = 26, T = 32
const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(1))
const fill = ([x0, y0, w, h], v) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) grid[y][x] = v }
;[[1, 1, 10, 9], [14, 1, 12, 11], [29, 1, 10, 9], [1, 15, 10, 10], [14, 15, 25, 10]].forEach((r) => fill(r, 0))
;[[1, 12, 38, 2], [5, 10, 2, 2], [19, 12, 2, 1], [33, 10, 2, 2], [5, 14, 2, 1], [19, 14, 2, 1], [33, 14, 2, 1], [11, 4, 3, 2], [26, 4, 3, 2]].forEach((r) => fill(r, 0))
;[[19, 2, 2, 1], [16, 5, 3, 1], [21, 5, 3, 1], [16, 8, 3, 1], [21, 8, 3, 1], [3, 3, 3, 1], [32, 3, 4, 1], [2, 17, 1, 6], [9, 17, 1, 6], [24, 19, 3, 2]].forEach((r) => fill(r, 2))
const solid = (x, y) => x < 0 || y < 0 || x >= COLS || y >= ROWS || grid[y][x] !== 0
function path(a, b) {
  const s = [Math.floor(a.x / T), Math.floor(a.y / T)], g = [Math.floor(b.x / T), Math.floor(b.y / T)]
  const key = (c) => c.join(','), prev = { [key(s)]: null }, q = [s]
  while (q.length) {
    const c = q.shift(); if (key(c) === key(g)) break
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [c[0] + dx, c[1] + dy]; if (solid(...n) || key(n) in prev) continue; prev[key(n)] = c; q.push(n) }
  }
  const out = []; let c = g
  while (c && key(c) !== key(s)) { out.unshift({ x: c[0] * T + 16, y: c[1] * T + 16 }); c = prev[key(c)] }
  return out
}
// walk the page's own player via its socket, then force a snap-back so the client adopts the server position
async function walkPage(page, from, to) {
  const pts = [...path(from, to), to]
  let pos = { ...from }
  for (const wp of pts) {
    for (;;) {
      const dx = wp.x - pos.x, dy = wp.y - pos.y, d = Math.hypot(dx, dy)
      if (d < 0.5) break
      const step = Math.min(7, d)
      pos = { x: pos.x + (dx / d) * step, y: pos.y + (dy / d) * step }
      await page.evaluate((p) => window.__netagiri.socket.emit('PLAYER_MOVED', { position: p, facing: 'down' }), pos)
      await sleep(70)
    }
  }
  await sleep(150)
  await page.evaluate(() => window.__netagiri.socket.emit('PLAYER_MOVED', { position: { x: 5, y: 5 }, facing: 'down' })) // wall -> snap-back
  await sleep(500)
  return pos
}
async function overflowInfo(page) {
  return page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
}
async function smallButtons(page) {
  return page.evaluate(() => [...document.querySelectorAll('button, a.px-btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44)
    .map((b) => `${b.dataset.testid || b.textContent.trim().slice(0, 15)}:${Math.round(b.getBoundingClientRect().height)}`))
}
const cols = (page, sel) => page.evaluate((s) => { const g = document.querySelector(s); return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0 }, sel)


;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 800 } })
  const H = await ctx.newPage()
  H.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  const socks = []
  try {
    await H.goto(BASE, { waitUntil: 'domcontentloaded' })
    await H.fill('[data-testid="join-name-input"]', 'TESTDesk')
    await until(async () => H.isEnabled('[data-testid="create-room-btn"]'))
    await H.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(H.url()))
    const code = (await st(H)).join.roomCode
    for (let i = 0; i < 5; i++) {
      const s = await client(); socks.push(s)
      s.on('PLAYER_MOVED', (d) => { (s.moves ||= []).push({ t: Date.now(), ...d }) })
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TESTD${i}`, avatar: 1 })
    }
    await sleep(600)
    await H.click('[data-testid="start-game-btn"]')
    await until(async () => (await st(H)).game.match?.state === 'PLAYING', 12000, 100)
    await sleep(600)
    const mq = await H.evaluate(() => matchMedia('(max-width: 767px), (max-height: 500px) and (pointer: coarse)').matches)
    rec('desktop not phone layout', !mq)
    for (const id of ['hud-tasks', 'hud-players', 'controls-legend']) rec(`desktop visible ${id}`, await H.isVisible(`[data-testid="${id}"]`))
    for (const id of ['joystick', 'phone-top-bar']) rec(`desktop no ${id}`, (await H.locator(`[data-testid="${id}"]`).count()) === 0)
    const reasons = await H.$$eval('[data-testid$="-reason"]', (els) => els.map((e) => `${e.dataset.testid}=${e.textContent}`))
    rec('ActionBar reasons render', reasons.some((r) => r.includes('action-use-reason=Move closer')) && reasons.some((r) => r.startsWith('action-report-reason')), reasons)
    const keys = await H.$$eval('.round-btn__key', (els) => els.map((e) => e.textContent))
    rec('hotkey hints shown', keys.includes('E') && keys.includes('SPACE'), keys)
    await H.screenshot({ path: '/app/.screenshots/iter8_desktop.jpeg', quality: 40, type: 'jpeg' })
    // WASD
    const me = (await st(H)).join.playerId
    const p0 = (await st(H)).game.match.players.find((p) => p.id === me).position
    socks[0].moves = []
    await H.keyboard.down('KeyD'); await sleep(700); await H.keyboard.up('KeyD'); await sleep(400)
    const mv = socks[0].moves.filter((m) => m.playerId === me)
    const lp = mv[mv.length - 1]
    rec('WASD (D) moves player right', lp && lp.position.x > p0.x + 20, { from: p0, to: lp?.position, n: mv.length })
    if (mv.length > 3) { const a = mv[0], b = mv[Math.min(6, mv.length - 1)]; const sp = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y) / ((b.t - a.t) / 1000); rec('keyboard speed ~120 u/s', sp > 90 && sp < 135, `${sp.toFixed(0)} u/s`) }
    // hotkey E at station
    const S1 = await st(H)
    const myPos = S1.game.match.players.find((p) => p.id === me).position
    const task = S1.game.match.tasks.find((t) => t.taskId === 'ls-register')
    await walkPage(H, myPos, task.position)
    await until(async () => (await H.locator('[data-testid="interaction-prompt"]').innerText()).includes('Press E'), 3000)
    rec('desktop prompt "Press E"', (await H.locator('[data-testid="interaction-prompt"]').innerText().catch(() => '')).includes('Press E'))
    await H.keyboard.press('KeyE')
    rec('E hotkey opens task-modal', await until(async () => H.isVisible('[data-testid="task-modal"]'), 4000))
    const panel = await H.$eval('.px-modal__panel', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height } }).catch(() => null)
    rec('desktop modal NOT full screen', panel && panel.w < 1500, panel)
    await H.click('[data-testid="modal-close"]')
  } catch (e) {
    rec('script-exception', false, e.stack)
  } finally {
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    await browser.close()
    const f = results.filter((r) => !r[1])
    console.log(`\nRESULT ${results.length - f.length}/${results.length} passed`)
    f.forEach((r) => console.log('  FAILED:', r[0], JSON.stringify(r[2])))
  }
})()
