// The map behind everything (map-first redesign, developer 2026-11-28: "the map should pretty much always be there").
// One globe at the app level with the player's places on it as little card stacks (developer, 2026-11-28: "I like
// the stacks idea"). Uses the hybrid style from Globe.tsx (our Natural Earth relief and names below zoom 7,
// OpenFreeMap tiles above), so sitting on the home screen costs little data. While a pack is open the pack screen
// runs its own tour globe, so this one is hidden (`hidden`), never two at once.
import * as maplibregl from 'maplibre-gl'
import gsap from 'gsap'
import { useEffect, useRef } from 'react'
import { createGlobe, wholeGlobeZoom, type Globe } from './Globe'
import { TIERS, imageUrl, type Tier } from './data'
import type { OwnedCard } from './Collection'

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const RANK = (t: Tier) => TIERS.indexOf(t)
const hasPhoto = (o: OwnedCard) => !!o.card.image && !o.card.image.includes('minimap')

/** The live map, for camera moves from elsewhere (the album's "Show on map"). */
export let WORLD: maplibregl.Map | null = null
/** The home globe, also kept on `window`: a dev hot reload of this module resets `WORLD` while the globe stays on
 *  screen, and the pack tour then built a second globe over it (developer, 2026-12-03). */
export const homeGlobe = (): maplibregl.Map | null => WORLD ?? (window as unknown as { __world?: maplibregl.Map | null }).__world ?? null

export function flyTo(lon: number, lat: number, zoom: number) {
  const W = homeGlobe()
  if (!W) return
  const to = { center: [lon, lat] as [number, number], zoom }
  if (REDUCE) W.jumpTo(to)
  else W.easeTo({ ...to, duration: 1600, easing: (t) => 1 - Math.pow(1 - t, 3) })
}

/** Frames a set of places (the album's "Show on map"): one place flies close, several fit the view around the HUD. */
export function fitTo(all: [number, number][], maxZoom = 8, { trim = 0 } = {}) {
  const W = homeGlobe()
  if (!W || !all.length) return
  if (all.length === 1) return flyTo(all[0][0], all[0][1], maxZoom)
  // trim: leave out the share of places farthest from the middle, so a few far-off ones (Alaska, the Arctic) don't
  // pull the view out to the whole continent (developer, 2026-12-03: "doesn't show it zoomed in enough")
  const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  const mx = mid(all.map((p) => p[0])), my = mid(all.map((p) => p[1]))
  const pts = trim && all.length >= 6
    ? [...all].sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my)).slice(0, Math.ceil(all.length * (1 - trim)))
    : all
  // places either side of the date line (the Aleutians): measure across it when that makes the box narrower
  const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs)
  const lons = pts.map((p) => p[0]), wrapped = lons.map((x) => (x < 0 ? x + 360 : x))
  const use = span(wrapped) < span(lons) ? wrapped : lons
  const b = new maplibregl.LngLatBounds([use[0], pts[0][1]], [use[0], pts[0][1]])
  pts.forEach((p, i) => b.extend([use[i], p[1]]))
  // The map's own padding already keeps clear of the Shop panel (setPadding below), so the padding here is the same on
  // both sides; uneven padding moves the centre a long way on the globe. Up a little, clear of the Latest finds strip.
  const cam = W.cameraForBounds(b, { padding: { top: 110, bottom: 110, left: 70, right: 70 }, maxZoom })
  if (!cam?.center) return
  const c = maplibregl.LngLat.convert(cam.center).wrap()
  // On the globe that fit is cautious (it measures a flat map, where the north stretches). So try the view without
  // drawing it: see where the places land, then correct the zoom and centre to fill the open box, twice; then animate.
  const from = { center: W.getCenter(), zoom: W.getZoom() }
  const pad = W.getPadding(), cont = W.getContainer()
  // room for the card icons around each point, the zoom buttons on the right and the Latest finds strip below
  const cw = cont.clientWidth, ch = cont.clientHeight
  const box = cw >= 900 ? { l: (pad.left ?? 0) + 100, r: cw - 180, t: 130, b: ch - 240 }
    : { l: 40, r: cw - 40, t: 130, b: ch - (pad.bottom ?? 0) - 60 } // phones: the sheet below is the map's bottom padding
  let center = new maplibregl.LngLat(c.lng, c.lat), zoom = Math.min(maxZoom, Math.max(1.6, cam.zoom ?? 3))
  for (let k = 0; k < 3; k++) {
    W.jumpTo({ center, zoom })
    const q = pts.map((p) => W.project(p)), xs = q.map((v) => v.x), ys = q.map((v) => v.y)
    const ex = Math.max(...xs) - Math.min(...xs), ey = Math.max(...ys) - Math.min(...ys)
    const mid = W.project(center)
    center = W.unproject([mid.x + (Math.max(...xs) + Math.min(...xs)) / 2 - (box.l + box.r) / 2, mid.y + (Math.max(...ys) + Math.min(...ys)) / 2 - (box.t + box.b) / 2]).wrap()
    const fit = Math.min((box.r - box.l) / Math.max(ex, 1), (box.b - box.t) / Math.max(ey, 1))
    zoom = Math.min(maxZoom, Math.max(1.6, zoom + Math.log2(fit) * 0.9))
  }
  W.jumpTo(from)
  const to = { center: [center.lng, center.lat] as [number, number], zoom }
  if (REDUCE) W.easeTo({ ...to, duration: 0 })
  else W.easeTo({ ...to, duration: 1600, easing: (t) => 1 - Math.pow(1 - t, 3) })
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
        properties: { ix, best: score, pbest: hasPhoto(o) ? score : -1, ...Object.fromEntries(TIERS.map((t, i) => [`n${i}`, o.card.tier === t ? 1 : 0])) },
      }
    }),
  }
}

/** A stack of mini cards (developer, 2026-11-29: "mini version cards for each rarity... so you can see what rarity
 *  cards you have where"). Since the survey-map redesign (developer, 2026-12-03) each mini card is a tiny survey sheet:
 *  map paper with an ink edge, a collar strip along the top, the photo (or the logo) and a name line. The edge and collar
 *  carry the rarity in the game's established colours (Common grey, Rare blue, Epic purple, Legendary gold, Mythic
 *  pink and rainbow; developer, 2026-12-03: "dont change that part"); Epic and up add a mark in the corner. The top card is the group's best card with a photo; the cards under it show
 *  the group's other rarities, best first; a row of dots under a group names every rarity in it. More cards make a
 *  taller stack (1, 2-9, 10-99, 100+). */
export function mini(tier: Tier, face = '') {
  const t = tier.toLowerCase()
  return `<span class="mc mc-${t}"><i class="mc-collar"></i><span class="mc-photo">${face}</span><i class="mc-lines"></i>${RANK(tier) >= 2 ? '<i class="mc-mark"></i>' : ''}</span>`
}
function cardStack(o: OwnedCard, count: number, counts: number[]) {
  const el = document.createElement('button')
  el.style.setProperty('--d', `${(Math.random() * 0.25).toFixed(2)}s`)
  const face = hasPhoto(o) ? `<img src="${imageUrl(o.card.image)}" alt="" loading="lazy" decoding="async">` : '<img class="mc-logo" src="/favicon.svg" alt="">'
  el.innerHTML = `<span class="st-wrap"><span class="st-unders"></span><span class="st-top">${mini(o.card.tier, face)}</span></span><b hidden></b><span class="st-pips" hidden></span>`
  fillStack(el, o, count, counts)
  return el
}
/** The parts of a stack that change when its group grows or shrinks (count, cards underneath, rarity dots). The top
 *  card and its photo stay, so a regrouped stack is updated in place instead of rebuilt (developer, 2026-12-02: the
 *  map lagged when zooming swapped between more and fewer stacks). */
function fillStack(el: HTMLElement, o: OwnedCard, count: number, counts: number[]) {
  const size = count >= 100 ? 4 : count >= 10 ? 3 : count >= 2 ? 2 : 1
  el.className = `st st-${o.card.tier.toLowerCase()} st-n${size}`
  const present = TIERS.filter((_, i) => counts[i] > 0).reverse() // best first
  el.setAttribute('aria-label', count > 1 ? `${count} places around ${o.card.label}: ${present.map((t) => `${counts[TIERS.indexOf(t)]} ${t}`).join(', ')}` : `${o.card.label} (${o.card.tier})`)
  // the cards underneath: the group's other rarities first, then more of the top card's
  const others = present.filter((t) => t !== o.card.tier)
  el.querySelector('.st-unders')!.innerHTML = Array.from({ length: size - 1 }, (_, k) => `<span class="st-under st-u${k + 1}">${mini(others[k] ?? o.card.tier)}</span>`).join('')
  const badge = el.querySelector('b')!
  badge.hidden = count <= 1
  badge.textContent = count > 999 ? `${Math.round(count / 100) / 10}k` : String(count)
  const pips = el.querySelector<HTMLElement>('.st-pips')!
  pips.hidden = !(count > 1 && present.length > 1)
  pips.innerHTML = pips.hidden ? '' : present.map((t) => `<i class="pip pip-${t.toLowerCase()}"></i>`).join('')
}

export function WorldMap({ owned, hidden, onOpenCard, onReady }: { owned: OwnedCard[]; hidden: boolean; onOpenCard: (o: OwnedCard) => void; /** the globe has drawn and starts fading in (the home page's swap, 2026-12-05) */ onReady?: () => void }) {
  const ready = useRef(onReady)
  ready.current = onReady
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
    // Phones (developer, 2026-11-29, phone pass): start on the whole hemisphere, not the desktop's close view
    const vw = el.current.clientWidth || window.innerWidth, vh = el.current.clientHeight || window.innerHeight
    const narrow = vw < 700
    const end = { lng: -99, lat: 41, zoom: narrow ? wholeGlobeZoom(vw, vh, 1.3) : 2.75, pitch: 0, bearing: 0 }
    // Interactive (developer, 2026-11-29: "I should be able to freely zoom in and out on the globe to see the cards"):
    // drag to move, scroll or pinch to zoom, right-drag or two fingers to rotate and tilt
    const g = createGlobe(el.current, REDUCE ? end : { ...end, zoom: 1.6, lng: -70, bearing: -12 }, true)
    if (!g) return
    globe.current = g
    WORLD = g.map
    ;(window as unknown as { __world: maplibregl.Map }).__world = g.map // for test scripts
    const m = g.map
    // Wide screens: the side rail and pack panels take the left, so the globe centres in the space to their right
    // (redesign 2026-12-03, mock "B2")
    const fit = () => m.setPadding({ left: window.innerWidth >= 900 ? 474 : 0, top: 0, right: 0, bottom: window.innerWidth >= 900 ? 0 : 200 })
    fit()
    window.addEventListener('resize', fit)
    gsap.set(box.current, { autoAlpha: 0 })

    // Stacks: a clustered source, and DOM markers only for the groups and places the source has on screen.
    // Each marker is keyed by its top card, which belongs to one group at a time: when zooming regroups the places,
    // a stack whose top card stays on top is moved and updated in place (no new element, photo or drop-in), and only
    // groups with a new top card are built. Before 2026-12-02 every regroup rebuilt every stack (1,084 stacks built
    // over six zooms with 25 on screen; scripts/map-zoom-perf.mjs).
    type Stack = { marker: maplibregl.Marker; node: HTMLElement; sig: string; at: [number, number]; cluster?: number; o: OwnedCard }
    const markers = new Map<string, Stack>()
    const update = () => {
      if (!m.getSource('owned') || !m.isSourceLoaded('owned')) return
      const keep = new Set<string>()
      // Only places on screen or near it (a third of a screen around it): loaded tiles reach well past the edges, and
      // at zoom 5 half the stacks built were off screen. A pan brings the rest in when it ends.
      const cv = m.getCanvas(), w = cv.clientWidth, h = cv.clientHeight, mx = w / 3, my = h / 3
      for (const f of m.querySourceFeatures('owned')) {
        const p = f.properties as { cluster?: boolean; cluster_id?: number; point_count?: number; best: number; pbest: number; ix?: number } & Record<string, number>
        const face = p.pbest >= 0 ? p.pbest : p.best
        const ix = p.cluster ? 99999 - (face % 100000) : p.ix!
        const o = list.current[ix]
        if (!o) continue
        const key = o.card.id
        if (keep.has(key)) continue // the same group again, from a neighbouring tile
        const at = (f.geometry as { coordinates: [number, number] }).coordinates
        const xy = m.project(at)
        if (xy.x < -mx || xy.y < -my || xy.x > w + mx || xy.y > h + my) continue
        keep.add(key)
        const count = p.cluster ? p.point_count! : 1
        const counts = TIERS.map((_, i) => p[`n${i}`] ?? 0)
        const sig = `${count}:${counts.join('.')}`
        const had = markers.get(key)
        if (had) {
          if (had.at[0] !== at[0] || had.at[1] !== at[1]) { had.marker.setLngLat(at); had.at = at }
          if (had.sig !== sig) { fillStack(had.node, o, count, counts); had.sig = sig }
          had.cluster = p.cluster ? p.cluster_id : undefined
          had.o = o
          continue
        }
        const node = cardStack(o, count, counts)
        const st: Stack = { marker: null as unknown as maplibregl.Marker, node, sig, at, cluster: p.cluster ? p.cluster_id : undefined, o }
        node.addEventListener('click', (e) => {
          e.stopPropagation()
          if (st.cluster != null) {
            // a group: zoom in until it splits
            void (m.getSource('owned') as maplibregl.GeoJSONSource).getClusterExpansionZoom(st.cluster).then((z) => {
              const to = { center: st.at, zoom: Math.min(z + 0.3, 12) }
              if (REDUCE) m.jumpTo(to); else m.easeTo({ ...to, duration: 900 })
            })
          } else open.current(st.o)
        })
        // MapLibre owns the marker element's position and transform: the stack (which animates and is position:
        // relative) goes inside a plain wrapper, or the stacks drift and push each other along
        const wrap = document.createElement('div')
        wrap.className = 'st-marker' // hidden while a pack plays on this globe (TourMap), so new places don't give themselves away
        wrap.appendChild(node)
        st.marker = new maplibregl.Marker({ element: wrap }).setLngLat(at).addTo(m)
        markers.set(key, st)
      }
      for (const [k, st] of markers) if (!keep.has(k)) { st.marker.remove(); markers.delete(k) }
    }
    refresh.current = update

    m.on('style.load', () => {
      m.addSource('owned', {
        type: 'geojson', data: geojson(list.current), cluster: true, clusterRadius: 60, clusterMaxZoom: 9,
        clusterProperties: { best: ['max', ['get', 'best']], pbest: ['max', ['get', 'pbest']], ...Object.fromEntries(TIERS.map((_, i) => [`n${i}`, ['+', ['get', `n${i}`]]])) },
      })
      // MapLibre only loads a source that some layer uses: an invisible one, so querySourceFeatures has data
      m.addLayer({ id: 'owned-hidden', type: 'circle', source: 'owned', paint: { 'circle-opacity': 0, 'circle-radius': 1 } })
    })
    m.on('moveend', update)
    // Cards grow as you zoom in, so close up you can see the photos: 1x at zoom 3 and below, up to 2.5x by zoom 9.
    // Set at most once a frame, in small steps. The card art is drawn once at its largest size and only shrunk by the
    // GPU (atlas.css, "Zoom growth"); until 2026-12-02 every zoom frame redrew every stack (scripts/map-zoom-perf.mjs).
    let zs = '', growing = 0
    const grow = () => {
      growing = 0
      const z = m.getZoom()
      const next = (1 + 1.5 * Math.min(1, Math.max(0, (z - 3) / 6))).toFixed(2)
      if (next !== zs) { zs = next; box.current?.style.setProperty('--zscale', next) }
    }
    m.on('zoom', () => { if (!growing) growing = requestAnimationFrame(grow) })
    grow()
    // The source re-clusters as tiles load: regroup then, but not in the middle of a zoom or pan (moveend does it)
    m.on('sourcedata', (e) => { if (e.sourceId === 'owned' && !m.isMoving()) update() })

    g.ready.then(() => {
      ready.current?.()
      gsap.to(box.current, { autoAlpha: 1, duration: REDUCE ? 0.2 : 0.9, ease: 'power1.out' })
      if (!REDUCE) m.easeTo({ center: [end.lng, end.lat], zoom: end.zoom, bearing: 0, duration: 2600, easing: (t) => 1 - Math.pow(1 - t, 3) })
      // close enough to read single cards, far enough to see the whole globe; zoom buttons for mice without wheels
      m.setMinZoom(1.2); m.setMaxZoom(14)
      m.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'bottom-right')
    })
    return () => { window.removeEventListener("resize", fit); cancelAnimationFrame(growing); markers.forEach((st) => st.marker.remove()); markers.clear(); m.remove(); globe.current = null; WORLD = null; (window as unknown as { __world: null }).__world = null }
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
