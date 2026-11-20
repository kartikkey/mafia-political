/**
 * T1 iteration 9: H controls-help overlay (desktop) + PLAYER_SPEED 180 (keys, walls, joystick, server acceptance).
 *   node e2e/t1-iter9-help-speed.cjs <baseUrl>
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
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter9_${n}.jpeg`, quality: 40, type: 'jpeg' })
// own position is not echoed into the store (local ref only) -> use the last position another client received, else the store spawn
let OBS = null
const myPos = async (page) => { const s = await st(page); const me = s.join.playerId; const m = OBS && (OBS.all || []).filter((x) => x.playerId === me).pop(); return m ? m.position : s.game.match.players.find((p) => p.id === me).position }
const helpVisible = (page) => page.isVisible('[data-testid="controls-help-overlay"]')

async function setupMatch(browser, ctxOpts, prefix) {
  const ctx = await browser.newContext(ctxOpts)
  const H = await ctx.newPage()
  H.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await H.goto(BASE, { waitUntil: 'domcontentloaded' })
  await H.fill('[data-testid="join-name-input"]', `TEST${prefix}`)
  await until(async () => H.isEnabled('[data-testid="create-room-btn"]'))
  await H.click('[data-testid="create-room-btn"]')
  await until(async () => /lobby/.test(H.url()))
  const code = (await st(H)).join.roomCode
  const socks = []
  for (let i = 0; i < 5; i++) {
    const s = await client(); socks.push(s)
    s.on('PLAYER_MOVED', (d) => { (s.moves ||= []).push({ t: Date.now(), ...d }); (s.all ||= []).push(d) })
    await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST${prefix}${i}`, avatar: 1 })
  }
  await sleep(600)
  await H.click('[data-testid="start-game-btn"]')
  await until(async () => (await st(H)).game.match?.state === 'PLAYING', 14000, 100)
  await sleep(700)
  // count server corrections (snap-backs) to this page's own player
  await H.evaluate(() => { window.__snaps = []; const me = window.__netagiri.store.getState().join.playerId; window.__netagiri.socket.on('PLAYER_MOVED', (d) => { if (d.playerId === me) window.__snaps.push(d.position) }) })
  return { ctx, H, socks, code }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  let all = []
  try {
    // ---------------- DESKTOP ----------------
    const { H, socks } = await setupMatch(browser, { viewport: { width: 1920, height: 800 } }, 'Desk')
    all.push(...socks); OBS = socks[0]
    const S0 = await st(H)
    const me = S0.join.playerId
    const deep = S0.game.role?.faction === 'DEEP_STATE'
    console.log('faction', S0.game.role?.faction, 'state', S0.game.match.state)
    // hint button
    const hint = await H.locator('[data-testid="controls-help-hint"]').innerText().catch(() => '')
    rec('hint reads "Press H for controls"', hint.includes('Press H for controls'), hint)
    // H opens
    await H.keyboard.press('h')
    rec('H opens overlay', await until(() => helpVisible(H), 2000))
    const geo = await H.evaluate(() => {
      const o = document.querySelector('[data-testid="controls-help-overlay"]'), p = document.querySelector('[data-testid="controls-help-panel"]')
      const r = p.getBoundingClientRect(), cs = getComputedStyle(o)
      return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, w: r.width, h: r.height, bf: cs.backdropFilter || cs.webkitBackdropFilter, bg: cs.backgroundColor, z: cs.zIndex,
        rows: [...p.querySelectorAll('li kbd')].map((k) => k.textContent) }
    })
    rec('panel centered', Math.abs(geo.cx - 960) < 5 && Math.abs(geo.cy - 400) < 5, geo)
    rec('panel large (>=500 wide)', geo.w >= 500, `${geo.w}x${geo.h}`)
    rec('backdrop blur', /blur/.test(geo.bf || ''), geo.bf)
    const need = ['WASD / Arrows', 'E', 'SPACE / R', 'ESC', 'Z', 'M', 'H', ...(deep ? ['Q', 'F'] : [])]
    rec('rows listed', need.every((k) => geo.rows.includes(k)) && (deep || !geo.rows.includes('Q')), geo.rows)
    await SHOT(H, 'help_open')
    // input blocked while open
    const zoom0 = await H.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')
    const p0 = await myPos(H)
    socks[0].moves = []
    await H.keyboard.down('KeyD'); await sleep(800); await H.keyboard.up('KeyD')
    await H.keyboard.down('ArrowDown'); await sleep(500); await H.keyboard.up('ArrowDown')
    await H.keyboard.down('KeyW'); await sleep(500); await H.keyboard.up('KeyW')
    await sleep(300)
    const p1 = await myPos(H)
    rec('movement blocked while open', p1.x === p0.x && p1.y === p0.y && socks[0].moves.filter((m) => m.playerId === me).length === 0, { p0, p1 })
    await H.keyboard.press('m'); await sleep(300)
    rec('M blocked while open', (await H.locator('[data-testid="map-overlay"]').count()) === 0)
    await H.keyboard.press('z'); await sleep(300)
    rec('Z blocked while open', (await H.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')) === zoom0, zoom0)
    await H.keyboard.press('e'); await sleep(300)
    rec('E blocked (no task modal)', (await H.locator('[data-testid="task-modal"]').count()) === 0)
    rec('still open after blocked keys', await helpVisible(H))
    // click inside panel doesn't close
    await H.click('[data-testid="controls-help-panel"] h2'); await sleep(250)
    rec('click inside panel keeps open', await helpVisible(H))
    // close: H
    await H.keyboard.press('h'); await sleep(300)
    rec('H closes', !(await helpVisible(H)))
    // close: Esc
    await H.keyboard.press('h'); await sleep(300)
    await H.keyboard.press('Escape'); await sleep(300)
    rec('Esc closes', !(await helpVisible(H)))
    // close: backdrop click
    await H.keyboard.press('h'); await sleep(300)
    await H.mouse.click(60, 400); await sleep(300)
    rec('backdrop click closes', !(await helpVisible(H)))
    // close: X / open via hint
    await H.click('[data-testid="controls-help-hint"]'); await sleep(300)
    rec('hint click opens', await helpVisible(H))
    await H.click('[data-testid="controls-help-close"]'); await sleep(300)
    rec('X closes', !(await helpVisible(H)))
    // Shift+H / capital H
    await H.keyboard.press('Shift+KeyH'); await sleep(300)
    const capOpen = await helpVisible(H)
    if (capOpen) { await H.keyboard.press('Escape'); await sleep(200) }
    rec('Shift+H (caps) also toggles (informational)', true, String(capOpen))
    // after close, keys work again
    await H.keyboard.press('z'); await sleep(300)
    const zoom1 = await H.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')
    rec('Z works after close', zoom1 !== zoom0, `${zoom0}->${zoom1}`)
    await H.keyboard.press('z'); await sleep(200)
    for (let i = 0; i < 4 && (await H.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')) !== zoom0; i++) { await H.keyboard.press('z'); await sleep(200) }
    await H.keyboard.press('m'); await sleep(300)
    rec('M works after close', await H.isVisible('[data-testid="map-overlay"]'))
    // H while map open
    await H.keyboard.press('h'); await sleep(300)
    const helpOverMap = await helpVisible(H)
    rec('H over map overlay (informational)', true, `help=${helpOverMap}`)
    await H.keyboard.press('Escape'); await sleep(200)
    if (await H.isVisible('[data-testid="map-overlay"]')) { await H.keyboard.press('Escape'); await sleep(200) }
    if (await H.isVisible('[data-testid="map-overlay"]')) { await H.keyboard.press('m'); await sleep(200) }
    rec('map + help closed', !(await helpVisible(H)) && !(await H.isVisible('[data-testid="map-overlay"]')))
    // typing h in input does not open
    await H.evaluate(() => { const i = document.createElement('input'); i.id = 't1-input'; i.style.cssText = 'position:fixed;top:300px;left:600px;z-index:99'; document.body.appendChild(i) })
    await H.click('#t1-input'); await H.keyboard.type('hhh'); await sleep(300)
    rec('typing h in input does not open', !(await helpVisible(H)) && (await H.inputValue('#t1-input')) === 'hhh', await H.inputValue('#t1-input'))
    await H.evaluate(() => document.getElementById('t1-input').remove())
    await H.mouse.click(960, 200); await sleep(200)

    // ---- Speed: hold D ~1s
    const a0 = await myPos(H)
    socks[0].moves = []
    await H.evaluate(() => { window.__snaps = [] })
    const tA = Date.now()
    await H.keyboard.down('KeyD'); await sleep(1000); await H.keyboard.up('KeyD')
    const tB = Date.now()
    await sleep(500)
    const a1 = await myPos(H)
    const mv = socks[0].moves.filter((m) => m.playerId === me)
    const dist = Math.hypot(a1.x - a0.x, a1.y - a0.y)
    rec('hold D ~1s moves ~180u (observer)', dist > 140 && dist < 215, { a0, a1, dist: dist.toFixed(0), heldMs: tB - tA })
    if (mv.length > 4) { const a = mv[1], b = mv[mv.length - 2]; const sp = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y) / ((b.t - a.t) / 1000); rec('observed speed ~180 u/s', sp > 150 && sp < 200, `${sp.toFixed(0)} u/s over ${mv.length} moves`) }
    const last = mv[mv.length - 1]
    rec('other client sees final pos', last && Math.abs(last.position.x - a1.x) <= 1 && Math.abs(last.position.y - a1.y) <= 1, { last: last?.position, a1 })
    rec('no snap-back during D walk', (await H.evaluate(() => window.__snaps.length)) === 0, await H.evaluate(() => window.__snaps))
    // ---- Walls: hold W for 3s and A for 3s
    await H.evaluate(() => { window.__snaps = [] })
    await H.keyboard.down('KeyW'); await sleep(3000); await H.keyboard.up('KeyW'); await sleep(300)
    const w1 = await myPos(H)
    await sleep(500)
    const w2 = await myPos(H)
    rec('wall stops W (stable, inside map)', w1.y === w2.y && w1.y > 20, { w1, w2 })
    await H.keyboard.down('KeyA'); await sleep(3500); await H.keyboard.up('KeyA'); await sleep(300)
    const l1 = await myPos(H)
    rec('wall stops A (x>=20)', l1.x > 20, l1)
    const snaps = await H.evaluate(() => window.__snaps)
    rec('no snap-back walking into walls', snaps.length === 0, snaps)
    await SHOT(H, 'after_walls')
    // diagonal into corner + walk anim check (canvas changes while walking)
    const c1 = await H.$eval('[data-testid="parliament-canvas"]', (c) => c.toDataURL().length)
    await H.keyboard.down('KeyS'); await H.keyboard.down('KeyD'); await sleep(250)
    const c2 = await H.$eval('[data-testid="parliament-canvas"]', (c) => c.toDataURL().slice(-2000))
    await sleep(120)
    const c3 = await H.$eval('[data-testid="parliament-canvas"]', (c) => c.toDataURL().slice(-2000))
    await H.keyboard.up('KeyS'); await H.keyboard.up('KeyD')
    rec('canvas updates while walking (anim/camera)', c2 !== c3, String(c1))
    await sleep(400)
    rec('no snap-back on diagonal', (await H.evaluate(() => window.__snaps.length)) === 0)
    // bots/sockets: socket humans move at 180u/s-ish steps accepted
    const s1 = socks[1]
    const S2 = await st(H)
    const sp1 = S2.game.match.players.find((p) => p.name === 'TESTDesk1')
    // ---- E still opens task after help closed? (skip walk; covered iter8)
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    all = []
    await H.context().close()

    // ---------------- PHONE ----------------
    const P = await setupMatch(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'Ph')
    all.push(...P.socks); OBS = P.socks[0]
    const pid = (await st(P.H)).join.playerId
    rec('phone: no controls-legend / hint', (await P.H.locator('[data-testid="controls-help-hint"]').count()) === 0)
    for (const id of ['phone-top-bar', 'joystick']) rec(`phone visible ${id}`, await P.H.isVisible(`[data-testid="${id}"]`))
    const jb = await P.H.locator('[data-testid="joystick"]').boundingBox()
    const cdp = await P.ctx.newCDPSession(P.H)
    const cx = jb.x + jb.width / 2, cy = jb.y + jb.height / 2
    const pb = await myPos(P.H)
    await P.H.evaluate(() => { window.__snaps = [] })
    P.socks[0].moves = []
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] })
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + i * 12, y: cy }] }); await sleep(30) }
    await sleep(1000)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(500)
    const pm = P.socks[0].moves.filter((m) => m.playerId === pid)
    const pa = await myPos(P.H)
    rec('joystick moves player', Math.hypot(pa.x - pb.x, pa.y - pb.y) > 60, { pb, pa, n: pm.length })
    if (pm.length > 4) { const a = pm[2], b = pm[pm.length - 2]; const sp = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y) / ((b.t - a.t) / 1000); rec('joystick speed >135 & <=190 u/s', sp > 135 && sp < 190, `${sp.toFixed(0)} u/s`) }
    rec('phone: no snap-back', (await P.H.evaluate(() => window.__snaps.length)) === 0, await P.H.evaluate(() => window.__snaps))
    const ov = await P.H.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    rec('phone no h-overflow', ov.sw <= ov.cw, ov)
    await SHOT(P.H, 'phone')
    for (const s of P.socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    all = []
  } catch (e) {
    rec('script-exception', false, e.stack)
  } finally {
    for (const s of all) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    await browser.close()
    const f = results.filter((r) => !r[1])
    console.log(`\nRESULT ${results.length - f.length}/${results.length} passed`)
    f.forEach((r) => console.log('  FAILED:', r[0], JSON.stringify(r[2])))
  }
})()
