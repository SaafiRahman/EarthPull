// Video of the card redesign mock-ups: the pointer drifts over the large Legendary and Mythic so the tilt, foils and
// animations show. node scripts/record-cards-mock.mjs [d] [outDir]   then python scripts/frames-to-mp4.py <frames> <mp4>
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const D = process.argv[2] || 'c'
const ROW = process.argv[4] || '.row-big'
const OUT = process.argv[3] || '../minimap-previews/redesign/cards-c2'
const FR = `${OUT}/${D}-frames`
rmSync(FR, { recursive: true, force: true }); mkdirSync(FR, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 900 })
  await page.goto(`http://localhost:5173/mock/cards.html?d=${D}`, { waitUntil: 'networkidle0', timeout: 60000 })
  await page.waitForFunction(() => document.body.dataset.ready === '1', { timeout: 30000 })
  // frame the big row
  await page.evaluate((row) => [...document.querySelectorAll(row)].at(-1).scrollIntoView({ block: 'center' }), ROW)
  await sleep(800)
  const boxes = await Promise.all((await page.$$(ROW + ' .tilt')).slice(-3).map((h) => h.boundingBox()))
  const cdp = await page.createCDPSession()
  const frames = []
  cdp.on('Page.screencastFrame', async (f) => { frames.push({ t: f.metadata.timestamp, data: f.data }); await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 })
  await sleep(1500)
  for (const b of boxes) {
    // a slow figure-eight over the card
    for (let i = 0; i <= 90; i++) {
      const t = (i / 90) * Math.PI * 2
      await page.mouse.move(b.x + b.width * (0.5 + 0.38 * Math.sin(t)), b.y + b.height * (0.5 + 0.32 * Math.sin(2 * t)))
      await sleep(40)
    }
    await page.mouse.move(b.x + b.width + 60, b.y + b.height / 2)
    await sleep(1200)
  }
  await cdp.send('Page.stopScreencast')
  frames.forEach((f, i) => writeFileSync(`${FR}/${String(i).padStart(5, '0')}_${f.t.toFixed(4)}.jpg`, Buffer.from(f.data, 'base64')))
  console.log(`${frames.length} frames -> ${FR}`)
} finally {
  await browser.close()
}
