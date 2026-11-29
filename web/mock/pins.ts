// Ways to show a player's cards on the map (developer, 2026-11-28: the dots "don't look that satisfying"). Mock-ups,
// chosen with ?pins=stacks|photos|territory|glow (default: the old dots). All are map layers drawn by MapLibre
// (one GeoJSON source, clustered), not one DOM element per card, except the photo pins, which keep DOM markers for
// only the clusters and places on screen.
import * as maplibregl from 'maplibre-gl'
import { imageUrl, type Pool, type Tier } from '../src/data'
import type { OwnedCard } from '../src/Collection'

export type PinMode = 'dots' | 'stacks' | 'cards' | 'photos' | 'territory' | 'glow'
const TIERS: Tier[] = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic']
const RANK: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }
// Canvas and map paint need real colours (TIER_COLOR is CSS variables); these match index.css
const HEX: Record<Tier, string> = { Common: '#a3adbd', Rare: '#4f8ef7', Epic: '#a970f7', Legendary: '#f3b63f', Mythic: '#ff5f8f' }
const GOLD = '#e2b85a', GOLD_L = '#f6dc95', WINE = '#4a0f1d'

/** One feature per place (a card owned twice is one pin). `best` sorts a cluster's best card: rank, then order. */
function features(owned: OwnedCard[]) {
  const seen = new Set<string>()
  const list = owned.filter((o) => (seen.has(o.card.id) ? false : (seen.add(o.card.id), true)))
  return {
    list,
    geojson: {
      type: 'FeatureCollection' as const,
      features: list.map((o, ix) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [o.card.lon, o.card.lat] },
        properties: { ix, rank: RANK[o.card.tier], best: RANK[o.card.tier] * 100000 + (99999 - ix), tier: o.card.tier,
          // the best card that has a real photo, for the face of a stack (-1: none)
          pbest: o.card.image && !o.card.image.includes('minimap') ? RANK[o.card.tier] * 100000 + (99999 - ix) : -1 },
      })),
    },
  }
}

const bestTier: maplibregl.ExpressionSpecification = ['floor', ['/', ['get', 'best'], 100000]]

function fontOf(map: maplibregl.Map): string[] {
  for (const l of map.getStyle().layers) {
    const f = (l.layout as Record<string, unknown> | undefined)?.['text-font'] as string[] | undefined
    if (f?.some((x) => /bold/i.test(x))) return f
  }
  return ['Noto Sans Bold']
}

/** Draws an icon on a canvas and adds it to the map at 2x. */
function icon(map: maplibregl.Map, name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h * 2
  const c = cv.getContext('2d')!; c.scale(2, 2); draw(c)
  map.addImage(name, c.getImageData(0, 0, w * 2, h * 2), { pixelRatio: 2 })
}
function cardShape(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tier: Tier, rot = 0) {
  c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(rot)
  c.shadowColor = 'rgba(20,4,8,.45)'; c.shadowBlur = 4; c.shadowOffsetY = 1.5
  c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 2.5)
  const g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, '#6b1a2b'); g.addColorStop(1, WINE)
  c.fillStyle = g; c.fill(); c.shadowColor = 'transparent'
  c.lineWidth = 1.6; c.strokeStyle = tier === 'Mythic' ? '#ff8fb1' : HEX[tier]; c.stroke()
  // the compass pin in the middle, as on the card back
  c.beginPath(); c.arc(0, -h * 0.06, w * 0.2, 0, Math.PI * 2); c.fillStyle = GOLD; c.fill()
  c.beginPath(); c.moveTo(-w * 0.17, 0); c.lineTo(0, h * 0.26); c.lineTo(w * 0.17, 0); c.fill()
  c.beginPath(); c.arc(0, -h * 0.06, w * 0.08, 0, Math.PI * 2); c.fillStyle = WINE; c.fill()
  c.restore()
}
function star(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, points: number, inner: number) {
  c.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2, rr = i % 2 ? r * inner : r
    c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
  }
  c.closePath()
}
/** The rarity marks used on top of the glow and territory maps: Epic a 4-point star, Legendary and Mythic 5-point. */
function rarityIcons(map: maplibregl.Map) {
  for (const t of ['Epic', 'Legendary', 'Mythic'] as Tier[]) {
    const s = t === 'Epic' ? 18 : 24
    icon(map, `mark-${t}`, s, s, (c) => {
      star(c, s / 2, s / 2, s / 2 - 1.5, t === 'Epic' ? 4 : 5, t === 'Epic' ? 0.42 : 0.48)
      c.fillStyle = t === 'Mythic' ? '#ff7aa8' : HEX[t]; c.fill()
      c.lineWidth = 1.5; c.strokeStyle = '#fff6e0'; c.stroke()
    })
  }
}

export function addPins(map: maplibregl.Map, pool: Pool, owned: OwnedCard[], modeList: string) {
  // modes can be combined: ?pins=territory,photos
  const modes = new Set(modeList.split(','))
  const has = (m: PinMode) => modes.has(m)
  const mode: PinMode = has('cards') ? 'cards' : has('photos') ? 'photos' : (modeList as PinMode)
  const { list, geojson } = features(owned)
  const font = fontOf(map)
  map.addSource('owned', {
    type: 'geojson', data: geojson, cluster: has('stacks') || has('photos') || has('cards'), clusterRadius: mode === 'photos' ? 56 : mode === 'cards' ? 60 : 46, clusterMaxZoom: 9,
    clusterProperties: { best: ['max', ['get', 'best']], pbest: ['max', ['get', 'pbest']] },
  })

  if (mode === 'stacks') {
    // A cluster is a little stack of cards, the top card edged in its best rarity, with the count on a gold tag;
    // a single place is one card. Bigger clusters show a taller stack.
    for (const t of TIERS) {
      icon(map, `card-${t}`, 24, 30, (c) => cardShape(c, 3, 2, 18, 25, t))
      icon(map, `stack-${t}`, 40, 42, (c) => {
        cardShape(c, 9, 9, 21, 29, 'Common', -0.28)
        cardShape(c, 10, 7, 21, 29, 'Common', 0.22)
        cardShape(c, 9, 6, 21, 29, t, -0.02)
      })
    }
    const name = (prefix: string, e: maplibregl.ExpressionSpecification): maplibregl.ExpressionSpecification =>
      ['match', e, 0, `${prefix}-Common`, 1, `${prefix}-Rare`, 2, `${prefix}-Epic`, 3, `${prefix}-Legendary`, `${prefix}-Mythic`]
    map.addLayer({
      id: 'owned-stacks', type: 'symbol', source: 'owned', filter: ['has', 'point_count'],
      layout: {
        'icon-image': name('stack', bestTier), 'icon-allow-overlap': true,
        'icon-size': ['interpolate', ['linear'], ['get', 'point_count'], 2, 1.15, 20, 1.45, 150, 1.8],
        'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': 12.5, 'text-allow-overlap': true,
        'text-offset': ['interpolate', ['linear'], ['get', 'point_count'], 2, ['literal', [1.1, -1.15]], 150, ['literal', [1.6, -1.6]]],
      },
      paint: { 'text-color': '#3a0b17', 'text-halo-color': GOLD, 'text-halo-width': 3.5 },
    })
    map.addLayer({
      id: 'owned-cards', type: 'symbol', source: 'owned', filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': name('card', ['get', 'rank']), 'icon-allow-overlap': true, 'icon-size': ['match', ['get', 'rank'], 4, 1.6, 3, 1.4, 1.15] },
    })
  }

  if (has('territory')) {
    // The map fills in: every region you've found something in is tinted gold, stronger the more of it you have;
    // regions with nothing yet sit under a light veil. Stars mark Epic, Legendary and Mythic finds.
    const found = new Map<string, number>(), totals = new Map<string, number>()
    for (const c of pool.cards) totals.set(c.region, (totals.get(c.region) ?? 0) + 1)
    for (const o of list) found.set(o.card.region, (found.get(o.card.region) ?? 0) + 1)
    fetch('/data/region-shapes.json').then((r) => r.json()).then((fc) => {
      for (const f of fc.features) {
        const n = found.get(f.properties.code) ?? 0, t = totals.get(f.properties.code) ?? 1
        // share of the region found; a log curve so the first few finds already show
        f.properties.found = n
        f.properties.fill = n ? Math.min(1, 0.25 + Math.log10(1 + (n / t) * 1000) / 3) : 0
      }
      const below = map.getStyle().layers.find((l) => l.id.startsWith('world-state'))?.id
      map.addSource('regions', { type: 'geojson', data: fc })
      map.addLayer({ id: 'regions-veil', type: 'fill', source: 'regions', filter: ['==', ['get', 'found'], 0], paint: { 'fill-color': '#3a0b17', 'fill-opacity': 0.22 } }, below)
      map.addLayer({
        id: 'regions-fill', type: 'fill', source: 'regions', filter: ['>', ['get', 'found'], 0],
        paint: { 'fill-color': ['interpolate', ['linear'], ['get', 'fill'], 0.25, '#f3d58a', 1, '#c8891f'], 'fill-opacity': ['interpolate', ['linear'], ['get', 'fill'], 0.25, 0.35, 1, 0.72] },
      }, below)
      map.addLayer({ id: 'regions-edge', type: 'line', source: 'regions', filter: ['>', ['get', 'found'], 0], paint: { 'line-color': '#8a5a12', 'line-width': 1.2, 'line-opacity': 0.8 } }, below)
    })
    if (!has('photos') && !has('cards')) {
    rarityIcons(map)
    map.addLayer({ id: 'owned-points', type: 'circle', source: 'owned', minzoom: 4.5, filter: ['<', ['get', 'rank'], 2],
      paint: { 'circle-radius': 3, 'circle-color': WINE, 'circle-stroke-color': '#fff6e0', 'circle-stroke-width': 1 } })
    map.addLayer({ id: 'owned-marks', type: 'symbol', source: 'owned', filter: ['>=', ['get', 'rank'], 2],
      layout: { 'icon-image': ['concat', 'mark-', ['get', 'tier']], 'icon-allow-overlap': true, 'symbol-sort-key': ['-', 0, ['get', 'rank']] } })
    }
  }

  if (mode === 'glow') {
    document.body.classList.add('pins-night')
    // Your finds glow like lights seen from orbit: a gold heat glow (rarer cards weigh more) that gives way to
    // single lights up close, with stars for Epic and up.
    map.addLayer({
      id: 'owned-heat', type: 'heatmap', source: 'owned', maxzoom: 8,
      paint: {
        'heatmap-weight': ['match', ['get', 'rank'], 0, 0.35, 1, 0.6, 2, 1, 3, 1.6, 2.2],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 7, 1.6],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 2, 14, 5, 26, 8, 40],
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.15, 'rgba(107,26,43,.35)', 0.4, 'rgba(200,120,40,.6)', 0.7, 'rgba(242,198,98,.85)', 1, 'rgba(255,245,210,.95)'],
        'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 6, 1, 8, 0.35],
      },
    })
    map.addLayer({ id: 'owned-lights', type: 'circle', source: 'owned', minzoom: 4.5, filter: ['<', ['get', 'rank'], 2],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.5, 2.5, 9, 5], 'circle-color': GOLD_L, 'circle-blur': 0.3,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 0, 5.5, 0.9] } })
    rarityIcons(map)
    map.addLayer({ id: 'owned-marks', type: 'symbol', source: 'owned', filter: ['>=', ['get', 'rank'], 2],
      layout: { 'icon-image': ['concat', 'mark-', ['get', 'tier']], 'icon-allow-overlap': true, 'symbol-sort-key': ['-', 0, ['get', 'rank']] } })
  }

  if (mode === 'photos' || mode === 'cards') {
    // Round photo pins ringed in the rarity colour; a cluster shows its best card's photo with a count. DOM markers,
    // but only for what the clustered source has on screen (updated as the map moves).
    // MapLibre only loads a source that some layer uses: an invisible one, so querySourceFeatures has data
    map.addLayer({ id: 'owned-hidden', type: 'circle', source: 'owned', paint: { 'circle-opacity': 0, 'circle-radius': 1 } })
    const markers = new Map<string, maplibregl.Marker>()
    const update = () => {
      const keep = new Set<string>()
      for (const f of map.querySourceFeatures('owned')) {
        const p = f.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; best: number; pbest: number; ix?: number }
        const face = mode === 'cards' && p.pbest >= 0 ? p.pbest : p.best
        const ix = p.cluster ? 99999 - (face % 100000) : p.ix!
        const o = list[ix]
        const key = p.cluster ? `c${p.cluster_id}` : `p${ix}`
        if (keep.has(key) || !o) continue
        keep.add(key)
        if (markers.has(key)) continue
        const el = mode === 'cards' ? cardStack(o, p.cluster ? p.point_count! : 1) : document.createElement('div')
        if (mode === 'photos') {
          el.className = `ph-pin ph-${o.card.tier.toLowerCase()} ${p.cluster ? 'ph-cluster' : ''}`
          el.style.setProperty('--c', HEX[o.card.tier])
          el.innerHTML = `<img src="${imageUrl(o.card.image)}" alt="">${p.cluster ? `<b>${p.point_count}</b>` : ''}`
        }
        markers.set(key, new maplibregl.Marker({ element: el }).setLngLat((f.geometry as { coordinates: [number, number] }).coordinates).addTo(map))
      }
      for (const [k, m] of markers) if (!keep.has(k)) { m.remove(); markers.delete(k) }
    }
    map.on('moveend', update)
    map.once('idle', update)
    map.on('sourcedata', (e) => { if (e.sourceId === 'owned' && map.isSourceLoaded('owned')) update() })
  }
}

/** A stack of cards for the map (developer, 2026-11-28: "I like the stacks idea"): the top card is the place (for a
 *  group, its best card) with its photo in a frame edged in its rarity; cards without a photo show the compass card
 *  back. More cards make a taller stack (1, 2-9, 10-99, 100+); the count rides on a gold tag. Hover fans it out. */
function cardStack(o: OwnedCard, count: number) {
  const el = document.createElement('div')
  const size = count >= 100 ? 4 : count >= 10 ? 3 : count >= 2 ? 2 : 1
  const photo = o.card.image && !o.card.image.includes('minimap')
  el.className = `st st-${o.card.tier.toLowerCase()} st-n${size}`
  el.style.setProperty('--c', HEX[o.card.tier])
  el.style.setProperty('--d', `${Math.random() * 0.25}s`)
  const under = Array.from({ length: size - 1 }, (_, i) => `<i class="st-under st-u${i + 1}"></i>`).join('')
  const face = photo ? `<img src="${imageUrl(o.card.image)}" alt="">` : '<span class="st-back"><img src="/favicon.svg" alt=""></span>'
  el.innerHTML = `<div class="st-wrap">${under}<div class="st-card">${face}</div></div>${count > 1 ? `<b>${count > 999 ? Math.round(count / 100) / 10 + 'k' : count}</b>` : ''}`
  return el
}
