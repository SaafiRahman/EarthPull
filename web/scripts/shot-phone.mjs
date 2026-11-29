// Phone pass (2026-11-29): every screen at phone size. node scripts/shot-phone.mjs [outDir] [width] [height]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/phone'
const W = +(process.argv[3] || 390), H = +(process.argv[4] || 844)
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage()
  await p.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  p.on('pageerror', (e) => errors.push(String(e)))
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  // a collection of 40 packs, effects full
  await p.evaluate(async () => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 5; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < 40; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 3, localDay: null }))
    localStorage.setItem('ptp-effects', 'full')
  })
  await p.reload({ waitUntil: 'domcontentloaded' })
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` })
  const tapText = async (text, sel = 'button') => {
    for (let t = 0; t < 40; t++) {
      const ok = await p.evaluate((text, sel) => { const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)); if (el) { el.click(); return true } return false }, text, sel)
      if (ok) return true
      await sleep(250)
    }
    console.log('no', text); return false
  }
  await p.waitForFunction(() => [...document.querySelectorAll('button')].some((e) => e.textContent.includes('Open a pack')), { timeout: 30000 })
  await sleep(3500)
  await shot('01-home')
  await tapText('Local pack'); await sleep(900); await shot('02-local-panel')
  await tapText('Local pack'); await sleep(500)
  await tapText('Atlas'); await sleep(2000); await shot('03-album')
  await p.evaluate(() => document.querySelector('.a-where-btn')?.click()); await sleep(800)
  await p.evaluate(() => document.querySelector('.a-row-country')?.click()); await sleep(900); await shot('03b-places')
  await p.evaluate(() => document.querySelector('.a-row-region')?.click()); await sleep(1500); await shot('03c-region')
  await p.evaluate(() => document.querySelector('.a-where-btn')?.click()); await sleep(600)
  await p.evaluate(() => document.querySelector('.a-row-all')?.click()); await sleep(1200)
  await p.evaluate(() => document.querySelector('.a-scroll, .a-book')?.scrollIntoView()); await sleep(600); await shot('04-album-cards')
  await tapText('Pages'); await sleep(1500); await shot('05-album-pages')
  await p.evaluate(() => document.querySelector('.a-cell, .a-slot.lift')?.click()); await sleep(1500); await shot('06-card-view')
  await p.keyboard.press('Escape'); await sleep(500); await p.keyboard.press('Escape'); await sleep(900)
  // a pack
  await tapText('Open a pack'); const pack = await p.waitForSelector('.pack'); await sleep(1500); await shot('07-pack')
  await pack.tap(); await sleep(4500); await shot('08-cards')
  await p.evaluate(() => document.querySelector('button.flip:not(.flipped)')?.click()); await sleep(2500); await shot('09-first-flip')
  await tapText('Reveal all'); await sleep(3500); await shot('10-revealed')
  await p.evaluate(() => { const r = document.querySelector('.pack-row'); r?.scrollTo({ left: r.scrollWidth }) }); await sleep(1500); await shot('11-last-card')
  await tapText('Done'); await sleep(3500); await shot('12-home-after')
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
} finally { await b.close() }
