// The Obsidian 1 of 1 on every rarity, from the /#cards preview page (2026-12-04): a close-up of each card, the same
// card tilted with the pointer over it, and the small collection size. Needs the dev server.
//   node scripts/shot-obsidian.mjs [outDir] [port]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/obsidian'
const PORT = process.argv[3] || '5173'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Shoot a little past the card so its halo shows
const shoot = async (p, el, path) => {
  const b = await el.boundingBox(), sy = await p.evaluate(() => window.scrollY), m = 28
  await p.screenshot({ path, clip: { x: b.x - m, y: b.y + sy - m, width: b.width + 2 * m, height: b.height + 2 * m } })
}
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto(`http://localhost:${PORT}/#cards`, { waitUntil: 'networkidle2' })
  await p.waitForSelector('[data-obsidian] .sv'); await sleep(2500)
  const row = await p.$('[data-obsidian="Mythic"]')
  await (await row.evaluateHandle((el) => el.parentElement)).screenshot({ path: `${OUT}/row.png` })
  for (const t of ['Mythic', 'Rare', 'Common', 'sm']) {
    const el = await p.$(`[data-obsidian="${t}"]`)
    await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await sleep(400)
    await shoot(p, el, `${OUT}/${t.toLowerCase()}.png`)
  }
  // Tilted, with the light where the pointer is
  const el = await p.$('[data-obsidian="Legendary"]'); const box = await el.boundingBox()
  await p.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.25); await sleep(700)
  await shoot(p, el, `${OUT}/legendary-tilt.png`)
  await p.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8); await sleep(700)
  await shoot(p, el, `${OUT}/legendary-tilt2.png`)
} catch (e) { console.log('FAILED', String(e).slice(0, 200)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
