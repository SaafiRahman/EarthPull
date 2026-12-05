// The globe on/off (developer, 2026-12-05), in the demo: the first-visit question (headless Chrome draws in software,
// so it should suggest Light and say why), Full, then Hide globe (the map is unmounted), kept after a reload, and the
// question on a phone. Prints what it finds.
//   node scripts/check-globe-toggle.mjs <out folder>      (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const out = process.argv[2], URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    localStorage.removeItem('ptp-globe'); localStorage.removeItem('ptp-effects')
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1, hometown: { id: 'x', label: 'Toronto', lat: 43.7, lon: -79.4 } }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 20; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(4000)
  const has = (sel) => p.evaluate((s) => !!document.querySelector(s), sel)
  const click = (sel, text) => p.evaluate((s, t) => [...document.querySelectorAll(s)].find((x) => !t || x.textContent.trim().startsWith(t))?.click(), sel, text)
  console.log('question shown:', await has('.gc'), '· globe drawn behind it:', await has('.world-map'))
  console.log('suggested:', await p.evaluate(() => document.querySelector('.gc-opt small')?.closest('.gc-opt')?.querySelector('b')?.firstChild?.textContent), '· warning:', await has('.gc-warn'))
  await p.screenshot({ path: `${out}/globe-question.png` })
  await click('.gc-opt', 'Full'); await click('.gc-go'); await sleep(4000)
  console.log('after Full: globe', await has('.world-map'), '· effects', await p.evaluate(() => localStorage.getItem('ptp-effects')))
  await click('.gb-btn'); await sleep(800)
  console.log('after Hide: globe', await has('.world-map'), '· canvases', await p.evaluate(() => document.querySelectorAll('canvas').length), '· effects', await p.evaluate(() => localStorage.getItem('ptp-effects')), '· filter button', await has('.mf-btn'))
  await p.screenshot({ path: `${out}/globe-off.png` })
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(3000)
  console.log('after reload: question', await has('.gc'), '· globe', await has('.world-map'), '· button says', await p.evaluate(() => document.querySelector('.gb-btn')?.textContent))
  await click('.h-rail button, nav button', 'Profile'); await sleep(800)
  await p.screenshot({ path: `${out}/globe-profile.png` })
  await click('[aria-label="Globe"]'); await sleep(300); await click('.h-close'); await sleep(3000)
  console.log('Profile switch on: globe', await has('.world-map'))
  await p.evaluate(() => localStorage.removeItem('ptp-globe')); await p.setViewport({ width: 390, height: 844 }); await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(3000)
  await p.screenshot({ path: `${out}/globe-question-phone.png` })
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
