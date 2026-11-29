// The Expedition look for opening packs (developer, 2026-11-29: the globe view "isn't that cool"; picked the
// Expedition direction). On the home Atlas globe, each card's place is reached like a stop on a journey:
//  - a dotted route is drawn from the last stop (a great circle, inked in the new card's colour) while the camera flies;
//  - the place lands as an ink passport stamp with its name around the rim and the mini card beside it;
//  - the map's mood follows the rarity: Common a plain stamp; Rare blue chart rings and rhumb lines; Epic night falls
//    with stars and a constellation drawn to the spot, a wax seal; Legendary golden hour, a gold compass rose unfurls
//    under the spot and the camera circles; Mythic an aurora and a rainbow beam standing on the spot.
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
export const INK: Record<Tier, string> = { Common: '#7a1f2e', Rare: '#2f5fb0', Epic: '#7b4fd0', Legendary: '#b07418', Mythic: '#d9478f' }

export interface Expedition {
  /** Draw the route, fly there, land the stamp and play the rarity's mood. */
  hop: (card: IndexCard, seconds?: number) => void
  /** Already shown elsewhere (the walkout): put the route and stamp down straight away, camera there. */
  jump: (card: IndexCard) => void
  /** Pull back to show the whole route and every stamp, clear of the cards (the "See the route" view). */
  overview: () => void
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
let uid = 0

/** The passport stamp: two inked rings, the place's name round the top, the region round the bottom, a compass star. */
function stampSvg(card: IndexCard, region: string, tier: Tier) {
  const id = `xp${++uid}`
  const name = card.label.length > 26 ? card.label.slice(0, 25) + '…' : card.label
  const reg = region.length > 24 ? region.slice(0, 23) + '…' : region
  return `<svg viewBox="0 0 120 120" class="xp-stamp-svg" aria-hidden="true">
    <defs><path id="${id}t" d="M18 60a42 42 0 0 1 84 0"/><path id="${id}b" d="M14 60a46 46 0 0 0 92 0"/></defs>
    <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="49" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2.4"/>
    <circle cx="60" cy="60" r="30" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <text font-size="${name.length > 18 ? 8.2 : 10}" font-weight="700" letter-spacing="1" fill="currentColor"><textPath href="#${id}t" startOffset="50%" text-anchor="middle">${esc(name.toUpperCase())}</textPath></text>
    <text font-size="7.4" letter-spacing="1.4" fill="currentColor"><textPath href="#${id}b" startOffset="50%" text-anchor="middle" dominant-baseline="hanging">${esc(reg.toUpperCase())}</textPath></text>
    <path d="M60 36l5 19 19 5-19 5-5 19-5-19-19-5 19-5z" fill="currentColor"/>
    <circle cx="60" cy="60" r="3.2" fill="#fff8ea"/>
    ${tier === 'Common' ? '' : `<text x="60" y="${tier === 'Mythic' ? 100 : 99}" font-size="6.5" font-weight="700" letter-spacing="2" text-anchor="middle" fill="currentColor">${tier.toUpperCase()}</text>`}
  </svg>`
}

/** Effects that stand on the spot, by rarity (also used by the walkout's landing, Reveal.tsx). */
export function spotFx(tier: Tier): string {
  if (tier === 'Rare') {
    const lines = Array.from({ length: 16 }, (_, i) => `<line x1="0" y1="0" x2="${Math.cos((i / 16) * Math.PI * 2) * 300}" y2="${Math.sin((i / 16) * Math.PI * 2) * 300}"/>`).join('')
    return `<svg class="xp-rhumb" viewBox="-300 -300 600 600" aria-hidden="true">${lines}</svg><i class="xp-ring"></i><i class="xp-ring"></i><i class="xp-ring"></i>`
  }
  if (tier === 'Epic') {
    // A constellation from the spot to a few stars around it, drawn line by line
    let a = 3
    const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    const pts: [number, number][] = [[0, 0]]
    for (let i = 0; i < 5; i++) { const ang = -Math.PI / 2 + (r() - 0.5) * 2.6, d = 70 + r() * 90; const [px, py] = pts[Math.max(0, i - (i % 2))]; pts.push([px + Math.cos(ang) * d, py + Math.sin(ang) * d]) }
    const segs = pts.slice(1).map((p, i) => { const q = pts[i % 2 ? i - 1 : i]; return `<line x1="${q[0].toFixed(1)}" y1="${q[1].toFixed(1)}" x2="${p[0].toFixed(1)}" y2="${p[1].toFixed(1)}" style="--i:${i}"/>` }).join('')
    const stars = pts.slice(1).map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i % 2 ? 2.6 : 3.6}" style="--i:${i}"/>`).join('')
    return `<svg class="xp-const" viewBox="-260 -300 520 420" aria-hidden="true">${segs}${stars}</svg><i class="xp-ring xp-ring-epic"></i>`
  }
  if (tier === 'Legendary') {
    const pts = Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2, R = i % 4 === 0 ? 120 : i % 2 === 0 ? 74 : 46
      return `${(Math.cos(a) * R).toFixed(1)},${(Math.sin(a) * R).toFixed(1)}`
    })
    const star = pts.map((p, i) => (i % 2 === 0 ? p : `${(+p.split(',')[0] * 0.35).toFixed(1)},${(+p.split(',')[1] * 0.35).toFixed(1)}`)).join(' ')
    const ticks = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2, r1 = i % 6 ? 132 : 126; return `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * 138).toFixed(1)}" y2="${(Math.sin(a) * 138).toFixed(1)}"/>` }).join('')
    return `<i class="xp-glow"></i><svg class="xp-rose" viewBox="-150 -150 300 300" aria-hidden="true">
      <circle r="138" class="xp-rose-ring"/><circle r="126" class="xp-rose-ring"/>${ticks}
      <polygon points="${star}" class="xp-rose-star"/><circle r="10" class="xp-rose-hub"/></svg>`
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
    map.addLayer({ id: 'xp-route-halo', type: 'line', source: 'xp-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff6e0', 'line-width': 8, 'line-opacity': 0.7, 'line-blur': 1 } })
    map.addLayer({ id: 'xp-route', type: 'line', source: 'xp-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 3.6, 'line-dasharray': [0.1, 1.8] } })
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
    const tilt = ((card.lat * 7 + card.lon * 13) % 20) - 10
    const face = card.image && !card.image.includes('minimap') ? `<img src="${imageUrl(card.image)}" alt="">` : '<img class="mc-logo" src="/favicon.svg" alt="">'
    el.innerHTML = `<div class="xp-fx">${spotFx(tier)}</div>
      <div class="xp-stamp" style="color:${INK[tier]};--tilt:${tilt}deg">${stampSvg(card, o.region(card), tier)}${tier === 'Epic' || tier === 'Legendary' || tier === 'Mythic' ? '<i class="xp-seal"></i>' : ''}</div>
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

  return {
    hop, jump,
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
