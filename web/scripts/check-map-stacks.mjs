// Map card stacks (stage 3): clicking a single place opens its card; clicking a group zooms in until it splits.
//   node scripts/check-map-stacks.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/live-stage3'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 })
  const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 6; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' })
  await sleep(7000)
  const before = await p.$$eval('.st', (els) => els.length)
  // a single place
  const single = await p.$('.st:not(:has(b:not([hidden])))')
  const name = await single.evaluate((e) => e.getAttribute('aria-label'))
  await single.click(); await sleep(900)
  const opened = await p.$eval('[role="dialog"]', (e) => e.getAttribute('aria-label')).catch(() => null)
  await p.screenshot({ path: `${OUT}/single-open.png` })
  await p.keyboard.press('Escape'); await sleep(500)
  // the biggest group
  const groups = await p.$$('.st:has(b:not([hidden]))')
  let big = groups[0], n = 0
  for (const g of groups) { const k = +(await g.$eval('b', (e) => e.textContent)); if (k > n) { n = k; big = g } }
  const z0 = await p.evaluate(() => window.__world.getZoom())
  const box = await big.boundingBox()
  const onTop = await big.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e.contains(t) ? 'stack' : (t?.className || t?.tagName) })
  console.log('group at', Math.round(box.x), Math.round(box.y), 'top element:', onTop)
  await big.click(); await sleep(2500)
  const z1 = await p.evaluate(() => window.__world.getZoom())
  await p.screenshot({ path: `${OUT}/group-zoomed.png` })
  console.log(JSON.stringify({ stacks: before, single: name, opened, group: n, zoom: [z0.toFixed(2), z1.toFixed(2)], stacksAfter: await p.$$eval('.st', (els) => els.length) }))
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
