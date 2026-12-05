// Opening packs on the globe (Expedition direction, developer 2026-11-29; redrawn in the survey style of the full
// redesign 2026-12-03: "all the icons and effects should change during the opening too"). On the home Atlas globe,
// each card's place is reached like a stop on a survey:
//  - a fine dashed route is drawn from the last stop (a great circle, in the new card's rarity colour) while the camera flies;
//  - the place lands as a survey benchmark (the game's mark, ringed in the rarity colour) with a charcoal label plate
//    and the mini card beside it;
//  - the map's mood follows the rarity: Common just the mark; Rare blue survey rings and a grid; Epic dusk and purple
//    contour lines drawn round the spot; Legendary an amber reticle that turns under the spot while the camera circles;
//    Mythic an aurora and a rainbow beam standing on the spot.
// Routes are map layers; stamps and effects are DOM in an overlay above the map (so the dim and the night tint never
// cover them), placed with map.project on every frame. Motion: CSS keyframes and GSAP, transform and opacity only.
import * as maplibregl from 'maplibre-gl'
import gsap from 'gsap'
import { imageUrl, type IndexCard, type Tier } from './data'
import { closeZoom } from './Globe'
import { sfx } from './sfx'
import { mini } from './WorldMap'

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** How long the camera takes to reach a card's place, how low it comes and how far it tilts. */
export const HOP_SECONDS: Record<Tier, number> = { Common: 0.9, Rare: 1.2, Epic: 1.25, Legendary: 1.0, Mythic: 1.0 }
const HOP_ZOOM: Record<Tier, number> = { Common: 4.4, Rare: 5.8, Epic: 7.6, Legendary: 9.5, Mythic: 9.5 }
const HOP_PITCH: Record<Tier, number> = { Common: 0, Rare: 20, Epic: 42, Legendary: 50, Mythic: 50 }
export const INK: Record<Tier, string> = { Common: '#ececea', Rare: '#4f8ef7', Epic: '#a970f7', Legendary: '#f3b63f', Mythic: '#ff5f8f' }

export interface Expedition {
  /** Draw the route, fly there, land the stamp and play the rarity's mood. */
  hop: (card: IndexCard, seconds?: number) => void
  /** Already shown elsewhere (the walkout): put the route and stamp down straight away, camera there. */
  jump: (card: IndexCard) => void
  /** Pull back to show the whole route and every stamp, clear of the cards (the "See the route" view). */
  overview: () => void
  /** The route view: glide to a stamped place (a card hovered). A new call takes over mid-flight, so sweeping across
   *  the cards flies from place to place without stopping (developer, 2026-12-05). Draws nothing. */
  look: (card: IndexCard) => void
  /** Every place stamped so far. */
  places: () => IndexCard[]
  clear: () => void
}

type LngLat = [number, number]

/** Points along the great circle from a to b, longitudes kept continuous (no jump at the date line). */
function arc(a: LngLat, b: LngLat, n = 64): LngLat[] {
  const rad = Math.PI / 180
  const v = ([lo, la]: LngLat) => [Math.cos(la * rad) * Math.cos(lo * rad), Math.cos(la * rad) * Math.sin(lo * rad), Math.sin(la * rad)]
  const p = v(a), q = v(b)
  const d = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])))
  if (d < 1e-6) return [a, b]
  const out: LngLat[] = []
  let prev = a[0]
  for (let i = 0; i <= n; i++) {
    const t = i / n, s1 = Math.sin((1 - t) * d) / Math.sin(d), s2 = Math.sin(t * d) / Math.sin(d)
    const x = s1 * p[0] + s2 * q[0], y = s1 * p[1] + s2 * q[1], z = s1 * p[2] + s2 * q[2]
    let lo = Math.atan2(y, x) / rad
    while (lo - prev > 180) lo -= 360
    while (lo - prev < -180) lo += 360
    prev = lo
    out.push([lo, Math.atan2(z, Math.hypot(x, y)) / rad])
  }
  return out
}

/** Great-circle distance in degrees, to hide stamps on the far side of the globe. */
function degreesApart(a: LngLat, b: LngLat) {
  const rad = Math.PI / 180
  const c = Math.sin(a[1] * rad) * Math.sin(b[1] * rad) + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((a[0] - b[0]) * rad)
  return Math.acos(Math.min(1, Math.max(-1, c))) / rad
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The benchmark: red crosshair ticks, a paper disc ringed in the rarity colour, contour arcs and the summit (the logo). */
function markSvg(tier: Tier) {
  return `<svg viewBox="0 0 84 84" class="xp-mark-svg" aria-hidden="true">
    <path d="M42 0V13M42 71V84M0 42H13M71 42H84" stroke="#d0574e" stroke-width="3"/>
    <circle cx="42" cy="42" r="28" fill="#eef1ea" stroke="${INK[tier]}" stroke-width="${tier === 'Common' ? 2 : 4}"/>
    <path d="M18 50C25 38 33 31 42 30C51 31 59 38 66 50M24 55C29 46 35 41 42 40.5C49 41 55 46 60 55" fill="none" stroke="#c98a52" stroke-width="2.6"/>
    <path d="M36 27L42 17L48 27Z" fill="#1c1d20"/>
  </svg>`
}

/** The label plate beside the mark: name, region in italic, rarity. */
function plate(card: IndexCard, region: string, tier: Tier) {
  const name = card.label.length > 30 ? card.label.slice(0, 29) + '…' : card.label
  return `<div class="xp-plate" style="--c:${INK[tier]}"><b>${esc(name)}</b><i>${esc(region)}</i>${tier === 'Common' ? '' : `<em>${tier}</em>`}</div>`
}

/** Wobbly closed contour rings round 0,0, as SVG path data. */
function contours(n: number, step: number, seed: number) {
  return Array.from({ length: n }, (_, i) => {
    const r = step * (i + 1), pts: string[] = []
    for (let a = 0; a <= 360; a += 10) {
      const th = (a * Math.PI) / 180, rr = r * (1 + 0.16 * Math.sin(3 * th + i * 0.7 + seed) + 0.07 * Math.sin(5 * th + i + seed))
      pts.push(`${(rr * Math.cos(th)).toFixed(1)},${(rr * Math.sin(th) * 0.8).toFixed(1)}`)
    }
    return `M${pts.join('L')}Z`
  })
}

/** Effects that stand on the spot, by rarity (also used by the walkout's landing, Reveal.tsx). */
export function spotFx(tier: Tier): string {
  if (tier === 'Rare') {
    // Survey rings going out, and the crosshair drawn out across the map
    return `<svg class="xp-cross" viewBox="-300 -300 600 600" aria-hidden="true"><path d="M-300 0H-30M30 0H300M0 -300V-30M0 30V300"/></svg><i class="xp-ring"></i><i class="xp-ring"></i><i class="xp-ring"></i>`
  }
  if (tier === 'Epic') {
    // Contour lines drawn one after another round the spot, as if it were a summit
    const rings = contours(6, 30, 1.3).map((d, i) => `<path d="${d}" style="--i:${i}" pathLength="1"/>`).join('')
    return `<svg class="xp-topo" viewBox="-220 -180 440 360" aria-hidden="true">${rings}</svg><i class="xp-ring xp-ring-epic"></i>`
  }
  if (tier === 'Legendary') {
    // A theodolite reticle: tick ring, inner ring, crosshair; it unfolds then slowly turns
    const ticks = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2, r1 = i % 6 ? 130 : 120; return `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * 138).toFixed(1)}" y2="${(Math.sin(a) * 138).toFixed(1)}"/>` }).join('')
    return `<i class="xp-glow"></i><svg class="xp-reticle" viewBox="-150 -150 300 300" aria-hidden="true">
      <circle r="138" class="xp-ret-ring"/><circle r="84" class="xp-ret-ring xp-ret-dash"/>${ticks}
      <path d="M-150 0H-36M36 0H150M0 -150V-36M0 36V150" class="xp-ret-cross"/></svg>`
  }
  if (tier === 'Mythic') return '<i class="xp-beam"></i><i class="xp-beam xp-beam-core"></i><i class="xp-ring xp-ring-myth"></i><i class="xp-ring xp-ring-myth"></i>'
  return ''
}

export function expedition(map: maplibregl.Map, overlay: HTMLElement, o: {
  padding: () => maplibregl.PaddingOptions
  region: (card: IndexCard) => string
}): Expedition {
  const pins = overlay.querySelector<HTMLElement>('.xp-pins')!
  const stops: { card: IndexCard; el: HTMLElement }[] = []
  const visited: IndexCard[] = [] // every place set off for, landed or not (Done can come before the last stamp lands)
  const legs: { coords: LngLat[]; c: string }[] = []
  const timers: number[] = []
  let raf = 0, orbit: gsap.core.Tween | null = null
  let last: LngLat | null = null
  let inflight: { coords: LngLat[]; c: string } | null = null // the leg being inked; kept whole if the next hop cuts in (Reveal all)

  // ---- the route: finished legs and the one being drawn
  const data = (live: LngLat[] | null, c: string) => ({
    type: 'FeatureCollection' as const,
    features: [...legs.map((l) => ({ coords: l.coords, c: l.c, live: 0 })), ...(live && live.length > 1 ? [{ coords: live, c, live: 1 }] : [])]
      .map((l) => ({ type: 'Feature' as const, properties: { c: l.c, live: l.live }, geometry: { type: 'LineString' as const, coordinates: l.coords } })),
  })
  const addLayers = () => {
    if (map.getSource('xp-route')) return
    map.addSource('xp-route', { type: 'geojson', data: data(null, '') })
    map.addLayer({ id: 'xp-route-halo', type: 'line', source: 'xp-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1c1d20', 'line-width': 5, 'line-opacity': 0.55, 'line-blur': 1 } })
    map.addLayer({ id: 'xp-route', type: 'line', source: 'xp-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 2.2, 'line-dasharray': [3, 2] } })
  }
  // isStyleLoaded() is false while any tiles are loading (as they are during a camera move), so just try, and try again
  // whenever the style reports in, until the layers are there
  const ensure = () => { try { addLayers(); map.off('styledata', ensure) } catch { /* style not ready yet */ } }
  map.on('styledata', ensure)
  ensure()
  const setRoute = (live: LngLat[] | null, c: string) => (map.getSource('xp-route') as maplibregl.GeoJSONSource | undefined)?.setData(data(live, c))

  // ---- stamps follow the map
  const place = () => {
    const c = map.getCenter(), here: LngLat = [c.lng, c.lat]
    for (const s of stops) {
      const at: LngLat = [s.card.lon, s.card.lat]
      const p = map.project(at)
      const back = degreesApart(here, at) > 82
      s.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`
      s.el.style.visibility = back ? 'hidden' : ''
    }
  }
  map.on('render', place)

  const target = (card: IndexCard) => ({
    center: [card.lon, card.lat] as LngLat,
    zoom: Math.min(HOP_ZOOM[card.tier], closeZoom(card, map.getContainer().clientWidth)),
    pitch: HOP_PITCH[card.tier], bearing: 0, padding: o.padding(),
  })

  const setMood = (t: Tier | '') => { overlay.dataset.mood = t.toLowerCase() }

  const land = (card: IndexCard, quiet = false) => {
    const tier = card.tier, t = tier.toLowerCase()
    stops.forEach((s) => s.el.classList.add('xp-old'))
    const el = document.createElement('div')
    el.className = `xp xp-${t} ${quiet ? 'xp-quiet' : ''}`
    const face = card.image && !card.image.includes('minimap') ? `<img src="${imageUrl(card.image)}" alt="">` : '<img class="mc-logo" src="/favicon.svg" alt="">'
    el.innerHTML = `<div class="xp-fx">${spotFx(tier)}</div>
      <div class="xp-mark">${markSvg(tier)}</div>${plate(card, o.region(card), tier)}
      <div class="xp-card">${mini(tier, face)}</div>`
    pins.append(el)
    stops.push({ card, el })
    place()
    setMood(tier === 'Common' ? '' : tier)
    if (!quiet) {
      sfx.stamp(tier)
      if (tier === 'Epic') timers.push(window.setTimeout(() => sfx.twinkle(), 350))
    }
    // Golden hour and the Mythic: the camera slowly circles the spot while you look
    if ((tier === 'Legendary' || tier === 'Mythic') && !REDUCE) {
      const cam = { b: map.getBearing() }
      orbit = gsap.to(cam, { b: cam.b - 40, duration: 14, ease: 'sine.inOut', onUpdate: () => map.setBearing(cam.b) })
    }
  }

  const hop = (card: IndexCard, seconds = HOP_SECONDS[card.tier]) => {
    orbit?.kill(); orbit = null
    cancelAnimationFrame(raf)
    if (inflight) { legs.push(inflight); inflight = null; setRoute(null, '') }
    map.resize()
    const to: LngLat = [card.lon, card.lat]
    const again = stops.find((s) => s.card.id === card.id)
    if (again) { map.flyTo({ ...target(card), duration: seconds * 1000, essential: true }); return } // a revisit (phones): no new stamp
    const first = !visited.length
    if (!visited.some((c) => c.id === card.id)) visited.push(card)
    setMood('') // the last mood lifts while we travel
    const from = last ?? [map.getCenter().lng, map.getCenter().lat] as LngLat
    last = to
    const path = arc(from, to)
    const c = INK[card.tier]
    map.flyTo({ ...target(card), duration: REDUCE ? 0 : seconds * 1000, essential: true })
    // The route inks itself in step with the flight
    const t0 = performance.now(), dur = REDUCE ? 1 : seconds * 1000
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur)
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
      setRoute(path.slice(0, Math.max(2, Math.ceil(e * path.length))), c)
      if (k < 1) raf = requestAnimationFrame(step)
      else { legs.push({ coords: path, c }); inflight = null; setRoute(null, c) }
    }
    if (!first) { inflight = { coords: path, c }; raf = requestAnimationFrame(step) } // no route into the first stop: it is where the journey starts
    timers.push(window.setTimeout(() => land(card), Math.max(0, dur - 140)))
  }

  const jump = (card: IndexCard) => {
    orbit?.kill(); orbit = null
    if (stops.some((s) => s.card.id === card.id)) { map.jumpTo(target(card)); return }
    if (!visited.some((c) => c.id === card.id)) visited.push(card)
    const to: LngLat = [card.lon, card.lat]
    if (last) legs.push({ coords: arc(last, to), c: INK[card.tier] })
    last = to
    setRoute(null, '')
    map.jumpTo(target(card))
    land(card, true)
  }

  const look = (card: IndexCard) => {
    orbit?.kill(); orbit = null
    const t = target(card)
    setMood('')
    // Not as low or tilted as the reveal's hop: a quick look, the whole region in view
    map.flyTo({ ...t, zoom: Math.min(t.zoom, 7), pitch: Math.min(t.pitch, 30), duration: REDUCE ? 0 : 1000, curve: 1.3, essential: true })
  }

  return {
    hop, jump, look,
    overview: () => {
      orbit?.kill(); orbit = null
      if (!visited.length) return
      setMood('')
      const pts = visited.map((c) => [c.lon, c.lat] as LngLat)
      const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs)
      const lons = pts.map((p) => p[0]), wrapped = lons.map((x) => (x < 0 ? x + 360 : x)), use = span(wrapped) < span(lons) ? wrapped : lons
      const b = new maplibregl.LngLatBounds([use[0], pts[0][1]], [use[0], pts[0][1]])
      pts.forEach((p, i) => b.extend([use[i], p[1]]))
      const pad = o.padding()
      // the padding that keeps places above the small card row, plus room for the stamps and cards around each spot
      // room for the stamps and mini cards round each spot; pad.bottom is the card row's height from the bottom (TourMap)
      // (developer, 2026-11-29: the first version zoomed out too far on a smaller screen; never below zoom 2.4, where the
      // globe starts to shrink away from the edges)
      const padding = { top: 70, left: 110, right: 110, bottom: Math.max(110, (pad.bottom ?? 0) + 40) }
      // the map keeps the tour's own padding and cameraForBounds adds it to ours (which then left no room at all): clear it first
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
      const cam = map.cameraForBounds(b, { padding, maxZoom: 6.5 })
      if (!cam?.center) return
      // Only the zoom comes from cameraForBounds; the middle of the places goes in the middle of the same padded space
      const mid = b.getCenter()
      // On the globe, camera padding doesn't move the picture the way it does on a flat map (the first try sat 100 px too
      // high), so offset the centre by hand: the places' middle goes halfway down the free space above the cards
      const zoom = Math.max(2.4, cam.zoom ?? 3)
      const H = map.getContainer().clientHeight
      const dy = H / 2 - (padding.top + (H - padding.bottom)) / 2 // px the places' middle sits above the screen's middle
      const lat = Math.max(-80, Math.min(80, mid.lat - (dy * 360) / (512 * 2 ** zoom)))
      map.flyTo({ center: [mid.lng, lat], zoom, pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: REDUCE ? 0 : 1600, essential: true })
    },
    places: () => visited,
    clear: () => {
      orbit?.kill(); cancelAnimationFrame(raf); timers.forEach(clearTimeout)
      map.off('render', place); map.off('styledata', ensure)
      pins.replaceChildren()
      setMood('')
      if (map.getLayer('xp-route')) map.removeLayer('xp-route')
      if (map.getLayer('xp-route-halo')) map.removeLayer('xp-route-halo')
      if (map.getSource('xp-route')) map.removeSource('xp-route')
    },
  }
}
