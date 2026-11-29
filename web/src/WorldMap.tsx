// The map behind everything (map-first redesign, developer 2026-11-28: "the map should pretty much always be there").
// One globe at the app level with the player's places on it. Uses the hybrid style from Globe.tsx (our Natural Earth
// relief and names below zoom 7, OpenFreeMap tiles above), so sitting on the home screen costs little data.
// While a pack is open the pack screen runs its own tour globe, so this one is hidden (`hidden`), never two at once.
import * as maplibregl from 'maplibre-gl'
import gsap from 'gsap'
import { useEffect, useRef } from 'react'
import { createGlobe, type Globe } from './Globe'
import { TIER_HEX } from './Journal'
import type { OwnedCard } from './Collection'

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The live map, for camera moves from elsewhere (the album's "Show on map"). */
export let WORLD: maplibregl.Map | null = null

export function flyTo(lon: number, lat: number, zoom: number) {
  if (!WORLD) return
  const to = { center: [lon, lat] as [number, number], zoom }
  if (REDUCE) WORLD.jumpTo(to)
  else WORLD.easeTo({ ...to, duration: 1600, easing: (t) => 1 - Math.pow(1 - t, 3) })
}

export function WorldMap({ owned, hidden }: { owned: OwnedCard[]; hidden: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)
  const globe = useRef<Globe | null>(null)
  const markers = useRef(new Map<string, maplibregl.Marker>())

  // The globe, once. It glides in from further out on first load.
  useEffect(() => {
    if (!el.current) return
    const end = { lng: -99, lat: 41, zoom: 2.75, pitch: 0, bearing: 0 }
    const g = createGlobe(el.current, REDUCE ? end : { ...end, zoom: 1.6, lng: -70, bearing: -12 })
    if (!g) return
    globe.current = g
    WORLD = g.map
    gsap.set(box.current, { autoAlpha: 0 })
    g.ready.then(() => {
      gsap.to(box.current, { autoAlpha: 1, duration: REDUCE ? 0.2 : 0.9, ease: 'power1.out' })
      if (!REDUCE) g.map.easeTo({ center: [end.lng, end.lat], zoom: end.zoom, bearing: 0, duration: 2600, easing: (t) => 1 - Math.pow(1 - t, 3) })
    })
    const pins = markers.current
    return () => { pins.forEach((m) => m.remove()); pins.clear(); g.map.remove(); globe.current = null; WORLD = null }
  }, [])

  // One pin per place owned; new places pop in. (Stage 3 of the build turns these into photo card stacks.)
  useEffect(() => {
    const g = globe.current
    if (!g) return
    const pins = markers.current
    const fresh: HTMLElement[] = []
    for (const o of owned) {
      if (pins.has(o.card.id)) continue
      const outer = document.createElement('div')
      const dot = document.createElement('div')
      dot.className = `a-pin a-pin-${o.card.tier.toLowerCase()}`
      dot.style.setProperty('--c', TIER_HEX[o.card.tier])
      outer.appendChild(dot)
      fresh.push(dot)
      pins.set(o.card.id, new maplibregl.Marker({ element: outer }).setLngLat([o.card.lon, o.card.lat]).addTo(g.map))
    }
    if (fresh.length && !REDUCE) gsap.from(fresh, { scale: 0, autoAlpha: 0, duration: 0.45, ease: 'back.out(2.4)', stagger: Math.min(0.03, 1.2 / fresh.length), delay: 0.3 })
  }, [owned])

  // Hidden while a pack is open; resize on return in case the window changed meanwhile
  useEffect(() => { if (!hidden) globe.current?.map.resize() }, [hidden])

  return (
    <div ref={box} className={`a-map world-map ${hidden ? 'is-hidden' : ''}`} aria-hidden>
      {/* inline: MapLibre's own CSS makes its container position: relative, which beats a class (vault lesson maplibre-container-css-wins) */}
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}
