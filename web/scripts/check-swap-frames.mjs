// Frames of the globe swap in both directions (developer, 2026-12-05: "the transitions isn't smooth enough"). In the
// demo with a collection; prints whether a View Transition ran and any page errors, and saves frames.
//   node scripts/check-swap-frames.mjs <out folder>      (dev server on http://localhost:5176, or PORT=...)
import puppeteer from 'puppeteer-core'
const out = process.argv[2], URL = `http://localhost:${process.env.PORT ?? 5176}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); const errors = []
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) })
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
  // Note every View Transition the page starts
  await p.evaluate(() => { const st = document.startViewTransition.bind(document); window.__vt = []
    document.startViewTransition = (f) => { const t = st(f); const r = { at: performance.now() }; window.__vt.push(r); t.finished.then(() => { r.done = performance.now() - r.at }, (e) => { r.err = String(e) }); return t } })
  const shoot = async (tag, until) => { let i = 0; const t0 = Date.now()
    while (Date.now() - t0 < until) { await p.screenshot({ path: `${out}/${tag}-${String(i++).padStart(2, '0')}.png` }) } return i }
  // Animations at a tenth of their speed (SLOW=1 by default off) so the frames catch the middle of the move
  const cdp = await p.createCDPSession(); await cdp.send('Animation.enable')
  const rate = process.env.SLOW ? 0.1 : 1
  await p.click('.hm-go'); await p.waitForFunction(() => window.__vt.length && window.__vt.every((r) => r.done != null), { timeout: 20000 }); await sleep(500); await cdp.send('Animation.setPlaybackRate', { playbackRate: rate })
  await p.evaluate(() => { window.__vt.length = 0 })
  await p.click('.gb-btn'); console.log('to home frames:', await shoot('out', rate < 1 ? 7000 : 1500))
  await p.waitForFunction(() => window.__vt.length && window.__vt.every((r) => r.done != null), { timeout: 30000 }); await sleep(300)
  await p.click('.hm-go'); console.log('to globe frames:', await shoot('in', rate < 1 ? 12000 : 4000))
  console.log('transitions:', JSON.stringify(await p.evaluate(() => window.__vt)))
  console.log(errors.length ? errors.join('\n') : 'no page errors')
} finally { await b.close() }
