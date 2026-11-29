// Screenshots of the card redesign mock-ups (web/mock/cards.html), one full page per direction at 2x.
//   node scripts/shot-cards-mock.mjs [outDir] [dirs]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const OUT = process.argv[2] || '../minimap-previews/redesign/cards'
const DIRS = (process.argv[3] || 'a,b,c').split(',')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()) })
  await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 2 })
  for (const d of DIRS) {
    await page.goto(`http://localhost:5173/mock/cards.html?d=${d}`, { waitUntil: 'networkidle0', timeout: 60000 })
    await page.waitForFunction(() => document.body.dataset.ready === '1', { timeout: 30000 })
    await page.evaluate(() => document.fonts.ready)
    await sleep(1200)
    await page.screenshot({ path: `${OUT}/${d}-sheet.png`, fullPage: true })
    // one close-up of the Legendary for detail
    const big = (await page.$$('.row-big .slot'))[0]
    await big.screenshot({ path: `${OUT}/${d}-legendary.png` })
    const third = (await page.$$('.row-big .slot'))[2]
    await page.addStyleTag({ content: '.row-big .slot:nth-child(3) { padding: 70px 40px 10px; }' })
    if (d === 'c') await third.screenshot({ path: `${OUT}/${d}-breakout.png` })
    const rare = (await page.$$('.row .slot'))[1]
    await rare.screenshot({ path: `${OUT}/${d}-rare.png` })
    console.log(d, 'ok')
  }
} finally {
  await browser.close()
}
