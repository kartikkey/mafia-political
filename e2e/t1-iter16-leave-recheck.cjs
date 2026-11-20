/**
 * T1 iteration 16: Leave re-check — role-reveal clickability, bottom-center notice overlap (Game + Meeting),
 * VOTED badge hidden for leaver, votes-for-leaver → SKIP resolve.
 *   node e2e/t1-iter16-leave-recheck.cjs <baseUrl> desk|mobile
 */
const { chromium } = require('playwright')
const { io } = require('/app/frontend/node_modules/socket.io-client')
const BASE = process.argv[2]
const MODE = process.argv[3] || 'desk'
const VP = MODE === 'mobile' ? { width: 390, height: 844 } : { width: 1920, height: 800 }
const results = []
const rec = (name, ok, note = '') => { results.push([name, !!ok, note]); console.log(`${ok ? 'PASS' : 'FAIL'} [${MODE} ${name}] ${typeof note === 'string' ? note : JSON.stringify(note)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const st = (page) => page.evaluate(() => window.__netagiri.store.getState())
async function until(fn, ms = 10000, step = 150) {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(step) }
  return null
}
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter16_${MODE}_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('ROLE_ASSIGNED', (d) => { s.faction = d.faction }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })
const vis = (P, id) => P.isVisible(`[data-testid="${id}"]`)
const box = (P, sel) => P.locator(sel).first().boundingBox().catch(() => null)
const inter = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

async function newPage(browser, name, vp) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: vp.width < 500, hasTouch: vp.width < 500 })
  const P = await ctx.newPage(); P.setDefaultTimeout(8000)
  P.errs = []; P.on('pageerror', (e) => P.errs.push(e.message))
  await P.goto(BASE, { waitUntil: 'domcontentloaded' })
  await P.fill('[data-testid="join-name-input"]', name)
  P.ctx = ctx
  return P
}

async function noticeOverlap(P, label, sels) {
  const ok = await until(async () => vis(P, 'player-left-notice'), 4000, 80)
  rec(`${label}: notice visible`, ok, await P.locator('[data-testid="player-left-notice"]').innerText().catch(() => ''))
  const nb = await box(P, '[data-testid="player-left-notice"]')
  const vp = P.viewportSize()
  const cx = nb ? nb.x + nb.width / 2 : -1
  rec(`${label}: notice bottom-center`, nb && Math.abs(cx - vp.width / 2) < 4 && nb.y + nb.height > vp.height * 0.8 && nb.x >= 0 && nb.x + nb.width <= vp.width, { nb, vp })
  for (const s of sels) {
    const b = await box(P, s)
    const visible = b && (await P.locator(s).first().isVisible().catch(() => false))
    rec(`${label}: notice not over ${s}`, !visible || !inter(nb, b), { b })
  }
  await SHOT(P, label.replace(/\W+/g, '_'))
  return nb
}

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME || '/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell' })
  let socks = [], pages = []
  try {
    const A = await newPage(browser, 'TEST_16A', VP)
    await until(async () => A.isEnabled('[data-testid="create-room-btn"]'))
    await A.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(A.url())); await sleep(400)
    const code = (await st(A)).join.roomCode
    const B = await newPage(browser, 'TEST_16B', { width: 1920, height: 800 })
    await B.fill('[data-testid="join-room-code-input"]', code)
    await until(async () => B.isEnabled('[data-testid="join-room-btn"]'))
    await B.click('[data-testid="join-room-btn"]')
    await until(async () => /lobby/.test(B.url()))
    pages = [A, B]
    for (let i = 0; i < 4; i++) {
      const s = await client()
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST_16b${i}`, avatar: i })
      s.pid = r.data && r.data.playerId; socks.push(s)
    }
    await sleep(700)
    await A.click('[data-testid="start-game-btn"]')
    // Role reveal: leave button reachable
    const inReveal = await until(async () => vis(A, 'role-reveal'), 6000, 80)
    if (inReveal) {
      const hit = await A.evaluate(() => {
        const b = document.querySelector('[data-testid="leave-game-btn"]'); if (!b) return 'no btn'
        const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return !!el && b.contains(el)
      })
      rec('leave btn hit-testable during role reveal', hit === true, hit)
      await A.click('[data-testid="leave-game-btn"]', { timeout: 3000 }).catch((e) => rec('click during reveal', false, e.message))
      rec('confirm opens during reveal', await until(async () => vis(A, 'leave-confirm'), 2000))
      await A.click('[data-testid="leave-cancel-btn"]').catch(() => {})
      rec('cancel closes during reveal', await until(async () => !(await vis(A, 'leave-confirm')), 2000))
    } else rec('role reveal observed', false, 'reveal not seen')
    await until(async () => socks.every((s) => s.faction), 8000)
    for (const p of pages) await until(async () => !(await p.isVisible('[data-testid="role-reveal"]')), 15000)
    const aF = (await st(A)).game.role?.faction, bF = (await st(B)).game.role?.faction
    console.log('INFO factions A', aF, 'B', bF, 'socks', socks.map((s) => s.faction))
    const caller = socks.find((s) => s.faction === 'GOVERNMENT')
    // Meeting (VOTING is only 10s: pre-vote, keep one socket as last voter)
    let r = null
    for (let i = 0; i < 30; i++) {
      r = await call(caller, 'EMERGENCY_MEETING', {})
      if (r.ok || !/^Cooldown|Meeting in progress/.test(r.reason || '')) break
      await sleep(1500)
    }
    rec('emergency meeting called', r && r.ok, r)
    rec('A reaches VOTING', await until(async () => (await st(A)).game.match.state === 'VOTING', 60000, 150))
    const last = socks[socks.length - 1]
    for (const s of socks.slice(0, -1)) await call(s, 'VOTE_SUBMITTED', { choice: 'SKIP' })
    const aId = (await st(A)).join.playerId
    const bId = (await st(B)).join.playerId
    await B.click(`[data-testid="vote-card-${socks[0].pid}"]`)
    await B.click('[data-testid="vote-confirm-btn"]')
    rec('B vote confirmed', await until(async () => vis(B, 'vote-confirmed'), 2000))
    rec('A sees VOTED badge on B before leave', await until(async () => vis(A, `vote-card-voted-${bId}`), 2000))
    await A.click(`[data-testid="vote-card-${bId}"]`)
    await A.click('[data-testid="vote-confirm-btn"]')
    rec('A vote confirmed (for B)', await until(async () => vis(A, 'vote-confirmed'), 2000))
    await B.click('[data-testid="leave-game-btn"]'); await sleep(150)
    await B.click('[data-testid="leave-confirm-btn"]')
    const sA = await until(async () => { const x = await st(A); return x.game.match.players.find((p) => p.id === bId && !p.connected) ? x : null }, 3000, 80)
    rec('A still VOTING after B left', sA && sA.game.match.state === 'VOTING', sA && sA.game.match.state)
    rec('vote-card-voted-B absent', !(await A.locator(`[data-testid="vote-card-voted-${bId}"]`).count()))
    rec('B card shows LEFT', /LEFT/.test(await A.locator(`[data-testid="vote-card-${bId}"]`).innerText().catch(() => '')))
    rec('A own VOTED badge still shown', await vis(A, `vote-card-voted-${aId}`))
    const meetSels = ['[data-testid="meeting-timer"] > *', '.meeting__header', '[data-testid="vote-confirmed"]', '[data-testid="chat-drawer-btn"]', '[data-testid="leave-game-btn"]', '.meeting__vote-bar']
    await noticeOverlap(A, 'meeting', meetSels)
    rec('B lands on Join', await until(async () => (new URL(B.url())).pathname === '/' && vis(B, 'join-name-input'), 5000))
    rec('B session removed', (await B.evaluate(() => sessionStorage.getItem('netagiri.session'))) === null)
    const t0 = Date.now()
    const lv = await call(last, 'VOTE_SUBMITTED', { choice: 'SKIP' }); if (!lv.ok) console.log('INFO last vote', lv)
    const gotRes = await until(async () => vis(A, 'vote-results'), 3000, 80)
    rec('vote-results immediate after last voter', gotRes, `${Date.now() - t0}ms`)
    const tally = (await st(A)).meeting.tally
    rec('tally all SKIP(5), B absent, no eject', tally && tally.counts.SKIP === 5 && !(bId in tally.counts) && !tally.ejectedPlayerId && !tally.counts[socks[0].pid], tally)
    await SHOT(A, 'results')
    // Game-screen notice: a GOVERNMENT socket leaves if that keeps the match going
    rec('back to PLAYING', await until(async () => (await st(A)).game.match.state === 'PLAYING', 15000, 200))
    await until(async () => !(await vis(A, 'player-left-notice')), 6000)
    const live = (await st(A)).game.match.players.filter((p) => p.connected && p.alive)
    const deepN = [aF, ...socks.map((s) => s.faction)].filter((f) => f === 'DEEP_STATE').length
    let govLeaver = socks.find((s) => s.faction === 'GOVERNMENT')
    if (!(live.length - 1 - deepN > deepN) && deepN >= 2) govLeaver = socks.find((s) => s.faction === 'DEEP_STATE')
    if (govLeaver && (govLeaver.faction === 'DEEP_STATE' || live.length - 1 - deepN > deepN)) {
      govLeaver.emit('LEAVE_ROOM')
      const gameSels = MODE === 'mobile'
        ? ['[data-testid="action-cluster"]', '[data-testid="joystick"]', '[data-testid="phone-top-bar"]', '[data-testid="leave-game-btn"]', '[data-testid="action-feedback"]']
        : ['[data-testid="action-cluster"]', '[data-testid="hud-tasks"]', '[data-testid="hud-players"]', '[data-testid="leave-game-btn"]']
      await noticeOverlap(A, 'game', gameSels)
      socks = socks.filter((s) => s !== govLeaver); try { govLeaver.disconnect() } catch {}
    } else console.log('INFO skip game-screen notice check (would end match)', { live: live.length, deepN })
    rec('no page errors', !A.errs.length && !B.errs.length, [...A.errs, ...B.errs])
  } catch (e) { rec('script', false, e.stack) } finally {
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    for (const p of pages) await p.ctx.close().catch(() => {})
    await browser.close()
    const f = results.filter((r) => !r[1])
    console.log(`\nTOTAL ${results.length - f.length}/${results.length} passed`, f.map((x) => x[0]))
  }
})()
