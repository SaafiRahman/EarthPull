// The release build's map (2026-12-03): the live site showed no card stacks because the release build shipped without
// MapLibre's worker, and every map check before ran on the dev server. Seeds a small demo collection, opens the
// release build (`npx vite build` then `npx vite preview --port 4173`) and counts the stacks.
//   node scripts/check-release-map.mjs        (needs the dev server on 5173 too, to build the demo collection)
import puppeteer from 'puppeteer-core'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: false, args: ['--window-size=1600,1000'], defaultViewport: null })
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
const saved = await p.evaluate(async () => {
  const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
  let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
  for (let i = 0; i < 4; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
  return JSON.stringify({ ...s, packs: 3 })
})
const p2 = await b.newPage(); p2.on('pageerror', (e) => errs.push(e.message)); p2.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
await p2.evaluateOnNewDocument((s) => { if (location.port === '4173') localStorage.setItem('ptp-demo-v1', s) }, saved)
await p.close()
const pp = p2
await pp.goto('http://localhost:4173/', { waitUntil: 'domcontentloaded' }); await sleep(9000)
await pp.mouse.move(800,400); await pp.mouse.wheel({deltaY:-100}); await sleep(2500)
console.log(await pp.evaluate(async () => { const m = window.__world; if (!m) return 'no __world'; const s = m.getSource('owned'); return JSON.stringify({ src: !!s, loaded: s && m.isSourceLoaded('owned'), data: s ? (await s.getData()).features.length : -1, feats: s ? m.querySourceFeatures('owned').length : -1, owned: JSON.parse(localStorage.getItem('ptp-demo-v1')).owned?.length, layers: m.getStyle().layers.length }) }))
console.log('release build stacks:', await pp.evaluate(() => document.querySelectorAll('.st-marker').length), 'errors:', errs.slice(0, 3))
await b.close()
