// The map's Filter button and the quests' hide/show (developer, 2026-12-04). Seeds a demo collection, then takes
// screenshots: the filter panel open, Legendary + Mythic only, quests hidden, and a phone. Prints the place counts.
//   node scripts/check-map-tools.mjs <out folder>      (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const out = process.argv[2], URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    localStorage.removeItem('ptp-map-filter'); localStorage.removeItem('ptp-goals-hidden')
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1, hometown: { id: 'x', label: 'Toronto', lat: 43.7, lon: -79.4 } }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 40; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(7000)
  const click = (sel, text) => p.evaluate((s, t) => [...document.querySelectorAll(s)].find((x) => !t || x.textContent.trim().startsWith(t))?.click(), sel, text)
  const count = () => p.evaluate(() => document.querySelector('.mf-count')?.textContent)
  await click('.mf-btn'); await sleep(500)
  console.log('open:', await count())
  await p.screenshot({ path: `${out}/map-filter-open.png` })
  await click('.mf-panel button', 'Legendary'); await click('.mf-panel button', 'Mythic'); await sleep(2500)
  console.log('Legendary + Mythic:', await count())
  await p.screenshot({ path: `${out}/map-filter-legendary.png` })
  await p.keyboard.press('Escape'); await click('.gl-hide'); await sleep(800)
  console.log('quests hidden:', await p.evaluate(() => !!document.querySelector('.gl-show') && !document.querySelector('.gl')))
  await p.screenshot({ path: `${out}/map-quests-hidden.png` })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(5000)
  console.log('after reload: filter kept', await p.evaluate(() => document.querySelector('.mf-n')?.textContent), '· quests still hidden', await p.evaluate(() => !!document.querySelector('.gl-show')))
  await click('.gl-show'); await sleep(500)
  console.log('quests shown again:', await p.evaluate(() => !!document.querySelector('.gl')))
  await p.setViewport({ width: 390, height: 844 }); await sleep(1500); await click('.mf-btn'); await sleep(600)
  await p.screenshot({ path: `${out}/map-filter-phone.png` })
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
