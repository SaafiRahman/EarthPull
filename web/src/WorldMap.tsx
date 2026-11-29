// The map behind everything (map-first redesign, developer 2026-11-28: "the map should pretty much always be there").
// One globe at the app level with the player's places on it as little card stacks (developer, 2026-11-28: "I like
// the stacks idea"). Uses the hybrid style from Globe.tsx (our Natural Earth relief and names below zoom 7,
// OpenFreeMap tiles above), so sitting on the home screen costs little data. While a pack is open the pack screen
// runs its own tour globe, so this one is hidden (`hidden`), never two at once.
import * as maplibregl from 'maplibre-gl'
import gsap from 'gsap'
import { useEffect, useRef } from 'react'
import { createGlobe, type Globe } from './Globe'
import { TIER_HEX } from './Journal'
import { TIERS, imageUrl, type Tier } from './data'
import type { OwnedCard } from './Collection'

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const RANK = (t: Tier) => TIERS.indexOf(t)
const hasPhoto = (o: OwnedCard) => !!o.card.image && !o.card.image.includes('minimap')

/** The live map, for camera moves from elsewhere (the album's "Show on map"). */
export let WORLD: maplibregl.Map | null = null

export function flyTo(lon: number, lat: number, zoom: number) {
  if (!WORLD) return
  const to = { center: [lon, lat] as [number, number], zoom }
  if (REDUCE) WORLD.jumpTo(to)
  else WORLD.easeTo({ ...to, duration: 1600, easing: (t) => 1 - Math.pow(1 - t, 3) })
}

/** One feature per place. `best` ranks a group's best card (tier, then order); `pbest` the best one with a real
 *  photo, for the face of the stack (-1: none). Both decode to the card's index in the list. */
function geojson(list: OwnedCard[]) {
  return {
    type: 'FeatureCollection' as const,
    features: list.map((o, ix) => {
      const score = RANK(o.card.tier) * 100000 + (99999 - ix)
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [o.card.lon, o.card.lat] },
        properties: { ix, best: score, pbest: hasPhoto(o) ? score : -1 },
      }
    }),
  }
}

/** A stack of cards: the top card is the place (for a group, its best card with a photo) in a frame edged in its
 *  rarity; no photo shows the compass card back. More cards make a taller stack (1, 2-9, 10-99, 100+), with the count
 *  on a gold tag. Hover fans it out. */
function cardStack(o: OwnedCard, count: number) {
  const el = document.createElement('button')
  const size = count >= 100 ? 4 : count >= 10 ? 3 : count >= 2 ? 2 : 1
  el.className = `st st-${o.card.tier.toLowerCase()} st-n${size}`
  el.style.setProperty('--c', TIER_HEX[o.card.tier])
  el.style.setProperty('--d', `${(Math.random() * 0.25).toFixed(2)}s`)
  el.setAttribute('aria-label', count > 1 ? `${count} places around ${o.card.label}` : o.card.label)
  const under = Array.from({ length: size - 1 }, (_, i) => `<i class="st-under st-u${i + 1}"></i>`).join('')
  const face = hasPhoto(o) ? `<img src="${imageUrl(o.card.image)}" alt="" loading="lazy">` : '<span class="st-back"><img src="/favicon.svg" alt=""></span>'
  el.innerHTML = `<span class="st-wrap">${under}<span class="st-card">${face}</span></span>${count > 1 ? `<b>${count > 999 ? Math.round(count / 100) / 10 + 'k' : count}</b>` : ''}`
  return el
}

export function WorldMap({ owned, hidden, onOpenCard }: { owned: OwnedCard[]; hidden: boolean; onOpenCard: (o: OwnedCard) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)
  const globe = useRef<Globe | null>(null)
  const list = useRef(owned)
  const open = useRef(onOpenCard)
  open.current = onOpenCard
  const refresh = useRef<() => void>(() => {})

  // The globe, once. It glides in from further out on first load.
  useEffect(() => {
    if (!el.current) return
    const end = { lng: -99, lat: 41, zoom: 2.75, pitch: 0, bearing: 0 }
    // Interactive (developer, 2026-11-29: "I should be able to freely zoom in and out on the globe to see the cards"):
    // drag to move, scroll or pinch to zoom, right-drag or two fingers to rotate and tilt
    const g = createGlobe(el.current, REDUCE ? end : { ...end, zoom: 1.6, lng: -70, bearing: -12 }, true)
    if (!g) return
    globe.current = g
    WORLD = g.map
    ;(window as unknown as { __world: maplibregl.Map }).__world = g.map // for test scripts
    const m = g.map
    gsap.set(box.current, { autoAlpha: 0 })

    // Stacks: a clustered source, and DOM markers only for the groups and places the source has on screen
    const markers = new Map<string, maplibregl.Marker>()
    const update = () => {
      if (!m.getSource('owned')) return
      const keep = new Set<string>()
      for (const f of m.querySourceFeatures('owned')) {
        const p = f.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; best: number; pbest: number; ix?: number }
        const face = p.pbest >= 0 ? p.pbest : p.best
        const ix = p.cluster ? 99999 - (face % 100000) : p.ix!
        const o = list.current[ix]
        if (!o) continue
        // the key carries what the marker shows, so a group that changes gets a new one
        const key = p.cluster ? `c${p.cluster_id}:${p.point_count}:${o.card.id}` : `p${o.card.id}`
        if (keep.has(key)) continue
        keep.add(key)
        if (markers.has(key)) continue
        const at = (f.geometry as { coordinates: [number, number] }).coordinates
        const node = cardStack(o, p.cluster ? p.point_count! : 1)
        node.addEventListener('click', (e) => {
          e.stopPropagation()
          if (p.cluster) {
            // a group: zoom in until it splits
            void (m.getSource('owned') as maplibregl.GeoJSONSource).getClusterExpansionZoom(p.cluster_id!).then((z) => {
              const to = { center: at, zoom: Math.min(z + 0.3, 12) }
              if (REDUCE) m.jumpTo(to); else m.easeTo({ ...to, duration: 900 })
            })
          } else open.current(o)
        })
        // MapLibre owns the marker element's position and transform: the stack (which animates and is position:
        // relative) goes inside a plain wrapper, or the stacks drift and push each other along
        const wrap = document.createElement('div')
        wrap.appendChild(node)
        markers.set(key, new maplibregl.Marker({ element: wrap }).setLngLat(at).addTo(m))
      }
      for (const [k, mk] of markers) if (!keep.has(k)) { mk.remove(); markers.delete(k) }
    }
    refresh.current = update

    m.on('style.load', () => {
      m.addSource('owned', {
        type: 'geojson', data: geojson(list.current), cluster: true, clusterRadius: 60, clusterMaxZoom: 9,
        clusterProperties: { best: ['max', ['get', 'best']], pbest: ['max', ['get', 'pbest']] },
      })
      // MapLibre only loads a source that some layer uses: an invisible one, so querySourceFeatures has data
      m.addLayer({ id: 'owned-hidden', type: 'circle', source: 'owned', paint: { 'circle-opacity': 0, 'circle-radius': 1 } })
    })
    m.on('moveend', update)
    // Cards grow as you zoom in, so close up you can see the photos: 1x at zoom 3 and below, up to 2.5x by zoom 9
    const grow = () => { const z = m.getZoom(); box.current?.style.setProperty('--zs', String(1 + 1.5 * Math.min(1, Math.max(0, (z - 3) / 6)))) }
    m.on('zoom', grow)
    grow()
    m.on('sourcedata', (e) => { if (e.sourceId === 'owned' && m.isSourceLoaded('owned')) update() })

    g.ready.then(() => {
      gsap.to(box.current, { autoAlpha: 1, duration: REDUCE ? 0.2 : 0.9, ease: 'power1.out' })
      if (!REDUCE) m.easeTo({ center: [end.lng, end.lat], zoom: end.zoom, bearing: 0, duration: 2600, easing: (t) => 1 - Math.pow(1 - t, 3) })
      // close enough to read single cards, far enough to see the whole globe; zoom buttons for mice without wheels
      m.setMinZoom(1.2); m.setMaxZoom(14)
      m.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'bottom-right')
    })
    return () => { markers.forEach((mk) => mk.remove()); markers.clear(); m.remove(); globe.current = null; WORLD = null }
  }, [])

  // New places: refresh the source; the stacks redraw from it
  useEffect(() => {
    list.current = owned
    const src = globe.current?.map.getSource('owned') as maplibregl.GeoJSONSource | undefined
    src?.setData(geojson(owned))
  }, [owned])

  // Hidden while a pack is open; on return resize (the window may have changed) and redraw
  useEffect(() => {
    if (hidden) return
    globe.current?.map.resize()
    refresh.current()
  }, [hidden])

  return (
    <div ref={box} className={`a-map world-map ${hidden ? 'is-hidden' : ''}`}>
      {/* inline: MapLibre's own CSS makes its container position: relative, which beats a class (vault lesson maplibre-container-css-wins) */}
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}
