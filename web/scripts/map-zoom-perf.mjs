// Map zoom smoothness (developer, 2026-12-02: "lags a little bit when it's swapping" between more and fewer stacks).
// Fills a demo collection, then wheel-zooms the home globe in and out several times and reports frame times, plus how
// many card stacks were built (a stack that is rebuilt reloads its photo and replays its drop-in).
//   node scripts/map-zoom-perf.mjs [label] [packs]       (dev server on http://localhost:5173; HIDE=1: stacks hidden)
import puppeteer from 'puppeteer-core'
const LABEL = process.argv[2] || 'run'
const PACKS = +(process.argv[3] || 80)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// GPU=1: a visible window on the real graphics card (headless Chrome draws in software, so layer savings don't show)
const GPU = !!process.env.GPU
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: !GPU,
  args: GPU ? ['--window-size=1600,1000'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: null })
try {
  const p = await b.newPage(); if (!GPU) await p.setViewport({ width: 1600, height: 900 })
  const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (packs) => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < packs; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  }, PACKS)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await sleep(8000)
  await p.evaluate(() => {
    window.__built = 0
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('st-marker')) window.__built++ })
      .observe(document.body, { childList: true, subtree: true })
    window.__frames = []; let last = performance.now()
    const tick = (t) => { window.__frames.push(t - last); last = t; if (!window.__stop) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  if (process.env.HIDE) await p.addStyleTag({ content: '.st-marker { display: none !important; }' }) // the map alone, for comparison
  if (process.env.CSS) await p.addStyleTag({ content: process.env.CSS }) // experiments
  const start = await p.$$eval('.st', (els) => els.length)
  await p.mouse.move(800, 420)
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 14; i++) { await p.mouse.wheel({ deltaY: -120 }); await sleep(60) } // in
    await sleep(700)
    for (let i = 0; i < 14; i++) { await p.mouse.wheel({ deltaY: 120 }); await sleep(60) } // out
    await sleep(700)
  }
  const r = await p.evaluate(() => { window.__stop = true; return { frames: window.__frames.slice(1), built: window.__built } })
  const f = r.frames, total = f.reduce((a, x) => a + x, 0)
  const sorted = [...f].sort((a, x) => a - x)
  console.log(`${LABEL.padEnd(10)} stacks ${start}  fps ${(f.length / total * 1000).toFixed(1)}  frames>50ms ${f.filter((x) => x > 50).length}  >100ms ${f.filter((x) => x > 100).length}  p95 ${sorted[Math.floor(f.length * 0.95)].toFixed(0)}ms  worst ${sorted.at(-1).toFixed(0)}ms  stacks built ${r.built}`)
  if (errors.length) console.log(errors.join('\n'))
} finally { await b.close() }
