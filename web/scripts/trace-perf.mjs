// Where the browser's time goes (developer, 2026-12-02: the map zoom and the Atlas are laggy). Records a Chrome trace
// of one scenario in a visible window (real GPU), then reports frame times and the main thread's time by kind.
//   node scripts/trace-perf.mjs zoom|atlas|idle|atlas-idle [label] [packs]   (idle: the home screen left alone for 6 s)     (dev server on http://localhost:5173)
//   URL=http://localhost:4173/ for the release build (npx vite build && npx vite preview --port 4173)
import puppeteer from 'puppeteer-core'
const SCENE = process.argv[2] || 'zoom'
const LABEL = process.argv[3] || SCENE
const PACKS = +(process.argv[4] || 80)
const URL = process.env.URL || 'http://localhost:5173/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: false, args: ['--window-size=1600,1000'], defaultViewport: null })
try {
  const p = await b.newPage()
  const errors = []; p.on('pageerror', (e) => errors.push(e.message))
  if (process.env.JS) await p.evaluateOnNewDocument(process.env.JS) // experiments: JS='...' runs before the page's own code
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  // Same seeded collection as map-zoom-perf.mjs. The release build has no /src modules: seed through the dev server's
  // copy of the state instead, written to this origin's localStorage.
  const seeded = await (async () => {
    const dev = await b.newPage(); await dev.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
    const st = await dev.evaluate(async (packs) => {
      const { loadPool } = await import('/src/data.ts'); const g = await import('/src/game.ts'); const pool = await loadPool()
      let s = { ...g.newState(), packs: 3, opened: 1 }; let a = 7; const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
      for (let i = 0; i < packs; i++) s = g.openPack(pool, { ...s, packs: 3 }, rng).state
      return JSON.stringify({ ...s, packs: 3 })
    }, PACKS)
    await dev.close(); return st
  })()
  await p.evaluate((s) => localStorage.setItem('ptp-demo-v1', s), seeded)
  await p.reload({ waitUntil: 'domcontentloaded' })
  await sleep(8000)
  await p.evaluate(() => {
    window.__frames = []; let last = performance.now()
    window.__step = 'start'; window.__long = []
    const tick = (t) => { const d = t - last; window.__frames.push(d); if (d > 100) { window.__long.push(`${Math.round(d)}ms in ${window.__step}`); (window.__longAt ??= []).push([last, t]) }; last = t; if (!window.__stop) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  if (process.env.CSS) await p.addStyleTag({ content: process.env.CSS }) // experiments: CSS='...'
  // Script time by function: a CPU profile alongside the trace
  // WARM=1: open and close the Atlas once first, as a returning visitor's browser has already built its GPU shaders
  // (a fresh test profile compiles them on first sight, a one-off stall of a few hundred ms)
  if (process.env.WARM) {
    const h = await p.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Atlas')))
    await h.asElement()?.click(); await sleep(2500)
    for (const t of ['Pages', 'Scroll']) { await p.evaluate((t) => [...document.querySelectorAll('.a-seg button')].find((e) => e.textContent.trim().startsWith(t))?.click(), t); await sleep(1200) }
    await p.keyboard.press('Escape'); await sleep(1500)
    await p.evaluate(() => { window.__frames = []; window.__long = []; window.__longAt = [] })
  }
  // NOTRACE=1: frame times only (recording a trace slows every frame a little)
  const TRACE = !process.env.NOTRACE
  const cdp = await p.createCDPSession()
  if (TRACE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start') }
  if (TRACE) await p.tracing.start({ categories: ['devtools.timeline', 'toplevel', 'disabled-by-default-devtools.timeline.stack', 'cc', 'gpu', 'viz'] })
  const t0 = Date.now()
  if (TRACE) await p.evaluate(() => { window.__sync = performance.now(); console.timeStamp('ptp-sync') })
  if (SCENE === 'idle') {
    await sleep(6000)
  } else if (SCENE === 'atlas-idle') {
    // the Atlas open and left alone (anything that keeps repainting shows here); opened before the trace starts
    await p.tracing.stop(); await cdp.send('Profiler.stop')
    const h = await p.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Atlas')))
    await h.asElement()?.click(); await sleep(3000)
    await cdp.send('Profiler.start'); await p.tracing.start({ categories: ['devtools.timeline', 'toplevel'] })
    await sleep(5000)
  } else if (SCENE === 'zoom') {
    await p.mouse.move(800, 420)
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 14; i++) { await p.mouse.wheel({ deltaY: -120 }); await sleep(60) }
      await sleep(900)
      for (let i = 0; i < 14; i++) { await p.mouse.wheel({ deltaY: 120 }); await sleep(60) }
      await sleep(900)
    }
  } else {
    const clickText = async (sel, text) => {
      await p.evaluate((s) => { window.__step = s }, `${text}`)
      const h = await p.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().startsWith(t)), sel, text)
      await h.asElement()?.click()
    }
    await clickText('button', 'Atlas'); await sleep(1500) // open
    for (const t of ['Rare', 'Epic', 'All']) { await clickText('.a-chips button', t); await sleep(1200) } // rarity tabs
    await clickText('.a-seg button', 'Pages'); await sleep(1200)
    await clickText('.a-seg button', 'Scroll'); await sleep(1200)
    await p.mouse.move(900, 600)
    await p.evaluate(() => { window.__step = 'scrolling' })
    for (let i = 0; i < 12; i++) { await p.mouse.wheel({ deltaY: 300 }); await sleep(80) } // scroll down the sheet
    await sleep(800)
  }
  const raw = TRACE ? JSON.parse(Buffer.from(await p.tracing.stop()).toString('utf8')) : null
  const { profile } = TRACE ? await cdp.send('Profiler.stop') : {}
  const secs = (Date.now() - t0) / 1000
  const f = await p.evaluate(() => { window.__stop = true; return window.__frames.slice(1) })
  const longFrames = await p.evaluate(() => window.__long)
  const total = f.reduce((a, x) => a + x, 0), sorted = [...f].sort((a, x) => a - x)
  if (!TRACE) {
    console.log(`${LABEL.padEnd(12)} fps ${(f.length / total * 1000).toFixed(1)}  frames>50ms ${f.filter((x) => x > 50).length}  >100ms ${f.filter((x) => x > 100).length}  p95 ${sorted[Math.floor(f.length * 0.95)].toFixed(0)}ms  worst ${sorted.at(-1).toFixed(0)}ms`)
    if (longFrames.length) console.log(`  frames over 100 ms: ${longFrames.join(', ')}`)
    process.exit(0)
  }

  // Main-thread time by kind, from the renderer's main thread (CrRendererMain), top-level events only
  const ev = raw.traceEvents ?? raw
  const threads = new Map(ev.filter((e) => e.name === 'thread_name').map((e) => [`${e.pid}:${e.tid}`, e.args.name]))
  const main = ev.filter((e) => e.ph === 'X' && threads.get(`${e.pid}:${e.tid}`) === 'CrRendererMain' && e.dur)
  const KIND = {
    script: ['FunctionCall', 'EvaluateScript', 'v8.callFunction', 'TimerFire', 'FireAnimationFrame', 'EventDispatch', 'RunMicrotasks', 'v8.run'],
    style: ['UpdateLayoutTree', 'RecalculateStyles', 'ScheduleStyleRecalculation'],
    layout: ['Layout'],
    paint: ['Paint', 'PrePaint', 'Layerize', 'UpdateLayer', 'PaintImage', 'CompositeLayers', 'Commit'],
    decode: ['Decode Image', 'ImageDecodeTask', 'Decode LazyPixelRef'],
  }
  const by = {}; for (const k of Object.keys(KIND)) by[k] = 0
  const names = new Map()
  for (const e of main) {
    names.set(e.name, (names.get(e.name) ?? 0) + e.dur)
    for (const [k, ns] of Object.entries(KIND)) if (ns.includes(e.name)) by[k] += e.dur
  }
  const ms = (us) => (us / 1000).toFixed(0)
  console.log(`${LABEL.padEnd(12)} fps ${(f.length / total * 1000).toFixed(1)}  frames>50ms ${f.filter((x) => x > 50).length}  >100ms ${f.filter((x) => x > 100).length}  p95 ${sorted[Math.floor(f.length * 0.95)].toFixed(0)}ms  worst ${sorted.at(-1).toFixed(0)}ms  over ${secs.toFixed(1)}s`)
  if (longFrames.length) console.log(`  frames over 100 ms: ${longFrames.join(', ')}`)
  console.log(`  main thread ms: ${Object.entries(by).map(([k, v]) => `${k} ${ms(v)}`).join('  ')}`)
  console.log(`  top events: ${[...names].sort((a, x) => x[1] - a[1]).slice(0, 10).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  // Other threads (raster workers, compositor, GPU): their busiest event kinds, as some stalls never touch the main thread
  const perThread = new Map()
  for (const e of ev) {
    if (e.ph !== 'X' || !e.dur) continue
    const tn = threads.get(`${e.pid}:${e.tid}`) ?? '?'
    if (tn === 'CrRendererMain' || /RunTask|ThreadController/.test(e.name)) continue
    const m = perThread.get(tn) ?? new Map(); m.set(e.name, (m.get(e.name) ?? 0) + e.dur); perThread.set(tn, m)
  }
  for (const [tn, m] of [...perThread].sort((a, x) => [...x[1].values()].reduce((s, v) => s + v, 0) - [...a[1].values()].reduce((s, v) => s + v, 0)).slice(0, 5)) {
    console.log(`  thread ${tn}: ${[...m].sort((a, x) => x[1] - a[1]).slice(0, 5).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  }
  // The longest frame: everything on every thread inside it (the trace clock is matched through a console.timeStamp)
  const sync = ev.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === 'ptp-sync')
  const [syncAt, longAt] = await p.evaluate(() => [window.__sync, window.__longAt ?? []])
  if (sync && longAt.length) {
    const [a, b2] = longAt.reduce((m, x) => (x[1] - x[0] > m[1] - m[0] ? x : m))
    const from = sync.ts + (a - syncAt) * 1000, to = sync.ts + (b2 - syncAt) * 1000
    const inFrame = new Map()
    for (const e of ev) {
      if (e.ph !== 'X' || !e.dur || e.ts + e.dur < from || e.ts > to || /RunTask|ThreadController|Graphics.Pipeline/.test(e.name)) continue
      const k = `${threads.get(`${e.pid}:${e.tid}`) ?? '?'}/${e.name}`
      inFrame.set(k, (inFrame.get(k) ?? 0) + Math.min(e.ts + e.dur, to) - Math.max(e.ts, from))
    }
    console.log(`  longest frame ${(b2 - a).toFixed(0)}ms: ${[...inFrame].sort((x, y) => y[1] - x[1]).slice(0, 14).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  }
  // The long tasks: what each one spent its time on (events nested inside it, by name)
  const long = main.filter((e) => /RunTask/.test(e.name) && e.dur > 45000).sort((a, x) => x.dur - a.dur).slice(0, 5)
  for (const t of long) {
    const inside = new Map()
    for (const e of main) if (e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && !/RunTask/.test(e.name)) inside.set(e.name, (inside.get(e.name) ?? 0) + e.dur)
    const nLayout = main.filter((e) => e.name === "Layout" && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur).length
    console.log(`  long task (${nLayout} layouts) ${ms(t.dur)}ms at +${((t.ts - main[0].ts) / 1e6).toFixed(1)}s: ${[...inside].sort((a, x) => x[1] - a[1]).slice(0, 6).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  }
  // The biggest layouts: how many objects they touched, and where they were forced from
  // forced layouts by where they came from (top frames), over the whole run
  const forced = new Map()
  for (const e of main.filter((x) => x.name === 'Layout' && x.args?.beginData?.stackTrace?.length)) {
    const k = e.args.beginData.stackTrace.slice(0, 3).map((f) => `${f.functionName || '(anon)'}@${(f.url || '').split('/').pop()?.split('?')[0]}:${f.lineNumber}`).join(' < ')
    const v = forced.get(k) ?? [0, 0]; forced.set(k, [v[0] + 1, v[1] + e.dur])
  }
  for (const [k, [n, d]] of [...forced].sort((a, x) => x[1][1] - a[1][1]).slice(0, 8)) console.log(`  forced layout x${n} ${ms(d)}ms: ${k}`)
  for (const e of main.filter((x) => x.name === 'Layout').sort((a, x) => x.dur - a.dur).slice(0, 3)) {
    const bd = e.args?.beginData ?? {}
    const top = (bd.stackTrace ?? []).slice(0, 4).map((f) => `${f.functionName || '(anon)'}@${(f.url || '').split('/').pop()?.split('?')[0]}:${f.lineNumber}`).join(' < ')
    console.log(`  layout ${ms(e.dur)}ms: ${bd.dirtyObjects}/${bd.totalObjects} objects, partial ${bd.partialLayout}${top ? `, forced by ${top}` : ''}`)
  }
  // Self time per function (file:function) from the CPU profile's samples, and per file (MapLibre, React, GSAP, ours)
  const dt = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]))
  profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)))
  const self = new Map(), perFile = new Map()
  for (const [id, d] of dt) {
    const cf = byId.get(id).callFrame
    if (['(idle)', '(program)', '(garbage collector)'].includes(cf.functionName)) continue
    const file = (cf.url.split('/').pop() || '(native)').split('?')[0]
    const k = `${file}:${cf.functionName || '(anon)'}`
    self.set(k, (self.get(k) ?? 0) + d)
    perFile.set(file, (perFile.get(file) ?? 0) + d)
  }
  console.log(`  script by file ms: ${[...perFile].sort((a, x) => x[1] - a[1]).slice(0, 8).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  console.log(`  top functions ms: ${[...self].sort((a, x) => x[1] - a[1]).slice(0, 12).map(([n, d]) => `${n} ${ms(d)}`).join(', ')}`)
  if (errors.length) console.log(errors.join('\n'))
} finally { await b.close() }
