// Trades page check (2026-12-04): screenshots of the dev preview (/#trades) on desktop and phone, and any page errors.
//   node scripts/check-trades.mjs <out folder>       (dev server on http://localhost:5175)
import puppeteer from 'puppeteer-core'
const out = process.argv[2]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.setViewport({ width: 1440, height: 1000 })
  await p.goto(`http://localhost:${process.env.PORT ?? 5175}/`, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 12; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  const shot = async (hash, name, click, w = 1440, h = 1000) => {
    await p.setViewport({ width: w, height: h })
    await p.goto('about:blank'); await p.goto(`http://localhost:${process.env.PORT ?? 5175}/${hash}`, { waitUntil: 'domcontentloaded' }); await sleep(3500)
    if (click) { await p.evaluate((t) => [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(t))?.click(), click); await sleep(1500) }
    await p.screenshot({ path: `${out}/${name}.png`, fullPage: false })
  }
  await shot('#trades', 'requests')
  await shot('#trades/new', 'new')
  await shot('#trades/counter', 'counter')
  await shot('#trades', 'friends', 'Friends')
  await shot('#trades', 'phone-requests', null, 390, 844)
  await shot('#trades/new', 'phone-new', null, 390, 844)
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
