/**
 * T1 iteration 13: in-match Leave Game button + confirm, PLAYER_LEFT notice, host transfer, leave-triggered win.
 *   node e2e/t1-iter13-leave.cjs <baseUrl> [desk|host|mobile]
 * Pages = humans; idle socket.io clients (TEST_ names) fill the room so nobody acts on their own.
 */
const { chromium } = require('playwright')
const { io } = require('/app/frontend/node_modules/socket.io-client')
const BASE = process.argv[2]
const MODE = process.argv[3] || 'desk'
const results = []
const rec = (name, ok, note = '') => { results.push([name, !!ok, note]); console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] ${typeof note === 'string' ? note : JSON.stringify(note)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const st = (page) => page.evaluate(() => window.__netagiri.store.getState())
async function until(fn, ms = 10000, step = 150) {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(step) }
  return null
}
const SHOT = (p, n) => p.screenshot({ path: `/app/.screenshots/iter13_${n}.jpeg`, quality: 40, type: 'jpeg' }).catch(() => {})
const client = () => new Promise((r) => { const s = io(BASE, { path: '/api/socket.io', transports: ['websocket'], forceNew: true, reconnection: false }); s.on('connect', () => r(s)) })
const call = (s, ev, payload) => new Promise((res) => { const cb = (a) => res(a); payload === undefined ? s.emit(ev, cb) : s.emit(ev, payload, cb) })
const overlap = (a, b) => a && b && !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
const box = async (p, sel) => { const l = p.locator(sel).first(); return (await l.count()) && (await l.isVisible()) ? l.boundingBox() : null }

async function newPage(browser, vp, name) {
  const ctx = await browser.newContext({ viewport: vp })
  const P = await ctx.newPage(); P.setDefaultTimeout(8000)
  P.errs = []
  P.on('pageerror', (e) => P.errs.push(e.message))
  await P.goto(BASE, { waitUntil: 'domcontentloaded' })
  await P.fill('[data-testid="join-name-input"]', name)
  P.ctx = ctx
  return P
}

async function setup(browser, vp, tag, humans) {
  const A = await newPage(browser, vp, `TEST${tag}A`)
  await until(async () => A.isEnabled('[data-testid="create-room-btn"]'))
  await A.click('[data-testid="create-room-btn"]')
  await until(async () => /lobby/.test(A.url()))
  await sleep(400)
  const code = (await st(A)).join.roomCode
  const pages = [A]
  for (let i = 1; i < humans; i++) {
    const B = await newPage(browser, vp, `TEST${tag}${"BCD"[i - 1]}`)
    await B.fill('[data-testid="join-room-code-input"]', code)
    await until(async () => B.isEnabled('[data-testid="join-room-btn"]'))
    await B.click('[data-testid="join-room-btn"]')
    await until(async () => /lobby/.test(B.url()))
    pages.push(B)
  }
  const socks = []
  for (let i = 0; i < 6 - humans; i++) {
    const s = await client()
    s.info = {}
    s.on('ROLE_ASSIGNED', (d) => { s.info.faction = d.faction })
    const r = await call(s, 'JOIN_ROOM', { roomCode: code, name: `TEST${tag}${i}`, avatar: i })
    s.pid = r.data && r.data.playerId
    socks.push(s)
  }
  await sleep(700)
  await A.click('[data-testid="start-game-btn"]')
  for (const p of pages) await until(async () => (await st(p)).game.role, 10000, 100)
  for (const p of pages) { const s = await st(p); p.pid = s.join.playerId; p.faction = s.game.role.faction }
  await until(async () => A.isVisible('[data-testid="leave-game-btn"]'), 8000)
  const revealTop = await A.evaluate(() => { const b = document.querySelector('[data-testid="leave-game-btn"]').getBoundingClientRect(); const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return el && el.closest('[data-testid="leave-game-btn"]') ? 'clickable' : (el && el.className) })
  console.log('during role reveal, leave btn hit-test:', revealTop)
  for (const p of pages) await until(async () => !(await p.isVisible('[data-testid="role-reveal"]')), 15000)
  await sleep(800)
  return { pages, socks, code }
}
async function teardown(m) {
  for (const s of m.socks) { try { s.emit('LEAVE_ROOM'); s.disconnect() } catch {} }
  for (const p of m.pages) await p.ctx.close().catch(() => {})
}

async function layoutChecks(P, tag, phone) {
  const lb = await box(P, '[data-testid="leave-game-btn"]')
  rec(`${tag} leave-game-btn visible`, !!lb, lb)
  const inTop = await P.evaluate(() => !!document.querySelector('.game-layout__top [data-testid="leave-game-btn"]'))
  rec(`${tag} leave btn inside top bar`, inTop)
  const mute = await box(P, '[data-testid="mute-toggle"]')
  rec(`${tag} leave btn right of mute toggle`, mute && lb && lb.x >= mute.x + mute.width - 1, { mute, lb })
  const sels = phone ? ['action-cluster', 'phone-top-bar', 'hud-tasks', 'hud-players', 'mute-toggle'] : ['action-cluster', 'hud-tasks', 'hud-players', 'mute-toggle']
  for (const s of sels) {
    const b = await box(P, `[data-testid="${s}"]`)
    rec(`${tag} leave btn not overlapping ${s}`, !overlap(lb, b), b ? { b } : 'not visible')
  }
  const vp = P.viewportSize()
  rec(`${tag} leave btn within viewport`, lb && lb.x + lb.width <= vp.width + 0.5 && lb.y >= 0, lb)
}

async function dialogChecks(P, tag) {
  const pos0 = async () => { const s = await st(P); return s.game.match.players.find((p) => p.id === s.join.playerId).position }
  await P.click('[data-testid="leave-game-btn"]')
  rec(`${tag} confirm opens`, await until(async () => P.isVisible('[data-testid="leave-confirm"]'), 3000))
  const txt = await P.locator('[data-testid="leave-confirm"]').innerText()
  rec(`${tag} confirm text`, /Are you sure you want to leave the game\?/.test(txt), txt)
  rec(`${tag} confirm buttons`, (await P.isVisible('[data-testid="leave-cancel-btn"]')) && (await P.isVisible('[data-testid="leave-confirm-btn"]')))
  const dlg = await box(P, '.leave-confirm__panel'); const vp = P.viewportSize()
  rec(`${tag} dialog centered`, dlg && Math.abs(dlg.x + dlg.width / 2 - vp.width / 2) < 4 && Math.abs(dlg.y + dlg.height / 2 - vp.height / 2) < 8, dlg)
  await SHOT(P, `${tag}_confirm`)
  await P.click('[data-testid="leave-cancel-btn"]')
  rec(`${tag} cancel closes`, await until(async () => !(await P.isVisible('[data-testid="leave-confirm"]')), 2000))
  await P.click('[data-testid="leave-game-btn"]'); await sleep(200)
  await P.keyboard.press('Escape')
  rec(`${tag} Esc closes`, await until(async () => !(await P.isVisible('[data-testid="leave-confirm"]')), 2000))
  await P.click('[data-testid="leave-game-btn"]'); await sleep(200)
  await P.mouse.click(8, vp.height - 8)
  rec(`${tag} backdrop closes`, await until(async () => !(await P.isVisible('[data-testid="leave-confirm"]')), 2000))
  // keys blocked
  await P.click('[data-testid="leave-game-btn"]'); await sleep(200)
  rec(`${tag} help closed before key test`, !(await P.isVisible('[data-testid="controls-help-overlay"]')))
  const before = await pos0()
  for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) { await P.keyboard.down(k); await sleep(350); await P.keyboard.up(k) }
  await P.keyboard.press('KeyE'); await P.keyboard.press('KeyM'); await P.keyboard.press('KeyH')
  await sleep(500)
  const after = await pos0()
  rec(`${tag} WASD blocked while open`, Math.hypot(after.x - before.x, after.y - before.y) < 1, { before, after })
  const mapOpen = await P.isVisible('[data-testid="map-overlay"]'), helpOpen = await P.isVisible('[data-testid="controls-help-overlay"]')
  rec(`${tag} M/H blocked while open`, !mapOpen && !helpOpen, { mapOpen, helpOpen })
  rec(`${tag} dialog still open after keys`, await P.isVisible('[data-testid="leave-confirm"]'))
  await P.click('[data-testid="leave-cancel-btn"]'); await sleep(300)
  // game keys work again after close (sanity)
  const b2 = await pos0(); await P.keyboard.down('KeyD'); await sleep(500); await P.keyboard.up('KeyD'); await P.keyboard.down('KeyA'); await sleep(500); await P.keyboard.up('KeyA'); await sleep(300)
  await P.keyboard.down('KeyS'); await sleep(400); await P.keyboard.up('KeyS'); await sleep(300)
  const a2 = await pos0()
  rec(`${tag} keys work after close`, Math.hypot(a2.x - b2.x, a2.y - b2.y) > 1, { b2, a2 })
  if (await P.isVisible('[data-testid="controls-help-overlay"]')) { await P.keyboard.press('Escape'); await sleep(200) }
}

async function confirmLeave(P, tag) {
  await P.click('[data-testid="leave-game-btn"]'); await sleep(200)
  await P.click('[data-testid="leave-confirm-btn"]')
  const home = await until(async () => new URL(P.url()).pathname === '/' && P.isVisible('[data-testid="create-room-btn"]'), 5000)
  rec(`${tag} leaver on Join screen`, home, P.url())
  const s = await st(P)
  rec(`${tag} store cleared`, s.join.roomCode == null && s.game.match == null, { rc: s.join.roomCode, match: !!s.game.match })
  const sess = await P.evaluate(() => sessionStorage.getItem('netagiri.session'))
  rec(`${tag} session removed`, sess == null, sess)
  await sleep(1500)
  rec(`${tag} stays on join (no late MATCH_STATE)`, new URL(P.url()).pathname === '/' && (await st(P)).game.match == null, P.url())
  await P.reload({ waitUntil: 'domcontentloaded' }); await sleep(2500)
  rec(`${tag} reload does not rejoin`, new URL(P.url()).pathname === '/' && (await st(P)).join.roomCode == null, P.url())
}

async function callMeeting(s) {
  for (let i = 0; i < 40; i++) {
    const r = await call(s, 'EMERGENCY_MEETING')
    if (r.ok) return r
    if (!/Cooldown/.test(r.reason || '')) return r
    await sleep(1500)
  }
}

;(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME || '/pw-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell' })
  try {
    if (MODE === 'desk') {
      const m = await setup(browser, { width: 1920, height: 800 }, 'Lv', 2)
      const [A, B] = m.pages
      console.log('roles', A.faction, B.faction, 'socks', m.socks.map((s) => s.info.faction))
      await SHOT(A, 'desk_game')
      await layoutChecks(A, `desk-${A.faction}`, false)
      await layoutChecks(B, `desk-${B.faction}`, false)
      await dialogChecks(A, 'desk')
      // B (non-host) leaves; would it trigger a win? 4 gov/2 deep → never with single leaver
      const tL = Date.now()
      const watch = until(async () => (await A.isVisible('[data-testid="player-left-notice"]')) && A.locator('[data-testid="player-left-notice"]').innerText(), 8000, 50)
      const gone = watch.then(async () => { const t = Date.now(); await until(async () => !(await A.isVisible('[data-testid="player-left-notice"]')), 8000, 100); return ((Date.now() - t) / 1000).toFixed(1) })
      await confirmLeave(B, 'B')
      const n = await watch
      console.log('notice visible for ~', await gone, 's')
      rec('A sees player-left-notice', n === 'TESTLvB left the game', n)
      await SHOT(A, 'desk_notice')
      const panel = await A.locator('[data-testid="hud-players"]').innerText().catch(() => '')
      rec('players panel shows B left', /TESTLvB\s*left/i.test(panel), panel.replace(/\n/g, ' | '))
      rec('match continues', (await st(A)).game.match.state === 'PLAYING')
      rec('notice hides after ~3.5s', !(await A.isVisible('[data-testid="player-left-notice"]')))
      // Meeting: leave button there too
      const r = await callMeeting(m.socks[0])
      rec('meeting called', r && r.ok, r)
      await until(async () => A.isVisible('[data-testid="meeting-screen"]'), 8000)
      await sleep(3500)
      rec('leave btn in Meeting', await A.isVisible('[data-testid="leave-game-btn"]'))
      await SHOT(A, 'desk_meeting')
      await A.click('[data-testid="leave-game-btn"]'); await sleep(200)
      rec('meeting confirm opens', await A.isVisible('[data-testid="leave-confirm"]'))
      await A.keyboard.press('Escape'); await sleep(200)
      rec('meeting Esc closes', !(await A.isVisible('[data-testid="leave-confirm"]')))
      console.log('page errors', A.errs, B.errs)
      await teardown(m)
    }
    if (MODE === 'host') {
      const m = await setup(browser, { width: 1920, height: 800 }, 'Lh', 3)
      const [A, B, C] = m.pages
      console.log('roles', A.faction, B.faction, C.faction, 'socks', m.socks.map((s) => s.info.faction))
      const watch = until(async () => (await B.isVisible('[data-testid="player-left-notice"]')) && B.locator('[data-testid="player-left-notice"]').innerText(), 8000, 50)
      await confirmLeave(A, 'host')
      const n = await watch
      rec('B sees host left notice', n === 'TESTLhA left the game', n)
      await sleep(500)
      const s = await st(B)
      const newHost = s.game.match.players.find((p) => p.isHost)
      rec('host passed to a connected human (B or C)', newHost && [B.pid, C.pid].includes(newHost.id) && newHost.connected, newHost)
      rec('match continues after host left', s.game.match.state === 'PLAYING', s.game.match.state)
      const obs = [B, C].find((p) => p.faction === 'GOVERNMENT')
      const deepPage = [B, C].find((p) => p.faction === 'DEEP_STATE')
      if (!obs) { console.log('no gov observer page; skipping win check') } else {
        const deepSocks = m.socks.filter((x) => x.info.faction === 'DEEP_STATE')
        const deepLeft = A.faction === 'DEEP_STATE' ? 1 : 0
        for (const d of deepSocks) { d.emit('LEAVE_ROOM'); await sleep(500) }
        rec('still PLAYING while a deep remains', !deepPage || (await st(obs)).game.match.state === 'PLAYING', (await st(obs)).game.match.state)
        if (deepPage) { console.log('deep human leaving via UI:', deepPage === B ? 'B' : 'C'); await confirmLeave(deepPage, 'deep-human') }
        const res = await until(async () => (await obs.isVisible('[data-testid="results-screen"]')), 6000)
        const title = res ? await obs.locator('[data-testid="results-screen"]').innerText() : ''
        const sres = await st(obs)
        console.log('results text head:', title.slice(0, 120).replace(/\n/g, ' | '))
        rec('last deep leaving → GOVERNMENT_WINS shown', res && JSON.stringify(sres).includes('GOVERNMENT_WINS'), sres.game.match && sres.game.match.state)
        await SHOT(obs, 'host_results')
        rec('Leave btn hidden at GAME_OVER', !(await obs.isVisible('[data-testid="leave-game-btn"]')))
        rec('results-leave-btn present', await obs.isVisible('[data-testid="results-leave-btn"]'))
        rec('reveal table marks leaver Left', /Left/.test(title))
        const hostPage = [B, C].find((p) => p.pid === newHost.id)
        const other = [B, C].find((p) => p !== hostPage)
        // play again by whichever page is present (observer); then check lobby host
        await obs.click('[data-testid="play-again-btn"]')
        const lob = await until(async () => /lobby/.test(obs.url()), 6000)
        rec('Play again → lobby', lob, obs.url())
        await sleep(800)
        const ls = await st(obs)
        const L = ls.lobby.lobby || ls.lobby; const lobHost = (L.players || []).find((p) => p.isHost) || {}; ls.lobby = L
        console.log('lobby', JSON.stringify(ls.lobby).slice(0, 500))
        const hostStillIn = hostPage && !(hostPage === deepPage)
        rec('lobby host = transferred host (or remaining human)', hostStillIn ? (ls.lobby.hostId === newHost.id || lobHost.id === newHost.id) : (ls.lobby.hostId === obs.pid || lobHost.id === obs.pid), { hostId: ls.lobby.hostId, newHost: newHost.id, obs: obs.pid })
        const startVisible = await obs.isVisible('[data-testid="start-game-btn"]')
        console.log('observer is host?', (ls.lobby.hostId || lobHost.id) === obs.pid, 'start btn visible', startVisible)
        await SHOT(obs, 'host_lobby')
      }
      console.log('page errors', A.errs, B.errs, C.errs)
      await teardown(m)
    }
    if (MODE === 'mobile') {
      const m = await setup(browser, { width: 390, height: 844 }, 'Lm', 1)
      const [A] = m.pages
      console.log('role', A.faction)
      await SHOT(A, 'mobile_game')
      await layoutChecks(A, `mobile-${A.faction}`, true)
      await A.click('[data-testid="leave-game-btn"]'); await sleep(300)
      const dlg = await box(A, '.leave-confirm__panel')
      rec('mobile dialog fits', dlg && dlg.x >= 0 && dlg.x + dlg.width <= 390, dlg)
      await SHOT(A, 'mobile_confirm')
      await A.click('[data-testid="leave-cancel-btn"]')
      await confirmLeave(A, 'mobile')
      console.log('page errors', A.errs)
      await teardown(m)
    }
  } catch (e) { console.log('ERROR', e.stack) }
  const f = results.filter((r) => !r[1])
  console.log(`\n${results.length - f.length}/${results.length} passed`, f.map((x) => x[0]))
  await browser.close(); process.exit(0)
})()
