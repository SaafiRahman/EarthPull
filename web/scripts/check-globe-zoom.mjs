// The home globe is interactive (2026-11-29): wheel zooms, drag moves, the zoom buttons work.
//   node scripts/check-globe-zoom.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/live-stage3'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 6; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await p.reload({ waitUntil: 'domcontentloaded' })
  await sleep(7000)
  const cam = () => p.evaluate(() => { const W = window.__world; return { z: +W.getZoom().toFixed(2), lng: +W.getCenter().lng.toFixed(1) } })
  const a = await cam()
  await p.mouse.move(980, 380)
  for (let i = 0; i < 8; i++) { await p.mouse.wheel({ deltaY: -240 }); await sleep(120) }
  await sleep(1500)
  const bz = await cam()
  await p.mouse.move(800, 350); await p.mouse.down(); await p.mouse.move(600, 350, { steps: 12 }); await p.mouse.up(); await sleep(1200)
  const c = await cam()
  await p.screenshot({ path: `${OUT}/zoomed-in.png` })
  await p.click('.maplibregl-ctrl-zoom-out'); await sleep(900)
  const d = await cam()
  console.log(JSON.stringify({ start: a, afterWheel: bz, afterDrag: c, afterZoomOut: d, stacks: await p.$$eval('.st', (e) => e.length) }))
} finally { await b.close() }
