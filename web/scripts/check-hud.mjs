// Redesign stage 1 (2026-12-03): the side rail, pack panels, progress, latest finds and Profile, on desktop and phone.
//   node scripts/check-hud.mjs [outDir] [packs]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/hud'
const PACKS = +(process.argv[3] || 120)
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (n) => {
    const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
    let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 11; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    for (let i = 0; i < n; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
    const home = { id: 'h', label: 'Denver', lat: 39.74, lon: -104.99 }
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 2, nextRefill: Date.now() + 50 * 60000, hometown: home, here: home }))
  }, PACKS)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.waitForSelector('.h-rail', { timeout: 30000 })
  await sleep(4500)
  await p.screenshot({ path: `${OUT}/1-map.png` })
  const click = (sel, text) => p.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.trim().startsWith(text)); if (el) el.click(); return !!el
  }, sel, text)
  await click('.h-rail-item', 'Profile'); await sleep(800)
  await p.screenshot({ path: `${OUT}/2-profile.png` })
  await click('.h-rail-item', 'Atlas'); await sleep(1500)
  await p.screenshot({ path: `${OUT}/3-atlas.png` })
  await p.evaluate(() => document.querySelector('.sv')?.closest('button, [role=button], .a-cell, li')?.click()); await sleep(1500)
  await p.screenshot({ path: `${OUT}/3b-card.png` })
  await p.keyboard.press('Escape'); await sleep(500)
  await click('.h-rail-item', 'Map'); await sleep(500)
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.h-rail'); await sleep(4500)
  await p.screenshot({ path: `${OUT}/4-phone.png` })
  await click('.h-rail-item', 'Profile'); await sleep(800)
  await p.screenshot({ path: `${OUT}/5-phone-profile.png` })
} finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
