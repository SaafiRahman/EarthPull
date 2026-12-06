// The globe tour while a pack opens (effects "full"), in the Expedition style (Expedition.ts, developer 2026-11-29; survey style since 2026-12-03).
// It plays on the home Atlas globe itself (WorldMap's map, `WORLD`), not a second map: the pack opens over your atlas,
// the camera travels from stop to stop and the stamps stay until the pack is done; then the camera pulls back out to
// frame the pack's places and your card stacks come back with the new ones among them. The player's stacks and the
// zoom buttons are hidden meanwhile (a stack for a new place would give a face-down card away), and dragging is off.
// Without the home globe (no WebGL) this makes its own map, as before.
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { IndexCard } from './data'
import { createGlobe, wholeGlobeZoom, type Globe } from './Globe'
import { expedition, HOP_SECONDS, type Expedition } from './Expedition'
import { fitTo, homeGlobe } from './WorldMap'

export { HOP_SECONDS }
export type Tour = Pick<Expedition, 'hop' | 'jump' | 'overview' | 'look'> & {
  /** Let the player drag and zoom the globe (the route view), or take it back for the tour. */
  explore: (on: boolean) => void
}

export function TourMap({ first, tour, focusY, region, bright, settled }: {
  first: IndexCard // the globe turns toward this place first
  tour: RefObject<Tour | null>
  focusY: () => number // where on the screen (px from the top) the place should end up: the free space by the cards
  region: (card: IndexCard) => string // "British Columbia", for the stamp's lower rim
  bright: boolean // while cards are revealing the map is the show: less shade (developer, 2026-11-28)
  settled: boolean // every card turned and the big row back: the spot effects fade so they don't run over the cards
}) {
  const own = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const focus = useRef(focusY)
  focus.current = focusY
  const regionOf = useRef(region)
  regionOf.current = region

  useLayoutEffect(() => {
    if (!overlay.current) return
    let g: Globe | null = null
    const home0 = homeGlobe()
    const map = home0 ?? (own.current ? (g = createGlobe(own.current, { lng: first.lon, lat: first.lat * 0.6, zoom: 2, pitch: 0, bearing: 0 }))?.map : null)
    if (!map) { tour.current = null; return }
    const home = map.getContainer().closest('.world-map')
    home?.classList.add('is-touring')
    const handlers = [map.dragPan, map.scrollZoom, map.dragRotate, map.touchZoomRotate, map.doubleClickZoom, map.keyboard]
    if (!g) handlers.forEach((h) => h.disable())
    // MapLibre padding moves the camera's centre: put the place at focusY rather than the middle (under the cards)
    const padding = () => {
      const H = map.getContainer().clientHeight
      const y = Math.min(H - 40, Math.max(40, focus.current()))
      return y > H / 2 ? { top: 2 * y - H, bottom: 0, left: 0, right: 0 } : { top: 0, bottom: H - 2 * y, left: 0, right: 0 }
    }
    // Turn the globe toward the first place while the pack is being opened
    const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight
    map.easeTo({ center: [first.lon, first.lat * 0.6], zoom: wholeGlobeZoom(w, h, 0.95), pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 1400 })
    const xp = expedition(map, overlay.current, { padding, region: (c) => regionOf.current(c) })
    tour.current = {
      hop: xp.hop, jump: xp.jump, overview: xp.overview, look: xp.look,
      explore: (on) => { if (g) return; handlers.forEach((hd) => (on ? hd.enable() : hd.disable())); home?.classList.toggle('is-exploring', on) },
    }
    return () => {
      const seen = xp.places()
      xp.clear()
      tour.current = null
      if (g) { g.map.remove(); return }
      home?.classList.remove('is-touring', 'is-exploring')
      handlers.forEach((hd) => hd.enable())
      // Back out to the atlas, framing where this pack went (the stacks redraw there, new places included)
      map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, pitch: 0, bearing: 0, duration: 0 })
      if (seen.length) fitTo(seen.map((c) => [c.lon, c.lat] as [number, number]), 5)
    }
    // made once per pack (PackScreen keys this by the pack)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={overlay} className={`tour-map xp-root pointer-events-none absolute inset-0 overflow-hidden ${bright ? 'tour-bright' : ''} ${settled ? 'xp-settled' : ''}`} aria-hidden>
      {/* only used when there is no home globe; MapLibre's CSS makes its container position: relative */}
      {homeGlobe() ? null : <div className="absolute inset-0"><div ref={own} className="h-full w-full" /></div>}
      <div className="tour-shade absolute inset-0" />
      <div className="xp-mood xp-night absolute inset-0" />
      <div className="xp-mood xp-gold absolute inset-0"><i className="xp-sun" /></div>
      <div className="xp-mood xp-aurora absolute inset-0"><i /><i /></div>
      <div className="xp-mood xp-chart absolute inset-0" />
      <div className="xp-pins absolute inset-0" />
    </div>
  )
}
