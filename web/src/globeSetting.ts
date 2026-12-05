// The globe on or off (developer, 2026-12-05: "a button you can click to hide the globe, which essentially just
// de-renders it, so it's a bit easier to run for low-end PCs", and the first time after signing in, ask whether they
// want "the light load version or the full globe", switchable any time). Remembered in this browser, since it's about
// the computer, not the account:
//   full - the 3D globe on the map page, and the globe tour while a pack opens (whatever Effects says)
//   off  - no globe at all: it is unmounted (its WebGL context and tiles freed), the map page keeps its panels, and
//          pack openings switch Effects to Off (the tour and the dives each start a globe of their own)
// null until the player has chosen (the chooser shows then).
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { setEffects } from './effects'

export type Globe = 'full' | 'off'
const KEY = 'ptp-globe'

let current: Globe | null = (() => {
  try { const v = localStorage.getItem(KEY); return v === 'full' || v === 'off' ? v : null } catch { return null }
})()
const listeners = new Set<(g: Globe | null) => void>()

export function setGlobe(g: Globe) {
  current = g
  try { localStorage.setItem(KEY, g) } catch { /* this visit only */ }
  // The pack opening's globe follows: off with the globe; back to the full tour with it (the player can still pick
  // Light in Profile)
  setEffects(g === 'off' ? 'off' : 'full')
  listeners.forEach((f) => f(g))
}
export function useGlobe(): Globe | null {
  const [g, set] = useState(current)
  useEffect(() => { listeners.add(set); return () => { listeners.delete(set) } }, [])
  return g
}

/**
 * How this browser draws 3D: 'none' (no WebGL), 'software' (the processor draws it: hardware acceleration off or the
 * graphics card blocklisted; measured 2026-12-04 at ~13 fps against ~150 on the card), or 'gpu'.
 */
export function renderer(): 'none' | 'software' | 'gpu' {
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return 'none'
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) ? 'software' : 'gpu'
  } catch { return 'none' }
}

/**
 * The swap between the home page and the globe (developer, 2026-12-05: toggling "should seamlessly like swap
 * transition to the globe version", and back). Which layers are on the page, and where each is in its move:
 *   to the globe: the globe mounts ('wait', still invisible, the home page says it's loading); once it has drawn
 *                 (mapReady) the home page lifts away ('out') while the globe fades and turns in on its own, then the
 *                 home page is removed. If the globe takes over 5 s, the swap goes ahead anyway.
 *   to home:      the home page mounts below its place ('pre'), the globe fades and grows away ('out'), the home
 *                 page's entrance plays with its parts one after another, then the globe is removed (its WebGL freed).
 * With reduced motion the CSS makes each step instant.
 * Where the browser has View Transitions (most): two steps one after the other (developer, 2026-12-05: "the globe slides
 * off the screen and then the panels expand, and then in reverse"). Hiding: the globe slides off to the right ('out'),
 * then the panels grow into the home page. Showing: once the globe has drawn, the panels shrink back to their places
 * with the globe still off to the right ('pre'), then it slides in ('in').
 */
export type Phase = 'pre' | 'wait' | 'in' | 'out'
const OUT_MS = 560
/** The globe's slide off or on (hud.css .globe-layer); the panels' move is the View Transition's .55 s */
const SLIDE_MS = 520

/** One smooth step for the whole page (developer, 2026-12-05: the swap "isn't smooth enough"): the browser's View
 *  Transitions take a picture of the page, make the change, and animate between the two on the graphics card. The
 *  Shop glides between its big and small size, the quests slide, the finds and the globe cross-fade (names and timing
 *  in hud.css). Browsers without it, and reduced motion, use the older CSS phases. */
const smooth = () => typeof document.startViewTransition === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
function inOneStep(change: () => void): Promise<void> {
  const root = document.documentElement
  root.classList.add('is-swapping')
  return document.startViewTransition(() => flushSync(change)).finished.catch(() => {}).finally(() => root.classList.remove('is-swapping'))
}
export function useGlobeSwap(g: Globe | null): { map: Phase | null; home: Phase | null; mapReady: () => void } {
  const [map, setMap] = useState<Phase | null>(g === 'full' ? 'in' : null)
  const [home, setHome] = useState<Phase | null>(g === 'full' ? null : 'in')
  const first = useRef(true), timers = useRef<number[]>([]), waiting = useRef(false), turn = useRef(0)
  const later = (f: () => void, ms: number) => { timers.current.push(window.setTimeout(f, ms)) }
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; turn.current++ }
  const reveal = useCallback(() => {
    if (!waiting.current) return
    waiting.current = false
    clear()
    if (smooth()) {
      const t = turn.current
      // the slide starts once the panels have settled (and not if the player switched back meanwhile)
      void inOneStep(() => { setMap('pre'); setHome(null) }).then(() => requestAnimationFrame(() => { if (turn.current === t) setMap('in') }))
      return
    }
    setMap('in'); setHome((h) => (h ? 'out' : null))
    later(() => setHome(null), OUT_MS)
  }, [])
  useEffect(() => {
    if (first.current) { first.current = false; return }
    clear()
    if (g === 'full') {
      waiting.current = true
      setMap((m) => (m === 'in' ? m : 'wait'))
      later(reveal, 5000)
    } else {
      waiting.current = false
      if (smooth()) {
        setMap((m) => (m ? 'out' : null))
        later(() => inOneStep(() => { setHome('in'); setMap(null) }), SLIDE_MS)
        return clear
      }
      // 'pre' plays a CSS entrance as soon as the page is drawn (no waiting on extra frames, which take long on the
      // slow computers that hide the globe)
      setHome('pre'); setMap((m) => (m ? 'out' : null))
      later(() => setMap(null), OUT_MS)
    }
    return clear
  }, [g, reveal])
  return { map, home, mapReady: reveal }
}
