// Sweeps the pointer across each foil card and screenshots several positions (checks for seams in the foil).
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/foil-seam'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 900 })
  await page.goto('http://localhost:5173/mock/cards.html?d=c', { waitUntil: 'networkidle0', timeout: 60000 })
  await page.waitForFunction(() => document.body.dataset.ready === '1')
  await page.evaluate(() => document.querySelector('.row-var').scrollIntoView({ block: 'center' }))
  await sleep(600)
  const card = (await page.$$('.row-var .tilt'))[2]
  const b = await card.boundingBox()
  for (const fx of [0.02, 0.25, 0.5, 0.75, 0.98]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * 0.5); await sleep(350)
    await card.screenshot({ path: `${OUT}/epic-${Math.round(fx * 100)}.png` })
  }
  console.log('ok')
} finally { await browser.close() }
