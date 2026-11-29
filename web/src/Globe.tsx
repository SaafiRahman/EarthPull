// The globe behind a Mythic reveal (pack opening step d, 2026-11-28): Earth turning in space, then a dive down to the
// exact spot. The camera is not flown by MapLibre: Reveal.tsx tweens a plain camera object with GSAP and calls `aim`, so
// the dive keeps time with the rest of the walkout and a tap can jump straight to the end.
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { IndexCard } from './data'
import { savedStyle, styleUrl } from './MapView'

export interface Cam { lng: number; lat: number; zoom: number; pitch: number; bearing: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const M_PER_PX_Z0 = 40075016.7 / 512 // MapLibre's tiles are 512 px

/** Zoom at which the whole globe is about this share of the screen's short side across. */
export function wholeGlobeZoom(w: number, h: number, share = 0.78): number {
  // At zoom z the globe's circumference is 512 * 2^z px, so its diameter is 512 * 2^z / pi
  return Math.log2((share * Math.min(w, h) * Math.PI) / 512)
}

/** Zoom that frames the place: from its area or length when the card has one, else a guess by type. */
export function closeZoom(card: IndexCard, width: number): number {
  const fact = (k: string) => card.facts.find((f) => f.key === k)?.value
  const area = fact('area_km2')
  const length = fact('length_km')
  const km = clamp(area ? Math.sqrt(area) * 1.6 : length ? length * 0.7 : card.type === 'built' ? 0.9 : card.type === 'town' ? 12 : 9, 0.6, 600)
  const mPerPx = (km * 1000) / (width * 0.9)
  return clamp(Math.log2((M_PER_PX_Z0 * Math.cos((card.lat * Math.PI) / 180)) / mPerPx), 3.5, 16.5)
}

export interface Globe { map: maplibregl.Map; aim: (c: Cam) => void; ready: Promise<void> }

/**
 * Below this zoom the globe draws our own small world file (web/public/world/world.json, built by
 * scripts/build-world.py) instead of OpenFreeMap. Their zoomed-out tiles cost about 125 KB each and a pack's tour
 * downloaded 21 MB of them (2026-11-28); the world file is about 0.5 MB once, then cached. Closer in, the tiles are
 * small and only a few are needed.
 */
export const NEAR_ZOOM = 7
const WORLD_URL = '/world/world.json'
// Natural Earth II shaded relief (scripts/build-relief.py, 4.5 MB for the whole world, zoom 0-4): colour and texture
// for the zoomed-out globe (developer, 2026-11-28: "very plain")
const RELIEF_URL = '/relief/{z}/{x}/{y}.webp'

/** Names on the zoomed-out globe: countries, US/Canada/Mexico states and provinces, cities. Each name point carries
 *  the zoom it appears from ("z", from Natural Earth's own label zooms); one layer per whole zoom step, since a layer
 *  filter can't compare a feature's value with the current zoom. Countries come last so they win when names collide. */
function nameLayers(font: string[]): maplibregl.LayerSpecification[] {
  const kinds = [
    { k: 'city', size: [2, 11, 6, 13], color: '#2b2024', transform: 'none', spacing: 0 },
    { k: 'state-name', size: [2, 9, 6, 12], color: '#5a4652', transform: 'uppercase', spacing: 0.12 },
    { k: 'country-name', size: [1, 10, 5, 15], color: '#2a1d22', transform: 'uppercase', spacing: 0.18 },
  ] as const
  const out: maplibregl.LayerSpecification[] = []
  for (const kind of kinds) {
    for (let b = 0; b < NEAR_ZOOM; b++) {
      out.push({
        id: `world-${kind.k}-${b}`, type: 'symbol', source: 'world', minzoom: b, maxzoom: NEAR_ZOOM,
        filter: ['all', ['==', ['get', 'k'], kind.k], ['>=', ['get', 'z'], b], ['<', ['get', 'z'], b + 1]],
        layout: {
          'text-field': ['get', 'n'], 'text-font': font, 'text-transform': kind.transform, 'text-letter-spacing': kind.spacing,
          'text-size': ['interpolate', ['linear'], ['zoom'], kind.size[0], kind.size[1], kind.size[2], kind.size[3]],
          'text-max-width': 8, 'text-padding': 4,
        },
        paint: { 'text-color': kind.color, 'text-halo-color': 'rgba(255,250,240,0.85)', 'text-halo-width': 1.4, 'text-halo-blur': 0.4 },
      })
    }
  }
  return out
}

/** Close-up layers left out (Expedition redesign, developer 2026-11-29: the close map was "not that cool"): shops and
 *  other points of interest, buildings (flat and 3D), road names and shields, one-way arrows, paths, service roads,
 *  tunnels, rail hatching and small land uses. What is left reads like a printed atlas: land, water, parks, main roads,
 *  borders and place names. */
const CLUTTER = /^(poi_|building|highway-name|highway-shield|road_shield|road_one_way|road_path|road_service|road_area|bridge_path|bridge_service|tunnel_|aeroway_taxiway|landuse_(pitch|track|hospital|school)|.*_hatching$)/

type Paint = Record<string, unknown>
function paintColor(style: maplibregl.StyleSpecification, id: string, prop: string, fallback: string): string {
  const v = (style.layers.find((l) => l.id === id) as { paint?: Paint } | undefined)?.paint?.[prop]
  return typeof v === 'string' ? v : fallback
}

/** The chosen OpenFreeMap style, with its tiles kept for close up and our world file drawn below NEAR_ZOOM. */
function hybrid(style: maplibregl.StyleSpecification): maplibregl.StyleSpecification {
  const land = paintColor(style, 'background', 'background-color', '#f8f4f0')
  const water = paintColor(style, 'water', 'fill-color', '#a0c8f0')
  const border = paintColor(style, 'boundary_2', 'line-color', '#9e9cab')
  const sources: maplibregl.StyleSpecification['sources'] = {}
  const raster = new Set<string>()
  for (const [id, src] of Object.entries(style.sources)) {
    if (src.type === 'raster') { raster.add(id); continue } // the shaded relief only exists below zoom 7
    sources[id] = src.type === 'vector' ? { ...src, minzoom: NEAR_ZOOM } : src
  }
  sources.world = { type: 'geojson', data: WORLD_URL, maxzoom: NEAR_ZOOM + 1, tolerance: 0.6 }
  sources.relief = { type: 'raster', tiles: [RELIEF_URL], tileSize: 512, maxzoom: 4, attribution: 'Natural Earth' }
  // The style's own label font (OpenFreeMap serves the glyphs), for our names
  const font = (style.layers.find((l) => l.type === 'symbol' && (l.layout as Paint | undefined)?.['text-font']) as { layout?: { 'text-font'?: string[] } } | undefined)
    ?.layout?.['text-font'] ?? ['Noto Sans Regular']
  const layers: maplibregl.LayerSpecification[] = []
  for (const l of style.layers) {
    if ('source' in l && raster.has(l.source as string)) continue
    if (CLUTTER.test(l.id)) continue
    if (l.type === 'background') {
      // Sea below NEAR_ZOOM (our land is drawn on it); the style's own land colour above, where its tiles draw water
      layers.push({ ...l, paint: { ...l.paint, 'background-color': ['step', ['zoom'], water, NEAR_ZOOM, land] } })
      const far = { source: 'world', maxzoom: NEAR_ZOOM } as const
      layers.push(
        { id: 'world-land', type: 'fill', ...far, filter: ['==', ['get', 'k'], 'land'], paint: { 'fill-color': land } },
        { id: 'world-lake', type: 'fill', ...far, filter: ['==', ['get', 'k'], 'lake'], paint: { 'fill-color': water } },
        // The shaded relief covers the plain land and lakes (which stay underneath in case its tiles fail to load)
        // Past NEAR_ZOOM the relief fades out over two zoom steps instead of stopping, so a dive never shows a blank
        // page while the close tiles load (Expedition, 2026-11-29)
        { id: 'world-relief', type: 'raster', source: 'relief', maxzoom: NEAR_ZOOM + 2, paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], NEAR_ZOOM - 0.5, 1, NEAR_ZOOM + 2, 0] } },
        { id: 'world-state', type: 'line', ...far, filter: ['==', ['get', 'k'], 'state'], paint: { 'line-color': border, 'line-width': 0.7, 'line-opacity': 0.7 } },
        { id: 'world-country', type: 'line', ...far, filter: ['==', ['get', 'k'], 'country'], paint: { 'line-color': border, 'line-width': 1.2 } },
      )
      continue
    }
    layers.push('source' in l ? { ...l, minzoom: Math.max(l.minzoom ?? 0, NEAR_ZOOM) } as maplibregl.LayerSpecification : l)
  }
  return { ...style, sources, layers: [...layers, ...nameLayers(font)] }
}

/** Builds the globe in `el` looking at `start`. Null when the browser has no WebGL: the walkout then plays without it. */
/** `interactive`: the player can drag, zoom and rotate (the home globe); the pack-opening globes are camera-driven. */
export function createGlobe(el: HTMLElement, start: Cam, interactive = false): Globe | null {
  let map: maplibregl.Map
  try {
    map = new maplibregl.Map({
      container: el, style: { version: 8, sources: {}, layers: [] }, center: [start.lng, start.lat], zoom: start.zoom,
      pitch: start.pitch, bearing: start.bearing, maxPitch: 70, minZoom: -2,
      interactive, attributionControl: { compact: true, customAttribution: 'Natural Earth' }, fadeDuration: 0,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2), // a phone at 3x pays for 2.25x the pixels for little gain
    })
  } catch { return null }
  // The real style goes in through setStyle, the only way to rewrite it on the way in
  map.setStyle(styleUrl(savedStyle()), { diff: false, transformStyle: (_prev, next) => hybrid(next) })
  requestAnimationFrame(() => map.resize()) // the container may not have had its size yet
  map.on('style.load', () => {
    map.setProjection({ type: 'globe' })
    // A thin blue rim of air around the planet that fades as the camera comes down
    map.setSky({ 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 8, 0] })
  })
  // Ready once the world file is drawn (an empty blue ball first would look broken), or on any error
  const ready = new Promise<void>((res) => {
    const check = () => { if (map.getSource('world') && map.isSourceLoaded('world')) { map.off('sourcedata', check); res() } }
    map.on('sourcedata', check)
    map.once('error', () => res())
  })
  return { map, ready, aim: (c) => map.jumpTo({ center: [c.lng, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing }) }
}

/** A field of stars for behind the globe: drawn once as box-shadows on one tiny element. */
export function starShadows(n: number, seed = 7): string {
  let a = seed
  const rand = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
  return Array.from({ length: n }, () => {
    const o = (0.25 + rand() * 0.75).toFixed(2)
    return `${(rand() * 100).toFixed(2)}vw ${(rand() * 100).toFixed(2)}vh 0 ${rand() < 0.12 ? 1 : 0}px rgba(255,255,255,${o})`
  }).join(',')
}
