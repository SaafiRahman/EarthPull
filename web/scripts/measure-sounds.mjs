// Every sound on the /#sounds page rendered offline: length and peak level, and any errors (sound pass, 2026-12-04).
//   node scripts/measure-sounds.mjs [port]
import puppeteer from 'puppeteer-core'
const PORT = process.argv[2] || '5173'
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []
try {
  const p = await b.newPage()
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto(`http://localhost:${PORT}/#sounds`, { waitUntil: 'networkidle2' })
  await p.waitForSelector('[data-sound]')
  await p.evaluate(() => localStorage.setItem('ptp-muted', '0'))
  await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Measure').click())
  await p.waitForFunction(() => window.__levels, { timeout: 60000 })
  const lv = await p.evaluate(() => window.__levels)
  for (const [k, v] of Object.entries(lv)) console.log(k.padEnd(30), v)
  // Click every sound live too (catches errors in the timed chains)
  for (const el of await p.$$('[data-sound]')) await el.click()
  await new Promise((r) => setTimeout(r, 5000))
} catch (e) { console.log('FAILED', String(e).slice(0, 300)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
