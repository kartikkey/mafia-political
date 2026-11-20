/**
 * T1 iteration 10: 6-player room cap UI (lobby count, room-full-note, join-error) + single-item controls legend.
 *   node e2e/t1-iter10-cap-legend.cjs <baseUrl>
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
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter10_${n}.jpeg`, quality: 40, type: 'jpeg' })
const txt = (p, sel) => p.textContent(sel).then((t) => (t || '').trim()).catch(() => null)

async function hostPage(browser, opts, name) {
  const ctx = await browser.newContext(opts)
  const H = await ctx.newPage()
  H.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await H.goto(BASE, { waitUntil: 'domcontentloaded' })
  await H.fill('[data-testid="join-name-input"]', name)
  await until(async () => H.isEnabled('[data-testid="create-room-btn"]'))
  await H.click('[data-testid="create-room-btn"]')
  await until(async () => /lobby/.test(H.url()))
  await sleep(500)
  return { ctx, H, code: (await st(H)).join.roomCode }
}

async function legendChecks(H, label) {
  const legend = H.locator('[data-testid="controls-legend"]')
  const vis = await legend.isVisible()
  rec(`${label}: legend visible`, vis)
  const lt = (await legend.textContent().catch(() => '')).replace(/\s+/g, ' ').trim()
  rec(`${label}: legend only hint text`, /Press H for controls/.test(lt) && !/WASD|Move|Zoom|Full map|Report/i.test(lt), lt)
  const kids = await H.evaluate(() => { const a = document.querySelector('[data-testid="controls-legend"]'); return a ? { buttons: a.querySelectorAll('button').length, lis: a.querySelectorAll('li').length, zoom: !!a.querySelector('[data-testid="zoom-toggle"]'), map: !!a.querySelector('[data-testid="map-toggle"]') } : null })
  rec(`${label}: legend has 1 button, no rows/zoom/map`, kids && kids.buttons === 1 && kids.lis === 0 && !kids.zoom && !kids.map, kids)
  const box = await legend.boundingBox()
  console.log('legend box', JSON.stringify(box))
  return vis
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  const all = []
  try {
    // ---------- LOBBY CAP UI ----------
    const { ctx, H, code } = await hostPage(browser, { viewport: { width: 1920, height: 1080 } }, 'TESTCapHost')
    rec('lobby count 1/6', (await txt(H, '[data-testid="lobby-player-count"]')) === '1/6 players', await txt(H, '[data-testid="lobby-player-count"]'))
    const title = await H.evaluate(() => [...document.querySelectorAll('*')].map((e) => e.childNodes.length === 1 && e.textContent).find((t) => t && /Members of Parliament/.test(t)))
    rec('panel title (1/6 players)', /Members of Parliament \(1\/6 players\)/.test(title || ''), title)
    rec('invite visible when not full', await H.isVisible('[data-testid="copy-invite-link-btn"]'))
    rec('room-full-note absent', (await H.locator('[data-testid="room-full-note"]').count()) === 0)
    const socks = []
    for (let i = 0; i < 5; i++) {
      const s = await client(); socks.push(s); all.push(s)
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TESTCap${i}`, avatar: i })
      if (!r.ok) console.log('join fail', i, r)
    }
    await until(async () => (await txt(H, '[data-testid="lobby-player-count"]')) === '6/6 players', 5000)
    rec('lobby count 6/6', (await txt(H, '[data-testid="lobby-player-count"]')) === '6/6 players')
    rec('room-full-note visible at 6 humans', await H.isVisible('[data-testid="room-full-note"]'), await txt(H, '[data-testid="room-full-note"]'))
    rec('invite hidden at 6 humans', (await H.locator('[data-testid="copy-invite-link-btn"]').count()) === 0)
    await SHOT(H, 'lobby_full')

    // 7th via UI join page (with invite link ?room=)
    const ctx2 = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
    const J = await ctx2.newPage()
    await J.goto(`${BASE}/?room=${code}`, { waitUntil: 'domcontentloaded' })
    await J.fill('[data-testid="join-name-input"]', 'TESTCapSeven')
    const codeVal = await J.inputValue('[data-testid="join-room-code-input"]')
    if (codeVal !== code) await J.fill('[data-testid="join-room-code-input"]', code)
    await until(async () => J.isEnabled('[data-testid="join-room-btn"]'))
    await J.click('[data-testid="join-room-btn"]')
    await until(async () => J.isVisible('[data-testid="join-error"]'), 5000)
    rec('join-error shows full message', (await txt(J, '[data-testid="join-error"]')) === 'Room is full (6/6 players)', await txt(J, '[data-testid="join-error"]'))
    rec('7th stays on join page', !/lobby/.test(J.url()), J.url())
    await SHOT(J, 'join_full')

    // leave frees slot -> invite back, then UI join succeeds
    await call(socks[4], 'LEAVE_ROOM', {})
    await until(async () => (await txt(H, '[data-testid="lobby-player-count"]')) === '5/6 players', 5000)
    rec('after leave 5/6 + invite back', (await txt(H, '[data-testid="lobby-player-count"]')) === '5/6 players' && await H.isVisible('[data-testid="copy-invite-link-btn"]') && (await H.locator('[data-testid="room-full-note"]').count()) === 0)
    await J.click('[data-testid="join-room-btn"]')
    rec('7th joins after slot freed', !!(await until(async () => /lobby/.test(J.url()), 6000)), J.url())
    await ctx2.close()
    await H.click('[data-testid="leave-room-btn"]').catch(() => {})
    for (const s of socks) s.disconnect()
    await ctx.close()

    // ---------- Host + bots: bot-filled room is not "full" ----------
    const B = await hostPage(browser, { viewport: { width: 1920, height: 1080 } }, 'TESTCapBot')
    await B.H.click('[data-testid="add-bots-btn"]')
    await until(async () => (await txt(B.H, '[data-testid="lobby-player-count"]')) === '6/6 players', 5000)
    rec('6/6 with bots: invite still visible', await B.H.isVisible('[data-testid="copy-invite-link-btn"]') && (await B.H.locator('[data-testid="room-full-note"]').count()) === 0)
    const hs = await client(); all.push(hs)
    const rj = await call(hs, 'JOIN_ROOM', { roomCode: B.code, name: 'TESTCapBH', avatar: 2 })
    await sleep(600)
    const lob = (await st(B.H)).lobby.lobby
    rec('human replaces bot (6 total, 4 bots)', rj.ok && lob.players.length === 6 && lob.players.filter((p) => p.isBot).length === 4, { ok: rj.ok, n: lob.players.length })

    // ---------- DESKTOP MATCH legend ----------
    await B.H.click('[data-testid="start-game-btn"]')
    await until(async () => (await st(B.H)).game.match?.state === 'PLAYING', 14000, 100)
    await sleep(900)
    const H2 = B.H
    await legendChecks(H2, 'desktop')
    await SHOT(H2, 'desktop_legend')
    await H2.click('[data-testid="controls-help-hint"]'); await sleep(300)
    rec('click hint opens help overlay', await H2.isVisible('[data-testid="controls-help-overlay"]'))
    const rows = await H2.evaluate(() => [...document.querySelectorAll('[data-testid="controls-help-overlay"] kbd')].map((k) => k.textContent))
    rec('overlay lists full controls', rows.some((r) => /WASD/.test(r)) && rows.includes('Z') && rows.includes('M'), rows)
    await H2.keyboard.press('h'); await sleep(300)
    rec('H closes overlay', !(await H2.isVisible('[data-testid="controls-help-overlay"]')))
    await H2.keyboard.press('h'); await sleep(300)
    rec('H opens overlay', await H2.isVisible('[data-testid="controls-help-overlay"]'))
    await H2.keyboard.press('Escape'); await sleep(300)
    if (await H2.isVisible('[data-testid="controls-help-overlay"]')) { await H2.keyboard.press('h'); await sleep(300) }
    const z0 = await H2.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')
    await H2.keyboard.press('z'); await sleep(300)
    const z1 = await H2.getAttribute('[data-testid="parliament-canvas"]', 'data-zoom')
    rec('Z zooms', z0 !== z1, `${z0}->${z1}`)
    await H2.keyboard.press('m'); await sleep(300)
    rec('M opens map', await H2.isVisible('[data-testid="map-overlay"]'))
    await H2.keyboard.press('m'); await sleep(300)
    rec('M closes map', !(await H2.isVisible('[data-testid="map-overlay"]')))
    await B.ctx.close()

    // ---------- PHONE regression ----------
    const P = await hostPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 'TESTCapPh')
    rec('phone lobby count 1/6', (await txt(P.H, '[data-testid="lobby-player-count"]')) === '1/6 players')
    await P.H.click('[data-testid="add-bots-btn"]'); await sleep(600)
    await SHOT(P.H, 'phone_lobby')
    await P.H.click('[data-testid="start-game-btn"]')
    await until(async () => (await st(P.H)).game.match?.state === 'PLAYING', 14000, 100)
    await sleep(900)
    const legendPhone = await P.H.locator('[data-testid="controls-legend"]').isVisible().catch(() => false)
    console.log('phone legend visible:', legendPhone)
    const ids = await P.H.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((e) => e.offsetParent).map((e) => e.dataset.testid))
    console.log('phone visible testids', JSON.stringify(ids))
    const overflow = await P.H.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    rec('phone no horizontal overflow', !overflow)
    rec('phone game screen renders', ids.includes('game-screen') && ids.includes('parliament-canvas'))
    await SHOT(P.H, 'phone_game')
    await P.ctx.close()
  } catch (e) {
    rec('script error', false, e.message)
  } finally {
    for (const s of all) try { s.disconnect() } catch {}
    await browser.close()
    const f = results.filter((r) => !r[1])
    console.log(`\nRESULT ${results.length - f.length}/${results.length} passed`)
    f.forEach((r) => console.log('  FAILED', r[0], JSON.stringify(r[2])))
    process.exit(0)
  }
})()
