// The map's shop panel height (developer, 2026-12-04: a scrollbar on a 1080p monitor). Loads the staging-like preview
// (/#minishop-staging: Buy one, the local pack's countdown, the testing links) with free packs in hand, at common
// browser window heights, and prints whether the panel has to scroll.
//   node scripts/measure-minishop.mjs        (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage()
  await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('ptp-demo-v1') || '{}'); localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...s, packs: 2, opened: s.opened ?? 1, localDay: new Date().toISOString().slice(0, 10), lastLocalAt: Date.now() })) })
  // 1080p at 100% (taskbar, tabs and address bar; with a bookmarks bar), 1440p, a 1080p laptop at 125%
  for (const [w, h] of [[1920, 945], [1920, 912], [2560, 1305], [1536, 730]]) {
    await p.setViewport({ width: w, height: h })
    await p.goto('about:blank'); await p.goto(`${URL}#minishop-staging`, { waitUntil: 'domcontentloaded' }); await sleep(3000)
    const r = await p.evaluate(() => { const e = document.querySelector('.h-packs.ms'); return { client: e.clientHeight, scroll: e.scrollHeight } })
    console.log(`${w}x${h}`.padEnd(10), `panel ${r.client} of ${r.scroll} px`, r.scroll > r.client + 1 ? `SCROLLS (${r.scroll - r.client} px too tall)` : 'fits')
  }
} finally { await b.close() }
