/**
 * T1 iteration 15: vote for a player who leaves during VOTING becomes SKIP (UI + server agree).
 *   node e2e/t1-iter15-leave-skip.cjs <baseUrl>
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
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter15_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('ROLE_ASSIGNED', (d) => { s.faction = d.faction }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })
const vis = (P, id) => P.isVisible(`[data-testid="${id}"]`)

async function newPage(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const P = await ctx.newPage(); P.setDefaultTimeout(8000)
  P.errs = []; P.on('pageerror', (e) => P.errs.push(e.message))
  await P.goto(BASE, { waitUntil: 'domcontentloaded' })
  await P.fill('[data-testid="join-name-input"]', name)
  P.ctx = ctx
  return P
}

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME || '/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell' })
  let socks = [], pages = []
  try {
    const A = await newPage(browser, 'TEST_15A')
    await until(async () => A.isEnabled('[data-testid="create-room-btn"]'))
    await A.click('[data-testid="create-room-btn"]')
    await until(async () => /lobby/.test(A.url())); await sleep(400)
    const code = (await st(A)).join.roomCode
    const B = await newPage(browser, 'TEST_15B')
    await B.fill('[data-testid="join-room-code-input"]', code)
    await until(async () => B.isEnabled('[data-testid="join-room-btn"]'))
    await B.click('[data-testid="join-room-btn"]')
    await until(async () => /lobby/.test(B.url()))
    pages = [A, B]
    for (let i = 0; i < 4; i++) {
      const s = await client()
      const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST_15b${i}`, avatar: i })
      s.pid = r.data && r.data.playerId; socks.push(s)
    }
    await sleep(700)
    await A.click('[data-testid="start-game-btn"]')
    await until(async () => socks.every((s) => s.faction), 8000)
    const gov = socks.find((s) => s.faction === 'GOVERNMENT')
    let r = null
    for (let i = 0; i < 30; i++) {
      r = await call(gov, 'EMERGENCY_MEETING', {})
      if (r.ok || !/^Cooldown|Meeting in progress/.test(r.reason || '')) break
      await sleep(1500)
    }
    rec('emergency meeting called', r && r.ok, r)
    rec('A reaches VOTING', await until(async () => (await st(A)).game.match.state === 'VOTING', 60000, 300))
    const aId = (await st(A)).join.playerId
    const bId = (await st(B)).join.playerId
    // B votes for a socket player via UI; A votes for B via UI
    await B.click(`[data-testid="vote-card-${socks[0].pid}"]`)
    await B.click('[data-testid="vote-confirm-btn"]')
    rec('B vote confirmed', await until(async () => vis(B, 'vote-confirmed'), 3000))
    await A.click(`[data-testid="vote-card-${bId}"]`)
    await A.click('[data-testid="vote-confirm-btn"]')
    rec('A vote confirmed (for B)', await until(async () => vis(A, 'vote-confirmed'), 3000), await A.locator('[data-testid="vote-confirmed"]').innerText().catch(() => ''))
    // B leaves via UI
    await B.click('[data-testid="leave-game-btn"]'); await sleep(250)
    await B.click('[data-testid="leave-confirm-btn"]')
    rec('B lands on Join', await until(async () => (new URL(B.url())).pathname === '/' && vis(B, 'join-name-input'), 5000))
    await sleep(800)
    const sA = await st(A)
    rec('A still VOTING', sA.game.match.state === 'VOTING', sA.game.match.state)
    rec('A UI still "Vote confirmed"', await vis(A, 'vote-confirmed'), await A.locator('[data-testid="vote-confirmed"]').innerText().catch(() => ''))
    rec('A store: myVote kept', !!sA.meeting.myVote, sA.meeting.myVote)
    rec('A still in votedPlayerIds', sA.meeting.votedPlayerIds.includes(aId), sA.meeting.votedPlayerIds)
    rec('B card disabled', await A.locator(`[data-testid="vote-card-${bId}"]`).isDisabled().catch(() => 'n/a'))
    await SHOT(A, 'after_leave_voting')
    // Server agrees: A cannot re-vote (verify via a raw re-vote is impossible from A's socket without UI; use A's socket)
    const rv = await A.evaluate(() => new Promise((res) => window.__netagiri.socket.emit('VOTE_SUBMITTED', { choice: 'SKIP' }, res)))
    rec('server rejects A re-vote (Vote already cast)', rv && !rv.ok && /already/i.test(rv.reason || ''), rv)
    // Remaining voters SKIP → results immediately
    const t0 = Date.now()
    for (const s of socks) { const x = await call(s, 'VOTE_SUBMITTED', { choice: 'SKIP' }); if (!x.ok) console.log('INFO vote', x) }
    const gotRes = await until(async () => vis(A, 'vote-results'), 4000, 100)
    rec('vote-results shown immediately', gotRes, `${Date.now() - t0}ms`)
    const tally = (await st(A)).meeting.tally
    rec('tally SKIP=5, no B, no eject', tally && tally.counts.SKIP === 5 && !(bId in tally.counts) && !tally.ejectedPlayerId && !tally.counts[socks[0].pid], tally)
    console.log('INFO results text:', await A.locator('[data-testid="vote-results"]').innerText().catch(() => ''))
    await SHOT(A, 'vote_results')
    // Back to PLAYING → left tag size
    await until(async () => (await st(A)).game.match.state === 'PLAYING', 20000, 300)
    await sleep(800)
    const row = A.locator('[data-testid="hud-players"] li').filter({ has: A.getByText('TEST_15B', { exact: true }) })
    const tag = row.locator('small')
    const fs = await tag.evaluate((e) => ({ fs: getComputedStyle(e).fontSize, txt: e.textContent })).catch((e) => e.message)
    rec('left tag 8px', fs && fs.fs === '8px' && /left/i.test(fs.txt), fs)
    await A.locator('[data-testid="hud-players"]').screenshot({ path: '/app/.screenshots/iter15_players_panel.jpeg', quality: 60, type: 'jpeg' }).catch(() => {})
    rec('no page errors', !A.errs.length && !B.errs.length, [...A.errs, ...B.errs])
  } catch (e) { rec('script', false, e.stack) } finally {
    for (const s of socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
    for (const p of pages) await p.ctx.close().catch(() => {})
    await browser.close()
    const f = results.filter((r) => !r[1]).length
    console.log(`\nTOTAL ${results.length - f}/${results.length} passed`)
  }
})()
