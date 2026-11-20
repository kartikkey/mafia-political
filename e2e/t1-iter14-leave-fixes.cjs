/**
 * T1 iteration 14: retest Leave Game fixes (H/Esc leak, reveal z-index, left-row contrast) + quick regression.
 *   node e2e/t1-iter14-leave-fixes.cjs <baseUrl>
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
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter14_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })
const vis = (P, id) => P.isVisible(`[data-testid="${id}"]`)

async function newPage(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 900 } })
  const P = await ctx.newPage(); P.setDefaultTimeout(8000)
  P.errs = []; P.on('pageerror', (e) => P.errs.push(e.message))
  await P.goto(BASE, { waitUntil: 'domcontentloaded' })
  await P.fill('[data-testid="join-name-input"]', name)
  P.ctx = ctx
  return P
}
// luminance contrast
const contrastJs = `(el) => {
  const parse = (c) => (c.match(/[\\d.]+/g) || []).map(Number)
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const cs = getComputedStyle(el)
  let bgEl = el, bg = null
  while (bgEl) { const c = parse(getComputedStyle(bgEl).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) { bg = c; break } bgEl = bgEl.parentElement }
  bg = bg || [0, 0, 0]
  const fg = parse(cs.color)
  let op = 1, e = el; while (e) { op *= Number(getComputedStyle(e).opacity); e = e.parentElement }
  const mix = fg.slice(0, 3).map((v, i) => v * op * (fg[3] ?? 1) + bg[i] * (1 - op * (fg[3] ?? 1)))
  const L1 = lum(mix), L2 = lum(bg)
  return { ratio: +(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(2)), color: cs.color, bg: bg.join(','), opacity: op, fontSize: cs.fontSize, text: el.textContent, deco: cs.textDecorationLine }
}`

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME || '/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell' })
  let socks = [], pages = []
  try {
    const A = await newPage(browser, 'TEST_14A')
    await until(async () => A.isEnabled('[data-testid="create-room-btn"]'))
    await A.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(A.url())); await sleep(400)
    const code = (await st(A)).join.roomCode
    const B = await newPage(browser, 'TEST_14B')
    await B.fill('[data-testid="join-room-code-input"]', code)
    await until(async () => B.isEnabled('[data-testid="join-room-btn"]'))
    await B.click('[data-testid="join-room-btn"]')
    await until(async () => /lobby/.test(B.url()))
    pages = [A, B]
    for (let i = 0; i < 4; i++) {
      const s = await client()
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST_14b${i}`, avatar: i })
      s.pid = r.data && r.data.playerId; socks.push(s)
    }
    await sleep(700)
    await A.click('[data-testid="start-game-btn"]')
    // ── 1. Role reveal: leave button clickable and dialog above everything
    await until(async () => vis(A, 'role-reveal'), 8000, 80)
    rec('role-reveal visible', await vis(A, 'role-reveal'))
    const hit = await A.evaluate(() => { const b = document.querySelector('[data-testid="leave-game-btn"]'); if (!b) return 'no-btn'; const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el && el.closest('[data-testid="leave-game-btn"]') ? 'clickable' : (el && (el.className || el.tagName)) })
    rec('leave btn hit-test during reveal', hit === 'clickable', hit)
    await A.click('[data-testid="leave-game-btn"]', { timeout: 3000 }).catch((e) => rec('click during reveal (no force)', false, e.message.slice(0, 120)))
    const dlgOpen = await until(async () => vis(A, 'leave-confirm'), 2000)
    rec('confirm opens during reveal', dlgOpen)
    const top = await A.evaluate(() => { const p = document.querySelector('.leave-confirm__panel'); if (!p) return 'none'; const r = p.getBoundingClientRect(); const pts = [[r.x + r.width / 2, r.y + r.height / 2], [r.x + 10, r.y + 10], [r.x + r.width - 10, r.y + r.height - 10]]; return pts.map(([x, y]) => { const el = document.elementFromPoint(x, y); return !!(el && el.closest('.leave-confirm__panel')) }).every(Boolean) ? 'top' : 'covered' })
    const revealStill = await vis(A, 'role-reveal')
    rec('confirm panel above everything during reveal', top === 'top', { top, revealStill })
    const cancelHit = await A.evaluate(() => { const b = document.querySelector('[data-testid="leave-cancel-btn"]'); const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!(el && el.closest('[data-testid="leave-cancel-btn"]')) })
    rec('cancel btn hit-testable during reveal', cancelHit)
    await sleep(700)
    console.log('INFO panel', JSON.stringify(await A.evaluate(() => { const p = document.querySelector('.leave-confirm__panel'); const r = p.getBoundingClientRect(); const cs = getComputedStyle(p); return { r: [r.x, r.y, r.width, r.height], op: cs.opacity, vis: cs.visibility, anim: cs.animationName, bg: cs.backgroundColor, parent: p.parentElement.parentElement.className, reveal: !!document.querySelector('[data-testid=role-reveal]') } })))
    await SHOT(A, 'reveal_confirm')
    await A.click('[data-testid="leave-cancel-btn"]')
    rec('cancel closes during reveal', await until(async () => !(await vis(A, 'leave-confirm')), 2000))
    for (const p of pages) await until(async () => !(await vis(p, 'role-reveal')), 15000)
    await sleep(800)

    const pos = async () => { const s = await st(A); return s.game.match.players.find((p) => p.id === s.join.playerId).position }
    const aId = (await st(A)).join.playerId
    await B.evaluate((me) => { window.__snaps = []; window.__netagiri.socket.on('PLAYER_MOVED', (d) => { if (d.playerId === me) window.__snaps.push(d.position) }) }, aId)
    const move = async () => { await B.evaluate(() => { window.__snaps = [] }); for (const k of ['KeyD', 'KeyS', 'KeyA', 'KeyW']) { await A.keyboard.down(k); await sleep(400); await A.keyboard.up(k); await sleep(200) } await sleep(300); const n = await B.evaluate(() => window.__snaps.length); console.log('INFO PLAYER_MOVED events', n); return n }
    rec('baseline WASD moves (before leave)', (await move()) > 5)
    // ── 2. Leave open → H does not open help; Esc closes only leave
    await A.click('[data-testid="leave-game-btn"]'); await sleep(250)
    await A.keyboard.press('KeyH'); await sleep(300)
    rec('H with leave open: help NOT opened', !(await vis(A, 'controls-help-overlay')))
    rec('H with leave open: dialog still open', await vis(A, 'leave-confirm'))
    await A.keyboard.press('Escape'); await sleep(300)
    rec('Esc closes leave dialog', !(await vis(A, 'leave-confirm')))
    rec('Esc: help not open after', !(await vis(A, 'controls-help-overlay')))
    // Cancel then WASD moves
    await A.click('[data-testid="leave-game-btn"]'); await sleep(250)
    await A.keyboard.press('KeyH'); await sleep(200)
    const dBlocked = await move()
    rec('WASD blocked while leave open', dBlocked === 0, dBlocked)
    await A.click('[data-testid="leave-cancel-btn"]'); await sleep(300)
    rec('after Cancel: help not open', !(await vis(A, 'controls-help-overlay')))
    const dMoved = await move()
    rec('after Cancel: WASD moves', dMoved > 5, dMoved)
    rec('body modalOpen cleared', (await A.evaluate(() => document.body.dataset.modalOpen || '')) === '')
    // ── 3. Help open → Esc closes help; Leave later works
    await A.keyboard.press('KeyH'); await sleep(300)
    rec('H opens help', await vis(A, 'controls-help-overlay'))
    await A.keyboard.press('Escape'); await sleep(300)
    rec('Esc closes help', !(await vis(A, 'controls-help-overlay')))
    rec('Esc on help did not open leave', !(await vis(A, 'leave-confirm')))
    await A.click('[data-testid="leave-game-btn"]'); await sleep(250)
    rec('Leave opens after help used', await vis(A, 'leave-confirm'))
    await A.keyboard.press('Escape'); await sleep(250)
    rec('Esc closes leave (2)', !(await vis(A, 'leave-confirm')))
    // help open then click Leave: Esc closes only leave
    await A.keyboard.press('KeyH'); await sleep(300)
    const helpOpen = await vis(A, 'controls-help-overlay')
    let leaveClickable = false
    if (helpOpen) {
      await A.click('[data-testid="leave-game-btn"]', { timeout: 2000 }).then(() => { leaveClickable = true }).catch(() => {})
      await sleep(250)
      if (await vis(A, 'leave-confirm')) {
        await A.keyboard.press('Escape'); await sleep(300)
        rec('help+leave: Esc closes only leave', !(await vis(A, 'leave-confirm')) && (await vis(A, 'controls-help-overlay')), { help: await vis(A, 'controls-help-overlay') })
      }
      console.log('INFO leave clickable with help open:', leaveClickable)
      await A.keyboard.press('Escape'); await sleep(300)
      rec('then Esc closes help', !(await vis(A, 'controls-help-overlay')))
    }
    rec('movement works at end', (await move()) > 5)
    // ── 4. B leaves → Join screen; A sees notice; left row readable
    await B.click('[data-testid="leave-game-btn"]'); await sleep(250)
    await B.click('[data-testid="leave-confirm-btn"]')
    rec('B lands on Join screen', await until(async () => (new URL(B.url())).pathname === '/' && vis(B, 'join-name-input'), 5000), B.url())
    rec('A sees player-left-notice', await until(async () => vis(A, 'player-left-notice'), 4000))
    const notice = await A.locator('[data-testid="player-left-notice"]').innerText().catch(() => '')
    rec('notice text', /TEST_14B left the game/.test(notice), notice)
    await sleep(500)
    const row = A.locator('[data-testid="hud-players"] li').filter({ has: A.getByText('TEST_14B', { exact: true }) })
    const tag = row.locator('small')
    rec('left tag visible', (await tag.count()) && (await tag.isVisible()) && /left/i.test(await tag.innerText()))
    const nameC = await row.locator('span').last().evaluate(eval(contrastJs)).catch((e) => e.message)
    const tagC = await tag.evaluate(eval(contrastJs)).catch((e) => e.message)
    const aliveC = await A.locator('[data-testid="hud-players"] li').filter({ has: A.getByText('TEST_14A', { exact: true }) }).locator('span').last().evaluate(eval(contrastJs)).catch((e) => e.message)
    console.log('INFO contrast name', nameC, 'tag', tagC, 'alive', aliveC)
    rec('left name contrast >= 4.5', nameC.ratio >= 4.5, nameC)
    rec('left tag contrast >= 4.5', tagC.ratio >= 4.5, tagC)
    await A.locator('[data-testid="hud-players"]').screenshot({ path: '/app/.screenshots/iter14_players_panel.jpeg', quality: 60, type: 'jpeg' }).catch(() => {})
    rec('match continues for A', (await st(A)).game.match.state === 'PLAYING', (await st(A)).game.match.state)
    rec('no page errors', !A.errs.length && !B.errs.length, [...A.errs, ...B.errs])
  } catch (e) { rec('script', false, e.stack) } finally {
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    for (const p of pages) await p.ctx.close().catch(() => {})
    await browser.close()
    const f = results.filter((r) => !r[1]).length
    console.log(`\nTOTAL ${results.length - f}/${results.length} passed`)
  }
})()
