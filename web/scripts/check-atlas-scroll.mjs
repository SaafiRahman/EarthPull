// Atlas Scroll view at scale (?big=1, ~1,500 cards): small cards, scrolled to the middle (sticky region heading),
// and how smooth a long scroll is (frames slower than 50 ms while scrolling).
//   node scripts/check-atlas-scroll.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const OUT = process.argv[2] || '../minimap-previews/redesign/atlas-scroll'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 120000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.setViewport({ width: 1600, height: 900 })
  await page.goto('http://localhost:5173/mock/?d=a&s=collection&big=1', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForSelector('.a-scroll .a-cell', { timeout: 60000 })
  await sleep(4000)
  await (await page.$('.a-sizes button[aria-label="Card size S"]')).click()
  await sleep(2500)
  await page.screenshot({ path: `${OUT}/3-scroll-small-cards.png` })
  const V = process.env.VARIANT || ''
  await page.evaluate((v) => {
    const st = document.createElement('style')
    st.textContent = (v.includes('nomap') ? '.mock-map, .maplibregl-marker { display: none !important; } ' : '')
      + (v.includes('nofx') ? '.a-scroll *, .a-scroll *::before, .a-scroll *::after { animation: none !important; filter: none !important; box-shadow: none !important; mix-blend-mode: normal !important; } ' : '')
      + (v.includes('noblur') ? '* { backdrop-filter: none !important; } ' : '')
    document.head.appendChild(st)
  }, V)
  await sleep(1000)
  const stats = await page.evaluate(async () => {
    const el = document.querySelector('.a-scroll')
    const long = []
    let last = performance.now(), frames = 0
    const end = el.scrollHeight - el.clientHeight
    await new Promise((res) => {
      const step = () => {
        const now = performance.now(); if (frames++) long.push(now - last); last = now
        el.scrollTop += 60
        if (el.scrollTop < Math.min(end, 9000)) requestAnimationFrame(step); else res()
      }
      requestAnimationFrame(step)
    })
    el.scrollTop = Math.min(end, 4200)
    return { cards: document.querySelectorAll('.a-cell').length, height: el.scrollHeight, frames, over50: long.filter((t) => t > 50).length, avg: long.reduce((a, b) => a + b, 0) / long.length }
  })
  await sleep(1500)
  await page.screenshot({ path: `${OUT}/4-scrolled-sticky-heading.png` })
  console.log(V || 'as is', JSON.stringify(stats))
} finally {
  await browser.close()
}
