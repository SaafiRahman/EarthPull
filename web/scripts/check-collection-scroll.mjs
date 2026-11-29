// Baseline for check-atlas-scroll.mjs: the current site's Collection tab with ~1,500 cards (300 packs), scrolled the
// same way in the same headless browser. Prints average frame time while scrolling.
import puppeteer from 'puppeteer-core'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 180000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 900 })
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await sleep(3000)
  await page.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts')
    const g = await import('/src/game.ts')
    const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }
    let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 300; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3 }))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(4000)
  for (const b of await page.$$('header nav button')) if ((await b.evaluate((e) => e.textContent)).includes('Collection')) { await b.click(); break }
  await sleep(8000)
  const stats = await page.evaluate(async () => {
    const long = []
    let last = performance.now(), frames = 0
    await new Promise((res) => {
      const step = () => {
        const now = performance.now(); if (frames++) long.push(now - last); last = now
        window.scrollBy(0, 60)
        if (window.scrollY < 9000 && frames < 300) requestAnimationFrame(step); else res()
      }
      requestAnimationFrame(step)
    })
    return { cards: document.querySelectorAll('.tcg').length, frames, avg: long.reduce((x, y) => x + y, 0) / long.length }
  })
  console.log('current site', JSON.stringify(stats))
} finally {
  await browser.close()
}
