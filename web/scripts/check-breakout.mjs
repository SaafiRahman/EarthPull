// Breakout version (stage 5, 2026-11-29): the roll's rate over many packs, then a collection with Breakouts in the
// album (Breakout chip) and the card view.   node scripts/check-breakout.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/breakout-live'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  const stats = await p.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    const n = { Common: [0, 0], Rare: [0, 0], Epic: [0, 0], Legendary: [0, 0], Mythic: [0, 0] }
    for (let i = 0; i < 4000; i++) {
      const r = g.openPack(pool, { ...s, packs: 3, owned: [] }, rng)
      for (const x of r.pulls) { n[x.card.tier][0]++; if (x.breakout) n[x.card.tier][1]++ }
      s = { ...r.state, owned: i < 300 ? [...s.owned, ...r.state.owned] : s.owned } // keep the first 300 packs
    }
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
    return n
  })
  const epicUp = ['Epic', 'Legendary', 'Mythic'].reduce((t, k) => [t[0] + stats[k][0], t[1] + stats[k][1]], [0, 0])
  console.log('per tier [cards, breakouts]', JSON.stringify(stats))
  console.log(`Epic and up: ${epicUp[1]} of ${epicUp[0]} = 1 in ${(epicUp[0] / epicUp[1]).toFixed(1)}`)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.waitForSelector('.a-dock .a-tab', { timeout: 30000 }); await sleep(2500)
  const click = (sel, text) => p.evaluate((sel, text) => { const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.trim().startsWith(text)); el?.click(); return !!el }, sel, text)
  await click('.a-dock .a-tab', 'Atlas'); await sleep(1800)
  await click('.a-chips button', 'Breakout'); await sleep(6000)
  console.log('Breakout cards in the album:', await p.evaluate(() => document.querySelectorAll('.a-cell').length), 'with the look:', await p.evaluate(() => document.querySelectorAll('.a-cell .cc-breakout').length))
  await p.screenshot({ path: `${OUT}/1-album-breakout.png` })
  await click('.a-cell'); await sleep(1800)
  await p.screenshot({ path: `${OUT}/2-card-view.png` })
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
} finally { await b.close() }
