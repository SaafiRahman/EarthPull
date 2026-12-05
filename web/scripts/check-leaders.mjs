// Leaderboards (developer, 2026-12-04), in the demo: seeds a collection, opens Awards > Leaderboards and screenshots
// each board on desktop, and one on a phone. Prints each board's rows.
//   node scripts/check-leaders.mjs <out folder>      (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const out = process.argv[2], URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    localStorage.removeItem('ptp-board')
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1, hometown: { id: 'x', label: 'Toronto', lat: 43.7, lon: -79.4 } }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 40; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(6000)
  const click = (sel, text) => p.evaluate((s, t) => [...document.querySelectorAll(s)].find((x) => !t || x.textContent.trim().startsWith(t))?.click(), sel, text)
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.lb-row')].map((r) => r.innerText.replace(/\s+/g, ' ')).join(' | '))
  await click('.h-rail button, nav button', 'Awards'); await sleep(800)
  await click('.ac-tabs button', 'Leaderboards'); await sleep(600)
  for (const [k, label] of [['places', 'Most discovered'], ['rarity', 'Rarest cards'], ['stamps', 'Most Stamps']]) {
    await click('.lb-boards button', label); await sleep(500)
    console.log(`${label}: ${await p.evaluate(() => document.querySelector('.lb-you')?.innerText.replace(/\s+/g, ' '))}\n  ${(await rows()).slice(0, 260)}`)
    await p.screenshot({ path: `${out}/leaders-${k}.png` })
  }
  await click('.lb-boards button', 'Rarest cards'); await p.setViewport({ width: 390, height: 844 }); await sleep(800)
  await p.screenshot({ path: `${out}/leaders-phone.png` })
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
