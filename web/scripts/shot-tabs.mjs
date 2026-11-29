// Screenshots of each top-level screen (Packs home, Collection, Map) with a seeded collection, for the redesign's
// before/after. node scripts/shot-tabs.mjs [width] [height] [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const W = +(process.argv[2] || 1907), H = +(process.argv[3] || 904)
const OUT = process.argv[4] || `../minimap-previews/redesign/current-${W}x${H}`
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.setViewport({ width: W, height: H })
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  // A collection of 30 pulls so Collection and Map have something to show
  await page.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts')
    const g = await import('/src/game.ts')
    const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }
    let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 6; i++) { const r = g.openPack(pool, { ...s, packs: 3 }, rng); s = r.state ?? s }
    s.packs = 3
    localStorage.setItem('ptp-demo-v1', JSON.stringify(s))
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await sleep(1500)
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log(`${OUT}/${name}.png`) }
  const tab = async (label) => { for (const b of await page.$$('header nav button')) if ((await b.evaluate((e) => e.textContent)).includes(label)) { await b.click(); return } }
  await shot('1-packs')
  await tab('Collection'); await sleep(1500); await shot('2-collection')
  await tab('Map'); await sleep(6000); await shot('3-map')
} finally {
  await browser.close()
}
