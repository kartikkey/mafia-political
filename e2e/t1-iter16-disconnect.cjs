/** T1 iteration 16: disconnect (not Leave) keeps the 30s rejoin window. node e2e/t1-iter16-disconnect.cjs <url> */
const { chromium } = require('playwright')
const { io } = require('/app/frontend/node_modules/socket.io-client')
const BASE = process.argv[2]
const results = []
const rec = (n, ok, note = '') => { results.push([n, !!ok]); console.log(`${ok ? 'PASS' : 'FAIL'} [${n}] ${typeof note === 'string' ? note : JSON.stringify(note)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const st = (p) => p.evaluate(() => window.__netagiri.store.getState())
async function until(fn, ms = 10000, step = 150) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(step) } return null }
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('connect', () => r(s)) })
const call = (s, ev, p) => new Promise((res) => s.emit(ev, p, res))
const vis = (P, id) => P.isVisible(`[data-testid="${id}"]`)
;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: '/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell' })
  const socks = []; const ctxs = []
  try {
    const mk = async (name) => { const c = await browser.newContext({ viewport: { width: 1920, height: 800 } }); ctxs.push(c); const P = await c.newPage(); P.ctx = c; P.setDefaultTimeout(8000); await P.goto(BASE); await P.fill('[data-testid="join-name-input"]', name); return P }
    const A = await mk('TEST_16dA')
    await until(() => A.isEnabled('[data-testid="create-room-btn"]')); await A.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(A.url())); await sleep(300)
    const code = (await st(A)).join.roomCode
    const B = await mk('TEST_16dB')
    await B.fill('[data-testid="join-room-code-input"]', code); await until(() => B.isEnabled('[data-testid="join-room-btn"]')); await B.click('[data-testid="join-room-btn"]')
    await until(async () => /lobby/.test(B.url()))
    for (let i = 0; i < 4; i++) { const s = await client(); const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST_16d${i}`, avatar: i }); s.pid = r.data.playerId; socks.push(s) }
    await sleep(600); await A.click('[data-testid="start-game-btn"]')
    for (const p of [A, B]) { await until(() => vis(p, 'role-reveal'), 6000); await until(async () => !(await vis(p, 'role-reveal')), 15000) }
    const bId = (await st(B)).join.playerId
    // Socket drops without LEAVE_ROOM
    socks[0].disconnect()
    rec('A sees hud-reconnecting for dropped socket', await until(() => vis(A, `hud-reconnecting-${socks[0].pid}`), 5000))
    rec('no player-left-notice on plain disconnect', !(await vis(A, 'player-left-notice')))
    // Browser B goes offline
    await B.ctx.setOffline(true)
    await B.evaluate(() => window.__netagiri.socket.io.engine.close())
    rec('B shows reconnecting-banner (30s)', await until(() => vis(B, 'reconnecting-banner'), 8000), await B.locator('[data-testid="reconnecting-banner"]').innerText().catch(() => ''))
    rec('A sees B reconnecting', await until(() => vis(A, `hud-reconnecting-${bId}`), 6000))
    rec('B session kept while offline', !!(await B.evaluate(() => sessionStorage.getItem('netagiri.session'))))
    await B.ctx.setOffline(false)
    rec('B rejoins: banner gone', await until(async () => !(await vis(B, 'reconnecting-banner')), 15000))
    rec('B back in match PLAYING', (await st(B)).game.match?.state === 'PLAYING')
    rec('A no longer sees B reconnecting', await until(async () => !(await vis(A, `hud-reconnecting-${bId}`)), 6000))
    await B.screenshot({ path: '/app/.screenshots/iter16_rejoin.jpeg', quality: 40, type: 'jpeg' })
  } catch (e) { rec('script', false, e.stack) } finally {
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    for (const c of ctxs) await c.close().catch(() => {})
    await browser.close()
    const f = results.filter((r) => !r[1]); console.log(`TOTAL ${results.length - f.length}/${results.length}`, f.map((x) => x[0]))
  }
})()
