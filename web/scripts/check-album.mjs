// Atlas album (stage 4, 2026-11-29): opens it over a big collection, tries each control and screenshots.
//   node scripts/check-album.mjs [outDir] [packs]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/album'
const PACKS = +(process.argv[3] || 120)
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (n) => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < n; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
    localStorage.removeItem('ptp-album-view'); localStorage.removeItem('ptp-album-size')
  }, PACKS)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.waitForSelector('.a-dock .a-tab', { timeout: 30000 })
  await sleep(3000)
  const click = async (sel, text) => {
    const ok = await p.evaluate((sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.trim().startsWith(text))
      if (el) el.click(); return !!el
    }, sel, text)
    if (!ok) throw new Error(`no ${sel} ${text ?? ''}`)
  }
  const t0 = Date.now()
  await click('.a-dock .a-tab', 'Atlas')
  await p.waitForSelector('.a-album .a-cell')
  const openMs = Date.now() - t0
  await sleep(1600)
  const stats = await p.evaluate(() => ({ cells: document.querySelectorAll('.a-cell').length, drawn: document.querySelectorAll('.a-cell .jc, .a-cell [class*="cc-"]').length, groups: document.querySelectorAll('.a-group').length }))
  console.log('open', openMs, 'ms', JSON.stringify(stats))
  await p.screenshot({ path: `${OUT}/1-scroll.png` })
  // scroll down: more cards get drawn
  // faces are drawn a few per frame (Album.tsx, 2026-12-02); this software-rendered browser needs longer than a real one
  await p.evaluate(() => document.querySelector('.a-scroll').scrollBy(0, 2500)); await sleep(2500)
  console.log('after scroll drawn', await p.evaluate(() => document.querySelectorAll('.a-cell .a-ph').length), 'placeholders left')
  await p.screenshot({ path: `${OUT}/2-scrolled.png` })
  // a country, then a region
  await click('.a-row-country'); await sleep(1200)
  await click('.a-row-region'); await sleep(1200)
  await p.screenshot({ path: `${OUT}/3-region.png` })
  // rarity chip + size L
  await click('.a-crumbs button', 'All places'); await sleep(900)
  await click('.a-chips button', 'Epic'); await sleep(1000)
  await click('.a-sizes button:last-child'); await sleep(1100)
  await p.screenshot({ path: `${OUT}/4-epic-large.png` })
  // pages view
  await click('.a-chips button', 'All'); await sleep(900)
  await click('.a-seg button', 'Pages'); await sleep(1400)
  await p.screenshot({ path: `${OUT}/5-pages.png` })
  await click('.a-album-foot button:last-child'); await sleep(1200)
  // contents search
  await p.type('.a-contents .a-find input', 'ontario'); await sleep(600)
  await p.screenshot({ path: `${OUT}/6-find.png` })
  // open a card, Escape closes only the card
  await click('.a-slot.lift'); await sleep(900)
  await p.keyboard.press('Escape'); await sleep(500)
  console.log('album still open after card Esc:', await p.evaluate(() => !!document.querySelector('.a-album')))
  // show on map
  await click('.a-row-region'); await sleep(1800)
  console.log('showing', await p.evaluate(() => document.querySelector('.a-crumbs').textContent), await p.evaluate(() => document.querySelectorAll('.a-slot.lift').length), 'cards on the spread')
  await click('.a-mapbtn'); await sleep(2600)
  console.log('album closed:', await p.evaluate(() => !document.querySelector('.a-album')), 'zoom', await p.evaluate(() => window.__world.getZoom().toFixed(2)))
  await p.screenshot({ path: `${OUT}/7-show-on-map.png` })
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
} finally { await b.close() }
