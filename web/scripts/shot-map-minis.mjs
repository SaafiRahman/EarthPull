// Map mini rarity cards (2026-11-29): a big collection (PACKS, default 120) zoomed out, mid and close.
//   node scripts/shot-map-minis.mjs [outDir] [packs]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/map-minis'
const PACKS = +(process.argv[3] || 120)
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1.5 })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (n) => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < n; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  }, PACKS)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await sleep(8000)
  await p.screenshot({ path: `${OUT}/1-far.png` })
  for (const [name, cam] of [['2-mid', { center: [-80, 40], zoom: 4.6 }], ['3-close', { center: [-74.2, 40.8], zoom: 7.5 }]]) {
    await p.evaluate((c) => window.__world.jumpTo(c), cam)
    await sleep(3500)
    await p.screenshot({ path: `${OUT}/${name}.png` })
  }
  console.log('ok')
} finally { await b.close() }
