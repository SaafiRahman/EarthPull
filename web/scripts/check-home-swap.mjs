// The globe-free home page and its swap with the globe (developer, 2026-12-05), in the demo. Screenshots the home
// page (desktop, laptop, phone), frames during each swap, and prints which layers are on the page at each moment.
//   node scripts/check-home-swap.mjs <out folder>      (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const out = process.argv[2], URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    localStorage.setItem('ptp-globe', 'off')
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1, hometown: { id: 'x', label: 'Toronto', lat: 43.7, lon: -79.4 } }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 40; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4000)
  const layers = () => p.evaluate(() => `globe ${document.querySelector('.globe-layer')?.className.split(' ')[1] ?? '-'} · home ${document.querySelector('.hm-layer')?.className.split(' ')[1] ?? '-'} · canvases ${document.querySelectorAll('canvas').length}`)
  console.log('start:', await layers())
  await p.screenshot({ path: `${out}/home.png` })
  const t0 = Date.now()
  await p.click('.hm-go')
  for (const ms of [150, 700, 1500, 3000]) { await sleep(ms - (Date.now() - t0)); console.log(`+${ms} ms:`, await layers()); await p.screenshot({ path: `${out}/swap-in-${ms}.png` }) }
  await sleep(2000)
  const t1 = Date.now()
  await p.click('.gb-btn')
  for (const ms of [120, 300, 800]) { await sleep(ms - (Date.now() - t1)); console.log(`hide +${ms} ms:`, await layers()); await p.screenshot({ path: `${out}/swap-out-${ms}.png` }) }
  await p.setViewport({ width: 1366, height: 680 }); await sleep(800); await p.screenshot({ path: `${out}/home-laptop.png` })
  await p.setViewport({ width: 1600, height: 860 }); await sleep(800); await p.screenshot({ path: `${out}/home-1600.png` })
  await p.setViewport({ width: 390, height: 844 }); await sleep(800); await p.screenshot({ path: `${out}/home-phone.png` })
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
