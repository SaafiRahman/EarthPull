// Videos of the redesign mock-ups with their animations: home entrance, open the collection, use it, close it.
//   node scripts/record-mocks.mjs <a|b|c> [outDir] [reduce]    then python scripts/frames-to-mp4.py <outDir>/<d>-frames <mp4>
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const D = process.argv[2] || 'a'
const OUT = process.argv[3] || '../minimap-previews/redesign/motion'
const REDUCE = process.argv[4] === 'reduce'
const W = 1600, H = 900
const FR = `${OUT}/${D}${REDUCE ? '-reduce' : ''}-frames`
rmSync(FR, { recursive: true, force: true }); mkdirSync(FR, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.setViewport({ width: W, height: H })
  // Warm the cache first so the recording shows the animation, not loading
  await page.goto(`http://localhost:5173/mock/?d=${D}`, { waitUntil: 'networkidle0' })
  await sleep(3000)
  const cdp = await page.createCDPSession()
  const frames = []
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data })
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 })
  await page.goto(`http://localhost:5173/mock/?d=${D}${REDUCE ? '&reduce=1' : ''}`, { waitUntil: 'domcontentloaded' })
  await sleep(5500)
  const click = async (sel, text) => {
    for (const h of await page.$$(sel)) if (!text || (await h.evaluate((e) => e.textContent)).includes(text)) {
      const b = await h.boundingBox(); if (!b) continue
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await sleep(250)
      await h.click(); return true
    }
    console.log('not found', sel, text); return false
  }
  if (D === 'a') {
    await click('.a-open'); await sleep(900) // hover sheen + press
    await click('.a-tab', 'Atlas'); await sleep(2200)
    await click('.a-row-region', 'South Dakota'); await sleep(1500)
    await click('.a-row-country', 'Mexico'); await sleep(1800)
    await click('.a-chips button', 'All'); await sleep(400)
    await click('.a-row-country', 'United States'); await sleep(1500)
    await click('.a-row-region', 'All of'); await sleep(1500)
    await click('.a-chips button', 'Rare'); await sleep(1500)
    await click('.a-mapbtn'); await sleep(2500)
  } else if (D === 'b') {
    await click('.b-open'); await sleep(900)
    await click('.b-rail button', 'Cards'); await sleep(2500)
    await click('.b-x'); await sleep(1800)
  } else {
    await click('.c-open'); await sleep(900)
    await click('.c-coll-btn'); await sleep(2500)
    await click('.c-x'); await sleep(1800)
  }
  await cdp.send('Page.stopScreencast')
  frames.forEach((f, i) => writeFileSync(`${FR}/${String(i).padStart(5, '0')}_${f.t.toFixed(4)}.jpg`, Buffer.from(f.data, 'base64')))
  console.log(`${frames.length} frames over ${(frames.at(-1).t - frames[0].t).toFixed(1)} s -> ${FR}`)
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors')
} finally {
  await browser.close()
}
