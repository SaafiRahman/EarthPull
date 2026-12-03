// Redesign stage 2 (2026-12-03): the survey-sheet card face on the /#cards preview page, every rarity and variant.
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/cards'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/#cards', { waitUntil: 'networkidle2' })
  await p.waitForSelector('.sv'); await sleep(2500)
  await p.screenshot({ path: `${OUT}/preview.png`, fullPage: true })
} catch (e) { console.log('FAILED', String(e).slice(0, 200)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
