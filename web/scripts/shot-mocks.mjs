// Screenshots of the redesign mock-ups (web/mock/): every direction, home and collection.
//   node scripts/shot-mocks.mjs [width] [height] [outDir] [dirs]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const W = +(process.argv[2] || 1600), H = +(process.argv[3] || 900)
const OUT = process.argv[4] || '../minimap-previews/redesign/mocks'
const DIRS = (process.argv[5] || 'a,b,c').split(',')
const EXTRA = process.argv[6] || ''
const SCREENS = (process.argv[7] || 'home,collection').split(',')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()) })
  await page.setViewport({ width: W, height: H })
  for (const d of DIRS) for (const s of SCREENS) {
    await page.goto(`http://localhost:5173/mock/?d=${d}&s=${s}${EXTRA}`, { waitUntil: 'domcontentloaded', timeout: 90000 })
    await page.waitForFunction(() => document.body.dataset.ready === '1', { timeout: 30000 }).catch(() => console.log('map not ready'))
    await sleep(EXTRA.includes('big') ? 9000 : 3500)
    const f = `${OUT}/${d}-${s}.png`
    await page.screenshot({ path: f })
    console.log(f)
  }
} finally {
  await browser.close()
}
