// T1 iter11: measure key-badge / label overflow inside action cluster (host + bots), desktop 1024x600 and phone 390x844
const { chromium } = require('playwright')
const BASE = process.argv[2]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE_PATH || undefined })
  for (const opts of [{ viewport: { width: 1024, height: 600 } }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const ctx = await browser.newContext(opts); const H = await ctx.newPage()
    await H.goto(BASE); await H.fill('[data-testid="join-name-input"]', 'TESTBadge')
    await sleep(800); await H.click('[data-testid="create-room-btn"]'); await H.waitForURL(/lobby/)
    await H.click('[data-testid="add-bots-btn"]'); await sleep(800); await H.click('[data-testid="start-game-btn"]')
    await H.waitForFunction(() => window.__netagiri.store.getState().game.match?.state === 'PLAYING', null, { timeout: 15000 })
    await sleep(800)
    const r = await H.evaluate(() => {
      const btns = [...document.querySelectorAll('[data-testid="action-cluster"] button')]
      const circ = btns.map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.testid, cx: r.x + r.width / 2, cy: r.y + r.height / 2, rad: r.width / 2 } })
      const out = { role: window.__netagiri.store.getState().game.role.faction, badgeHits: [], labelOverflow: [] }
      btns.forEach((b, i) => {
        const k = b.querySelector('.cluster-btn__key')
        if (k) {
          const kr = k.getBoundingClientRect()
          circ.forEach((c, j) => {
            if (j === i) return
            const nx = Math.max(kr.left, Math.min(c.cx, kr.right)), ny = Math.max(kr.top, Math.min(c.cy, kr.bottom))
            if (Math.hypot(nx - c.cx, ny - c.cy) < c.rad) out.badgeHits.push(`${b.dataset.testid} badge over ${c.id}`)
          })
        }
        const l = b.querySelector('.cluster-btn__label'); const lr = l.getBoundingClientRect(); const br = b.getBoundingClientRect()
        if (lr.width > br.width - 6) out.labelOverflow.push(`${b.dataset.testid}: label ${Math.round(lr.width)}px in ${Math.round(br.width)}px button`)
        out.fontPx = getComputedStyle(l).fontSize
      })
      return out
    })
    console.log(JSON.stringify(opts.viewport), JSON.stringify(r))
    await H.screenshot({ path: `/app/.screenshots/iter11_badge_${opts.viewport.width}.jpeg`, quality: 40, type: 'jpeg' })
    await ctx.close()
  }
  await browser.close()
})()
