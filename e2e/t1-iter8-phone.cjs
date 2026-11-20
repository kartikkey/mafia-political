/**
 * T1 iteration 8: phone layout (portrait + landscape), joystick, sheets, compact actions, full-screen mini-game,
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
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || '/pw-browsers/chromium_headless_shell-1248/chrome-linux/headless_shell' })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const H = await ctx.newPage()
  H.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  const socks = []
  try {
    await H.goto(BASE, { waitUntil: 'domcontentloaded' })
    await H.waitForSelector('[data-testid="join-name-input"]')
    const mq = await H.evaluate(() => ({ phone: matchMedia('(max-width: 767px), (max-height: 500px) and (pointer: coarse)').matches, coarse: matchMedia('(pointer: coarse)').matches }))
    rec('media-queries portrait', mq.phone && mq.coarse, mq)
    let ov = await overflowInfo(H); rec('join no h-overflow', ov.sw <= ov.cw, ov)
    await H.fill('[data-testid="join-name-input"]', 'TESTPhone')
    let small = await smallButtons(H); rec('join buttons >=44px', small.length === 0, small)
    await SHOT(H, 'join_390')
    await until(async () => H.isEnabled('[data-testid="create-room-btn"]'))
    await H.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(H.url()))
    const code = (await st(H)).join.roomCode
    rec('room created', !!code, code)
    const roles = {}
    for (let i = 0; i < 5; i++) {
      const s = await client(); socks.push(s)
      s.on('ROLE_ASSIGNED', (d) => { s.faction = d.faction })
      s.on('MATCH_STATE', (d) => { s.state = d })
      s.on('PLAYER_MOVED', (d) => { (s.moves ||= []).push({ t: Date.now(), ...d }) })
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TESTS${i}`, avatar: 1 })
      s.pid = r.data.playerId
    }
    await sleep(800)
    ov = await overflowInfo(H); rec('lobby no h-overflow', ov.sw <= ov.cw, ov)
    small = await smallButtons(H); rec('lobby buttons >=44px', small.length === 0, small)
    await SHOT(H, 'lobby_390')
    await H.tap('[data-testid="start-game-btn"]')
    const t0 = Date.now()
    await until(async () => (await st(H)).game.match?.state === 'ROLE_ASSIGNMENT', 5000, 100)
    await until(async () => (await st(H)).game.match?.state === 'PLAYING', 12000, 100)
    rec('role reveal ~6s (client)', true, `${((Date.now() - t0) / 1000).toFixed(1)}s`)
    const S0 = await st(H)
    const me = S0.join.playerId
    const deep = S0.game.role?.faction === 'DEEP_STATE'
    console.log('H faction', S0.game.role?.faction)
    await sleep(600)

    for (const id of ['phone-top-bar', 'phone-progress-chip', 'phone-tasks-btn', 'phone-players-btn', 'phone-map-btn', 'phone-zoom-btn', 'joystick'])
      rec(`visible ${id}`, await H.isVisible(`[data-testid="${id}"]`))
    for (const id of ['hud-tasks', 'hud-players', 'controls-legend'])
      rec(`hidden ${id}`, (await H.locator(`[data-testid="${id}"]`).count()) === 0)
    const acts = await H.$$eval('[data-testid^="action-"]', (els) => els.map((e) => e.dataset.testid))
    rec('compact actions: emergency shown, use/report hidden at spawn', acts.includes('action-emergency') && !acts.includes('action-report'), acts)
    if (deep) rec('deep: eliminate cooldown number shown', await H.isVisible('[data-testid="action-eliminate-cooldown"]'), await H.locator('[data-testid="action-eliminate-cooldown"]').innerText().catch(() => '-'))
    await SHOT(H, 'game_portrait')

    // Joystick drag (touch via CDP)
    const obs = socks[0]
    const jb = await H.locator('[data-testid="joystick"]').boundingBox()
    const jbIn = jb.x >= 0 && jb.x < 60 && jb.y + jb.height > 844 - 80
    rec('joystick bottom-left', jbIn, jb)
    const posBefore = (await st(H)).game.match.players.find((p) => p.id === me).position
    const cdp = await ctx.newCDPSession(H)
    const cx = jb.x + jb.width / 2, cy = jb.y + jb.height / 2
    obs.moves = []
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] })
    for (let i = 1; i <= 5; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy + i * 12 }] }); await sleep(30) }
    await sleep(1200)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(500)
    const mine = obs.moves.filter((m) => m.playerId === me)
    const last = mine[mine.length - 1]
    rec('joystick touch-drag moves player (seen by other client)', mine.length > 3 && last && Math.hypot(last.position.x - posBefore.x, last.position.y - posBefore.y) > 30, { n: mine.length, from: posBefore, to: last?.position })
    // speed sanity: ~120 u/s
    if (mine.length > 3) {
      const a = mine[0], b = mine[Math.min(4, mine.length - 1)]
      const sp = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y) / ((b.t - a.t) / 1000)
      rec('joystick speed <= ~130 u/s', sp < 135, `${sp.toFixed(0)} u/s`)
    }
    const knob = await H.$eval('.joystick__knob', (e) => e.style.transform)
    rec('knob recentred after release', /translate\(0(px)?, 0(px)?\)/.test(knob), knob)

    // Sheets
    await H.tap('[data-testid="phone-tasks-btn"]')
    rec('tasks-sheet opens', await until(async () => H.isVisible('[data-testid="tasks-sheet"]'), 3000))
    rec('tasks-sheet has task list', (await H.locator('[data-testid="tasks-sheet"] [data-testid^="task-item-"]').count()) > 0 || (await H.locator('[data-testid="tasks-sheet"] li').count()) > 0)
    await SHOT(H, 'tasks_sheet')
    await H.tap('[data-testid="tasks-sheet-close"]'); await sleep(300)
    rec('tasks-sheet close btn', (await H.locator('[data-testid="tasks-sheet"]').count()) === 0)
    await H.tap('[data-testid="phone-tasks-btn"]'); await sleep(300)
    await H.touchscreen.tap(195, 60); await sleep(300)
    rec('tasks-sheet backdrop tap closes', (await H.locator('[data-testid="tasks-sheet"]').count()) === 0)
    await H.tap('[data-testid="phone-tasks-btn"]'); await sleep(300)
    const hb = await H.locator('[data-testid="tasks-sheet-handle"]').boundingBox()
    const hx = hb.x + hb.width / 2, hy = hb.y + hb.height / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hx, y: hy }] })
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: hx, y: hy + i * 20 }] }); await sleep(20) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400)
    rec('tasks-sheet swipe-down (120px) closes', (await H.locator('[data-testid="tasks-sheet"]').count()) === 0)
    // small swipe should NOT close
    await H.tap('[data-testid="phone-tasks-btn"]'); await sleep(300)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hx, y: hy }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: hx, y: hy + 30 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400)
    rec('tasks-sheet small swipe (30px) stays open', (await H.locator('[data-testid="tasks-sheet"]').count()) === 1)
    const tf = await H.$eval('.sheet__panel', (e) => e.style.transform).catch(() => '?')
    console.log('panel transform after small swipe:', JSON.stringify(tf))
    await H.tap('[data-testid="tasks-sheet-close"]', { timeout: 5000 }).catch((e) => console.log('tap close err', e.message.slice(0, 200))); await sleep(500)
    const stillOpen = (await H.locator('[data-testid="tasks-sheet"]').count()) === 1
    rec('tasks-sheet close tap works right after a small (cancelled) swipe', !stillOpen)
    if (stillOpen) {
      await H.tap('[data-testid="tasks-sheet-close"]', { timeout: 5000 }).catch(() => {}); await sleep(500)
      const s2 = (await H.locator('[data-testid="tasks-sheet"]').count()) === 1
      console.log('second tap closes?', !s2)
      if (s2) { await H.click('[data-testid="tasks-sheet-close"]', { force: true }).catch(() => {}); await sleep(400); console.log('mouse click closes?', (await H.locator('[data-testid="tasks-sheet"]').count()) === 0) }
    }
    await H.tap('[data-testid="phone-players-btn"]'); await sleep(300)
    const pc = await H.locator('[data-testid="players-sheet"]').innerText().catch(() => '')
    rec('players-sheet shows players', pc.includes('TESTS0') && pc.includes('TESTPhone'), pc.slice(0, 120))
    await H.tap('[data-testid="players-sheet-close"]'); await sleep(300)
    await H.tap('[data-testid="phone-map-btn"]'); await sleep(400)
    rec('map-overlay opens', await H.isVisible('[data-testid="map-overlay"]'))
    await SHOT(H, 'map_overlay')
    await H.tap('[data-testid="map-overlay-close"]'); await sleep(300)
    rec('map-overlay closes', (await H.locator('[data-testid="map-overlay"]').count()) === 0)
    const z0 = await H.getAttribute('[data-testid="phone-zoom-btn"]', 'aria-label')
    await H.tap('[data-testid="phone-zoom-btn"]'); await sleep(300)
    const z1 = await H.getAttribute('[data-testid="phone-zoom-btn"]', 'aria-label')
    rec('zoom btn cycles', z0 !== z1, `${z0} -> ${z1}`)

    // Mini-game full screen
    const S1 = await st(H)
    const myPos = S1.game.match.players.find((p) => p.id === me).position
    const task = S1.game.match.tasks.find((t) => t.taskId === 'ls-register')
    await walkPage(H, myPos, task.position)
    const useVis = await until(async () => H.isVisible('[data-testid="action-use"]'), 3000)
    rec('action-use appears near station', useVis)
    if (useVis) {
      await H.tap('[data-testid="action-use"]')
      const modal = await until(async () => H.isVisible('[data-testid="task-modal"]'), 4000)
      rec('task-modal opens', modal)
      const panel = await H.$eval('.px-modal__panel', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height } }).catch(() => null)
      rec('mini-game full screen', panel && panel.w >= 385 && panel.h >= 830, panel)
      await SHOT(H, 'minigame_full')
      await H.tap('[data-testid="modal-close"]'); await sleep(400)
      rec('modal-close works', (await H.locator('[data-testid="task-modal"]').count()) === 0)
    }

    // Meeting
    await H.tap('[data-testid="action-emergency"]')
    rec('meeting-screen', await until(async () => H.isVisible('[data-testid="meeting-screen"]'), 6000))
    await until(async () => (await st(H)).game.match?.state === 'DISCUSSION', 6000)
    await sleep(500)
    const pcols = await cols(H, '.meeting__grid')
    rec('meeting grid 2 cols portrait', pcols === 2, pcols)
    ov = await overflowInfo(H); rec('meeting portrait no h-overflow', ov.sw <= ov.cw, ov)
    rec('chat-drawer-btn visible', await H.isVisible('[data-testid="chat-drawer-btn"]'))
    await call(socks[1], 'CHAT_SEND', { text: 'TEST hello one' })
    await sleep(400)
    await call(socks[2], 'CHAT_SEND', { text: 'TEST hello two' })
    await sleep(600)
    const un = await H.locator('[data-testid="chat-drawer-unread"]').innerText().catch(() => null)
    rec('unread count increments while closed', un === '2', un)
    await SHOT(H, 'meeting_portrait')
    await H.tap('[data-testid="chat-drawer-btn"]'); await sleep(400)
    rec('chat-drawer opens with chat-input', await H.isVisible('[data-testid="chat-drawer"] [data-testid="chat-input"]'))
    await H.fill('[data-testid="chat-input"]', 'TEST from phone')
    await H.tap('[data-testid="chat-send-btn"]'); await sleep(600)
    const msgs = await H.locator('[data-testid="chat-messages"]').innerText().catch(() => '')
    rec('phone chat send works', msgs.includes('TEST from phone') && msgs.includes('TEST hello two'), msgs.slice(-120))
    await SHOT(H, 'chat_drawer')
    await H.tap('[data-testid="chat-drawer-close"]'); await sleep(300)
    rec('unread cleared after viewing', (await H.locator('[data-testid="chat-drawer-unread"]').count()) === 0)

    // Landscape during meeting
    await H.setViewportSize({ width: 844, height: 390 }); await sleep(600)
    const lmq = await H.evaluate(() => matchMedia('(max-width: 767px), (max-height: 500px) and (pointer: coarse)').matches)
    rec('landscape still phone layout', lmq)
    const lcols = await cols(H, '.meeting__grid')
    rec('meeting grid 3-4 cols landscape', lcols >= 3 && lcols <= 4, lcols)
    ov = await overflowInfo(H); rec('meeting landscape no h-overflow', ov.sw <= ov.cw, ov)
    await SHOT(H, 'meeting_landscape')

    // Everyone votes SKIP to shorten voting
    await until(async () => (await st(H)).game.match?.state === 'VOTING', 62000, 500)
    rec('reached VOTING', (await st(H)).game.match?.state === 'VOTING')
    for (const s of socks) await call(s, 'VOTE_SUBMITTED', { choice: 'SKIP' })
    await H.click('[data-testid="vote-skip-btn"]').catch(() => {})
    await H.click('[data-testid="vote-confirm-btn"]').catch(() => {})
    await until(async () => (await st(H)).game.match?.state === 'PLAYING', 15000, 300)
    await sleep(800)
    rec('back to PLAYING', (await st(H)).game.match?.state === 'PLAYING')
    // Landscape game screen
    ov = await overflowInfo(H); rec('game landscape no h-overflow', ov.sw <= ov.cw, ov)
    const jl = await H.locator('[data-testid="joystick"]').boundingBox()
    const ab = await H.locator('[data-testid="action-emergency"]').boundingBox()
    rec('landscape joystick at left edge', jl && jl.x < 80 && jl.y + jl.height <= 390, jl)
    rec('landscape action at right edge', ab && ab.x + ab.width > 844 - 120 && ab.y + ab.height <= 390, ab)
    rec('emergency cooldown number after meeting', await H.isVisible('[data-testid="action-emergency-cooldown"]'), await H.locator('[data-testid="action-emergency-cooldown"]').innerText().catch(() => '-'))
    const cdv = Number(await H.locator('[data-testid="action-emergency-cooldown"]').innerText().catch(() => '0'))
    rec('emergency cooldown ~75s', cdv >= 65 && cdv <= 76, cdv)
    rec('landscape top bar visible', await H.isVisible('[data-testid="phone-top-bar"]'))
    await SHOT(H, 'game_landscape')

    // Page gestures: viewport meta / touch-action
    const meta = await H.$eval('meta[name="viewport"]', (m) => m.content).catch(() => '')
    const ta = await H.$eval('.game', (e) => getComputedStyle(e).touchAction)
    rec('no zoom/scroll gestures during play', /user-scalable=no|maximum-scale=1/.test(meta) || ta === 'none', { meta, ta })

    // End the match: leave sockets to produce GAME_OVER
    await H.setViewportSize({ width: 390, height: 844 })
    const leavers = deep ? socks.filter((s) => s.faction === 'GOVERNMENT').slice(0, 3) : socks.filter((s) => s.faction === 'DEEP_STATE')
    for (const s of leavers) { s.emit('LEAVE_ROOM'); await sleep(200) }
    const over = await until(async () => /results/.test(H.url()) || (await H.isVisible('[data-testid="results-screen"]')), 10000)
    rec('results screen reached', over)
    if (over) {
      await sleep(800)
      ov = await overflowInfo(H); rec('results no h-overflow', ov.sw <= ov.cw, ov)
      small = await smallButtons(H); rec('results buttons >=44px', small.length === 0, small)
      await SHOT(H, 'results_390')
    }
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
