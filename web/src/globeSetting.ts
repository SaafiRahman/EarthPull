// The globe on or off (developer, 2026-12-05: "a button you can click to hide the globe, which essentially just
// de-renders it, so it's a bit easier to run for low-end PCs", and the first time after signing in, ask whether they
// want "the light load version or the full globe", switchable any time). Remembered in this browser, since it's about
// the computer, not the account:
//   full - the 3D globe on the map page, and the globe tour while a pack opens (whatever Effects says)
//   off  - no globe at all: it is unmounted (its WebGL context and tiles freed), the map page keeps its panels, and
//          pack openings switch Effects to Off (the tour and the dives each start a globe of their own)
// null until the player has chosen (the chooser shows then).
import { useEffect, useState } from 'react'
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
