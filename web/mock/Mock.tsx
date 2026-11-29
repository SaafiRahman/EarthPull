// Mock-ups for the map-first redesign (2026-11-28): three directions (?d=a|b|c). Each opens on its home screen;
// the collection opens and closes over the map (?s=collection starts with it open). Uses the real globe, pool, card
// faces and packs. Motion: GSAP timelines (web-animation-skills: gsap-web, micro-interaction, 60fps-animation,
// accessible-animation). Only transform and opacity animate; reduced motion (or ?reduce=1) swaps moves for short
// fades and skips the camera flight. Throwaway: these are directions to choose from, not the build.
import { StrictMode, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import * as maplibregl from 'maplibre-gl'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import '../src/index.css'
import './mock.css'
import { CardFace, TIER_COLOR, RaritySymbol } from '../src/Card'
import { LogoMark } from '../src/CardBack'
import { PackFace } from '../src/Pack'
import { ownedCards, type OwnedCard } from '../src/Collection'
import { createGlobe, starShadows, wholeGlobeZoom, type Cam } from '../src/Globe'
import { loadPool, TIERS, countryName, imageUrl, type Pool, type Tier, type IndexCard } from '../src/data'
import { newState, openPack, type GameState } from '../src/game'
import { addPins } from './pins'

gsap.registerPlugin(useGSAP)

const q = new URLSearchParams(location.search)
const DIR = (q.get('d') || 'a') as 'a' | 'b' | 'c'
const START_OPEN = q.get('s') === 'collection'
const REDUCE = q.get('reduce') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE_IN = 'power3.out', EASE_OUT = 'power2.in'
const PINS = q.get('pins') || 'dots'
let POOL: Pool | null = null

/** The same seeded collection every time: six packs, 30 cards. */
function seeded(pool: Pool): GameState {
  let s: GameState = { ...newState(), packs: 3, opened: 1 }
  let a = 7
  const rng = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
  const packs = q.get('big') === '1' ? 300 : 6
  for (let i = 0; i < packs; i++) s = openPack(pool, { ...s, packs: 3 }, rng).state
  return { ...s, packs: 3 }
}

const RANK: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }

function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  useEffect(() => { loadPool().then(setPool) }, [])
  const state = useMemo(() => (pool ? seeded(pool) : null), [pool])
  const owned = useMemo(() => (pool && state ? ownedCards(pool, state).sort((x, y) => RANK[y.card.tier] - RANK[x.card.tier] || y.at - x.at) : []), [pool, state])
  if (!pool || !state) return null
  POOL = pool
  const props = { pool, owned }
  return DIR === 'a' ? <Atlas {...props} /> : DIR === 'b' ? <Night {...props} /> : <Expedition {...props} />
}

interface P { pool: Pool; owned: OwnedCard[] }

// ---------------------------------------------------------------- motion

/** The live map, for camera moves from the HUD. */
let MAP: maplibregl.Map | null = null

/** Home entrance: the map fades up while the camera settles, HUD panels slide in from their own edge, pins pop in,
 *  packs rise out of the dock and fan out. Panels carry data-in="left|right|top|bottom". */
function enterHome(root: HTMLElement) {
  const panels = root.querySelectorAll<HTMLElement>('[data-in]')
  const fans = root.querySelectorAll<HTMLElement>('[data-fan]')
  const fanTo = (el: HTMLElement) => {
    const f = +el.dataset.fan!, spread = +(el.dataset.spread || 58), rot = +(el.dataset.rot || 11)
    return { xPercent: f * spread, yPercent: Math.abs(f) * 8, rotation: f * rot }
  }
  if (REDUCE) {
    fans.forEach((el) => gsap.set(el, fanTo(el)))
    gsap.from(panels, { autoAlpha: 0, duration: 0.2 })
    return
  }
  const off: Record<string, gsap.TweenVars> = { left: { x: -40 }, right: { x: 40 }, top: { y: -30 }, bottom: { y: 40 } }
  const tl = gsap.timeline({ defaults: { ease: EASE_IN } })
  panels.forEach((el, i) => tl.from(el, { ...off[el.dataset.in!], autoAlpha: 0, duration: 0.7, clearProps: "opacity,visibility,transform" }, 0.25 + i * 0.08))
  // Packs: rise as one stack, then fan out with a little overshoot
  tl.fromTo(fans, { yPercent: 60, autoAlpha: 0, rotation: 0, xPercent: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.6, stagger: 0.06 }, 0.55)
  fans.forEach((el) => tl.to(el, { ...fanTo(el), duration: 0.55, ease: 'back.out(1.8)' }, 1.15))
  // The front pack breathes while it waits
  const front = [...fans].find((el) => el.dataset.fan === '0')
  if (front) tl.to(front.firstElementChild, { y: -7, duration: 1.8, ease: 'sine.inOut', yoyo: true, repeat: -1 }, 1.8)
}

/** Collection in: the scrim darkens, the panel arrives, its rows run down and the cards are dealt onto the page. */
function enterCollection(root: HTMLElement, panel: string, from: gsap.TweenVars) {
  const box = root.querySelector(panel)
  const cards = root.querySelectorAll('.deal')
  const rows = root.querySelectorAll('.row-in')
  if (REDUCE) { gsap.from([root.querySelector('.scrim'), box], { autoAlpha: 0, duration: 0.18 }); return gsap.timeline() }
  const tl = gsap.timeline({ defaults: { ease: EASE_IN } })
  tl.from(root.querySelector('.scrim'), { autoAlpha: 0, duration: 0.3, ease: 'power1.out' })
    .from(box, { ...from, autoAlpha: 0, duration: 0.55 }, 0.05)
    .from(rows, { x: -14, autoAlpha: 0, duration: 0.4, stagger: 0.025 }, 0.3)
  dealCards(tl, cards, 0.35)
  return tl
}

/** Cards land one by one, as if dealt: from slightly below with a small tilt, settling with a soft overshoot. */
function dealCards(tl: gsap.core.Timeline, cards: ArrayLike<Element>, at: number | string) {
  // fromTo, not from: React keeps the same elements across filters, and they may still be hidden from the exit
  const shown = { x: 0, y: 0, rotation: 0, scale: 1, autoAlpha: 1 }
  if (REDUCE) { tl.fromTo(cards, { autoAlpha: 0 }, { ...shown, duration: 0.15 }, at); return }
  tl.fromTo(cards, { x: 0, y: 26, rotation: () => gsap.utils.random(-5, 5), scale: 0.94, autoAlpha: 0 }, {
    ...shown, duration: 0.5, ease: 'back.out(1.4)', stagger: { each: 0.045, from: 'start' },
  }, at)
}

/** Collection out: faster than in (exits leave promptly), then the caller unmounts it. */
function leaveCollection(root: HTMLElement, panel: string, to: gsap.TweenVars, done: () => void) {
  const box = root.querySelector(panel)
  gsap.timeline({ onComplete: done })
    .to(box, REDUCE ? { autoAlpha: 0, duration: 0.15 } : { ...to, autoAlpha: 0, duration: 0.28, ease: EASE_OUT })
    .to(root.querySelector('.scrim'), { autoAlpha: 0, duration: 0.2 }, '<0.08')
}

/** Camera move on the shared map, skipped (jump) under reduced motion. */
function camera(opts: maplibregl.EaseToOptions) {
  if (!MAP) return
  if (REDUCE) MAP.jumpTo(opts as maplibregl.JumpToOptions)
  else MAP.easeTo({ ...opts, easing: (t) => 1 - Math.pow(1 - t, 3) })
}

// ---------------------------------------------------------------- shared

function MapBg({ cam, className, pinCls, owned, flyFrom }: {
  cam: Cam; className: string; pinCls: string; owned: OwnedCard[]; flyFrom?: Partial<Cam>
}) {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!el.current) return
    const start = flyFrom && !REDUCE ? { ...cam, ...flyFrom } : cam
    const g = createGlobe(el.current, start)
    if (!g) return
    MAP = g.map
    gsap.set(el.current.parentElement, { autoAlpha: 0 })
    const seen = new Set<string>()
    const dots: HTMLElement[] = []
    const markers = (PINS !== 'dots' ? [] : owned).filter((o) => { if (seen.has(o.card.id)) return false; seen.add(o.card.id); return true }).map((o) => {
      // MapLibre owns the outer element's transform; we animate the inner dot
      const outer = document.createElement('div')
      const dot = document.createElement('div')
      dot.className = `${pinCls} ${pinCls}-${o.card.tier.toLowerCase()}`
      dot.style.setProperty('--c', TIER_COLOR[o.card.tier])
      outer.appendChild(dot)
      dots.push(dot)
      gsap.set(dot, { scale: 0, autoAlpha: 0 })
      return new maplibregl.Marker({ element: outer }).setLngLat([o.card.lon, o.card.lat]).addTo(g.map)
    })
    g.ready.then(() => {
      if (PINS !== 'dots' && POOL) addPins(g.map, POOL, owned, PINS)
      document.body.dataset.ready = '1'
      gsap.to(el.current?.parentElement ?? [], { autoAlpha: 1, duration: REDUCE ? 0.2 : 0.9, ease: 'power1.out' })
      if (start !== cam) g.map.easeTo({ center: [cam.lng, cam.lat], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing, duration: 2600, easing: (t) => 1 - Math.pow(1 - t, 3) })
      // Pins pop in west to east, like the map filling in
      const order = [...dots].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      gsap.to(order, REDUCE ? { scale: 1, autoAlpha: 1, duration: 0.2 } : { scale: 1, autoAlpha: 1, duration: 0.45, ease: 'back.out(2.4)', stagger: Math.min(0.03, 1.2 / Math.max(1, order.length)), delay: start !== cam ? 1.2 : 0.3 })
    })
    return () => { markers.forEach((m) => m.remove()); g.map.remove(); MAP = null }
  }, [])
  return <div className={`mock-map ${className}`}><div ref={el} className="mock-map-inner" /></div>
}

function Thumb({ card, className }: { card: IndexCard; className: string }) {
  return <div className={`thumb ${className}`} style={{ '--c': TIER_COLOR[card.tier] } as CSSProperties}><img src={imageUrl(card.image)} alt="" /></div>
}

/** A pack in a fanned stack: GSAP sets its fan position (data-fan -1, 0, 1). */
function MiniPack({ art, fan, spread, rot }: { art: number; fan: number; spread?: number; rot?: number }) {
  return (
    <div className="mini-pack" data-fan={fan} data-spread={spread} data-rot={rot}>
      <div className="mini-pack-float"><PackFace art={art} /></div>
    </div>
  )
}

function tierCounts(owned: OwnedCard[]) {
  const n: Record<Tier, number> = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 }
  for (const o of owned) n[o.card.tier] += o.copies
  return n
}
const countryOf = (pool: Pool, o: OwnedCard) => pool.regions[o.card.region]?.country ?? o.card.region.slice(0, 2)
function countryCounts(pool: Pool, owned: OwnedCard[]) {
  const m = new Map<string, number>()
  for (const o of owned) { const c = countryName(pool, o.card.region); m.set(c, (m.get(c) ?? 0) + 1) }
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}
const total = (owned: OwnedCard[]) => owned.reduce((s, o) => s + o.copies, 0)

const I = {
  globe: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" /></svg>,
  cards: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="7" y="3" width="12" height="16" rx="2" /><path d="M4 7v12a2 2 0 0 0 2 2h9" /></svg>,
  pack: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 3h12l-1 2 1 2v12l-1 2H7l-1-2V7l1-2z" /><path d="M9 11l3-2 3 2-3 5z" /></svg>,
  sound: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>,
  spark: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" /></svg>,
  pin: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" /><circle cx="12" cy="9" r="2.5" /></svg>,
  close: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>,
  clock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></svg>,
  list: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>,
  book: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5zM12 6v14" /></svg>,
  chev: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>,
}
const Icon = ({ i, className = '' }: { i: keyof typeof I; className?: string }) => <span className={`ico ${className}`} aria-hidden>{I[i]}</span>

/** Collection open/closed with its enter and exit animations. */
function useCollection(root: React.RefObject<HTMLDivElement | null>, panel: string, from: gsap.TweenVars, onChange?: (open: boolean) => void) {
  const [open, setOpen] = useState(START_OPEN)
  const [leaving, setLeaving] = useState(false)
  const { contextSafe } = useGSAP({ scope: root })
  useGSAP(() => { if (open && root.current) enterCollection(root.current, panel, from) }, { scope: root, dependencies: [open] })
  const show = () => { if (!open) { onChange?.(true); setOpen(true) } }
  const hide = contextSafe(() => {
    if (!open || leaving || !root.current) return
    setLeaving(true)
    onChange?.(false)
    leaveCollection(root.current, panel, from, () => { setOpen(false); setLeaving(false) })
  })
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  return { open, show, hide }
}

// ---------------------------------------------------------------- A: Atlas (cartographer's desk)

function Atlas({ pool, owned }: P) {
  const root = useRef<HTMLDivElement>(null)
  const n = total(owned)
  const coll = useCollection(root, '.a-album', { y: 40, scale: 0.96 })
  useGSAP(() => { if (!START_OPEN) enterHome(root.current!) }, { scope: root })
  return (
    <div className="dir-a" ref={root}>
      <MapBg cam={q.get('z') === 'close' ? { lng: -120.5, lat: 41.5, zoom: 5.2, pitch: 0, bearing: 0 } : { lng: -99, lat: 41, zoom: 2.75, pitch: 0, bearing: 0 }} flyFrom={q.get('z') === 'close' ? undefined : { zoom: 1.6, lng: -70, bearing: -12 }} className="a-map" pinCls="a-pin" owned={owned} />
      <div className="a-frame" />
      <header className="a-plaque" data-in="left">
        <LogoMark className="a-logo" />
        <div><h1>Pull the Planet</h1><p>North America · Series I</p></div>
      </header>
      <div className="a-tally" data-in="right">
        <div className="a-tally-row"><b>{n}</b><span>of 86,371 places found</span></div>
        <div className="a-bar"><i style={{ width: `${Math.max(2, (n / 86371) * 100 * 40)}%` }} /></div>
        <ul className="a-tiers">
          {TIERS.map((t) => <li key={t} style={{ '--c': TIER_COLOR[t] } as CSSProperties}><i />{t}<b>{tierCounts(owned)[t]}</b></li>)}
        </ul>
      </div>
      <div className="a-tools" data-in="right">
        <button className="a-round press" aria-label="Effects: Full"><Icon i="spark" /></button>
        <button className="a-round press" aria-label="Sound on"><Icon i="sound" /></button>
      </div>
      <nav className="a-dock" aria-label="Main" data-in="bottom">
        <button className="a-tab press" onClick={coll.show}><Icon i="cards" /><span>Atlas<small>{n} places</small></span></button>
        <div className="a-centre">
          <div className="a-stack">
            <MiniPack art={3} fan={-1} />
            <MiniPack art={1} fan={1} />
            <MiniPack art={0} fan={0} />
          </div>
          <button className="a-open press shine">Open a pack</button>
          <p className="a-sub">3 of 3 ready · next pack in 1:42:10</p>
        </div>
        <button className="a-tab a-local press"><span className="a-seal">Local</span><span>Local pack<small>Pick where you are</small></span></button>
      </nav>
      {coll.open ? <AtlasContents pool={pool} owned={owned} onClose={coll.hide} /> : null}
    </div>
  )
}

/** Contents panel (developer, 2026-11-28: 41 countries and hundreds of regions don't fit side tabs): search, then
 *  countries that open into their regions, each with found / total.
 *  Two views (developer, 2026-11-28: "only shows 12 cards on the page at a time... it'll take so long to find things"):
 *  Scroll (default) is one long parchment sheet grouped by region with sticky headings, three card sizes and a
 *  name search; Pages is the album spread. Filters and page turns re-deal the cards. */
function AtlasContents({ pool, owned, onClose }: P & { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [country, setCountry] = useState('US')
  const [expanded, setExpanded] = useState<string | null>('US')
  const [region, setRegion] = useState<string | null>(null)
  const [tier, setTier] = useState<Tier | null>(null)
  const [page, setPage] = useState(0)
  const [view, setView] = useState<'scroll' | 'pages'>(q.get('view') === 'pages' ? 'pages' : 'scroll')
  const [size, setSize] = useState<'S' | 'M' | 'L'>('M')
  const [find, setFind] = useState('')
  const { contextSafe } = useGSAP({ scope: box })
  const tree = useMemo(() => {
    const totals = new Map<string, number>(), found = new Map<string, number>()
    for (const c of pool.cards) totals.set(c.region, (totals.get(c.region) ?? 0) + 1)
    for (const o of owned) found.set(o.card.region, (found.get(o.card.region) ?? 0) + 1)
    const byCountry = new Map<string, { code: string; name: string; total: number; found: number; regions: { code: string; name: string; total: number; found: number }[] }>()
    for (const [code, t] of totals) {
      const cc = pool.regions[code]?.country ?? code.slice(0, 2)
      let e = byCountry.get(cc)
      if (!e) { e = { code: cc, name: countryName(pool, code), total: 0, found: 0, regions: [] }; byCountry.set(cc, e) }
      const f = found.get(code) ?? 0
      e.total += t; e.found += f
      e.regions.push({ code, name: pool.regions[code]?.name ?? code, total: t, found: f })
    }
    const list = [...byCountry.values()].sort((x, y) => y.found - x.found || y.total - x.total)
    list.forEach((c) => c.regions.sort((x, y) => y.found - x.found || x.name.localeCompare(y.name)))
    return list
  }, [pool, owned])
  const cur = tree.find((c) => c.code === country) ?? tree[0]
  const needle = find.trim().toLowerCase()
  const shown = owned.filter((o) => countryOf(pool, o) === cur.code && (!region || o.card.region === region) && (!tier || o.card.tier === tier)
    && (!needle || o.card.label.toLowerCase().includes(needle)))
  const pages = Math.max(1, Math.ceil(shown.length / 12))
  const onPage = shown.slice(page * 12, page * 12 + 12)
  const left = onPage.slice(0, 6), right = onPage.slice(6, 12)
  const fmt = (v: number) => v.toLocaleString('en-US')
  // Scroll view: one group per region, in the contents panel's order
  const groups = useMemo(() => {
    const by = new Map<string, OwnedCard[]>()
    for (const o of shown) { const g = by.get(o.card.region); if (g) g.push(o); else by.set(o.card.region, [o]) }
    return cur.regions.filter((r) => by.has(r.code)).map((r) => ({ ...r, cards: by.get(r.code)! }))
  }, [shown, cur])

  // Any filter or page change: the current cards slide out quickly, then the new ones are dealt
  const change = contextSafe((apply: () => void, dir = 1) => {
    const cards = box.current!.querySelectorAll('.deal')
    if (REDUCE || !cards.length) { apply(); return }
    gsap.to(cards, { x: -30 * dir, autoAlpha: 0, duration: 0.18, ease: EASE_OUT, stagger: 0.008, onComplete: apply })
  })
  const firstDeal = useRef(true)
  useGSAP(() => {
    if (firstDeal.current) { firstDeal.current = false; return } // the first deal is part of the open animation
    box.current!.querySelector('.a-scroll')?.scrollTo({ top: 0 })
    const tl = gsap.timeline()
    dealCards(tl, box.current!.querySelectorAll('.deal'), 0)
  }, { scope: box, dependencies: [country, region, tier, page, view, size] })
  // A country opening: its regions unroll and run down one by one
  useGSAP(() => {
    if (!expanded || REDUCE) return
    const list = box.current!.querySelector(`[data-regions="${expanded}"]`)
    if (!list) return
    gsap.from(list, { height: 0, duration: 0.35, ease: 'power2.out', clearProps: 'height' })
    gsap.from(list.children, { x: -10, autoAlpha: 0, duration: 0.3, stagger: 0.03, ease: EASE_IN, delay: 0.05 })
  }, { scope: box, dependencies: [expanded] })
  // The view switch's gold thumb slides to the chosen side
  useGSAP(() => {
    const thumb = box.current!.querySelector('.a-seg-thumb'), on = box.current!.querySelector('.a-seg button.on') as HTMLElement | null
    if (thumb && on) gsap.to(thumb, { x: on.offsetLeft - 4, width: on.offsetWidth, duration: REDUCE ? 0 : 0.35, ease: 'back.out(1.6)' })
  }, { scope: box, dependencies: [view] })

  const slot = (o: OwnedCard | undefined, i: number) => o ? (
    <div key={o.key} className="a-slot deal lift"><CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} size="sm" /></div>
  ) : (
    <div key={`e${i}`} className="a-slot a-empty deal"><span>No. {String(40 + i).padStart(3, '0')}</span><small>Not found yet</small></div>
  )
  const pickCountry = (code: string) => {
    setExpanded(expanded === code ? null : code)
    if (code !== country) change(() => { setCountry(code); setRegion(null); setPage(0) })
  }
  let dealt = 0 // in the scroll view only the first screenful is dealt; the rest is already in place below
  return (
    <div ref={box}>
      <div className="a-scrim scrim" onClick={onClose} />
      <section className="a-album a-album2" role="dialog" aria-modal="true" aria-label="Your atlas">
        <aside className="a-contents">
          <h2 className="row-in">Your Atlas</h2>
          <p className="a-contents-sub row-in">{fmt(total(owned))} of 86,371 places</p>
          <label className="a-find row-in"><Icon i="search" /><input placeholder="Find a country or region" /></label>
          <div className="a-tree">
            <button className="a-row a-row-all row-in"><span>All places</span><b>{fmt(total(owned))}</b></button>
            {tree.slice(0, 9).map((c) => (
              <div key={c.code} className={`row-in ${c.code === expanded ? 'a-open-country' : ''}`}>
                <button className="a-row a-row-country" onClick={() => pickCountry(c.code)} aria-expanded={c.code === expanded}>
                  <Icon i="chev" className={`a-caret ${c.code === expanded ? 'down' : ''}`} />
                  <span>{c.name}</span><b>{fmt(c.found)}<small>/{fmt(c.total)}</small></b>
                </button>
                {c.code === expanded ? (
                  <div className="a-regions" data-regions={c.code}>
                    <button className={`a-row a-row-region ${c.code === country && !region ? 'on' : ''}`} onClick={() => change(() => { setCountry(c.code); setRegion(null); setPage(0) })}>
                      <span>All of {c.name}</span><b>{fmt(c.found)}</b>
                    </button>
                    {c.regions.slice(0, 9).map((r) => (
                      <button key={r.code} className={`a-row a-row-region ${r.found ? '' : 'none'} ${region === r.code ? 'on' : ''}`}
                        onClick={() => change(() => { setCountry(c.code); setRegion(r.code); setPage(0) })}>
                        <span>{r.name}</span><b>{r.found}<small>/{fmt(r.total)}</small></b>
                      </button>
                    ))}
                    {c.regions.length > 9 ? <button className="a-row a-more">{c.regions.length - 9} more</button> : null}
                  </div>
                ) : null}
              </div>
            ))}
            <button className="a-row a-more row-in">{tree.length - 9} more countries</button>
          </div>
        </aside>
        <div className="a-book">
          <header className="a-album-head">
            <nav className="a-crumbs"><span>All places</span><Icon i="chev" /><b key={cur.code} className="swap">{cur.name}</b>
              {region ? <><Icon i="chev" /><b key={region} className="swap">{pool.regions[region]?.name}</b></> : null}</nav>
            <button className="a-mapbtn press" onClick={() => { onClose(); const c = owned.find((o) => countryOf(pool, o) === cur.code && (!region || o.card.region === region)); if (c) camera({ center: [c.card.lon, c.card.lat], zoom: region ? 5 : 3.2, duration: 1600 }) }}>
              <Icon i="pin" />Show on map
            </button>
            <div className="a-chips">
              {[null, ...TIERS].map((t) => (
                <button key={t ?? 'all'} className={`press ${tier === t ? 'on' : ''}`} onClick={() => tier !== t && change(() => { setTier(t); setPage(0) })}>{t ?? 'All'}</button>
              ))}
            </div>
          </header>
          <div className="a-tools2">
            <label className="a-find a-find-cards"><Icon i="search" /><input value={find} onChange={(e) => { setFind(e.target.value); setPage(0) }} placeholder={`Search ${fmt(shown.length)} places in ${region ? pool.regions[region]?.name : cur.name}`} /></label>
            <div className="a-seg" role="tablist" aria-label="View">
              <span className="a-seg-thumb" />
              {(['scroll', 'pages'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => view !== v && change(() => setView(v))}>
                  {v === 'scroll' ? <><Icon i="list" />Scroll</> : <><Icon i="book" />Pages</>}
                </button>
              ))}
            </div>
            {view === 'scroll' ? (
              <div className="a-sizes" aria-label="Card size">
                {(['S', 'M', 'L'] as const).map((z) => <button key={z} className={`press ${size === z ? 'on' : ''}`} onClick={() => size !== z && change(() => setSize(z))} aria-label={`Card size ${z}`}><i className={`a-size-${z}`} /></button>)}
              </div>
            ) : null}
          </div>
          {view === 'scroll' ? (
            <div className={`a-scroll a-scroll-${size}`}>
              {groups.length ? groups.map((g) => (
                <section key={g.code} className="a-group">
                  <h3><span>{g.name}</span><b>{g.cards.length}</b><small>of {fmt(g.total)} found</small><i style={{ width: `${Math.max(1.5, (g.cards.length / g.total) * 100)}%` }} /></h3>
                  <div className="a-grid">
                    {g.cards.map((o) => (
                      <div key={o.key} className={`a-cell lift ${dealt++ < 24 ? 'deal' : ''}`}><CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} size="sm" /></div>
                    ))}
                  </div>
                </section>
              )) : <p className="a-none">No places match.</p>}
            </div>
          ) : (
            <>
              <div className="a-spread">
                <div className="a-page">{[...left.map(slot), ...Array.from({ length: 6 - left.length }, (_, i) => slot(undefined, i + 7))]}</div>
                <div className="a-spine" />
                <div className="a-page">{[...right.map(slot), ...Array.from({ length: 6 - right.length }, (_, i) => slot(undefined, i + 1))]}</div>
              </div>
              <footer className="a-album-foot">
                <button className="press" disabled={page === 0} onClick={() => change(() => setPage(page - 1), -1)}>‹</button>
                <span>Pages {page * 2 + 1}-{page * 2 + 2} of {pages * 2}</span>
                <button className="press" disabled={page >= pages - 1} onClick={() => change(() => setPage(page + 1))}>›</button>
              </footer>
            </>
          )}
        </div>
        <button className="a-round a-close press" aria-label="Close" onClick={onClose}><Icon i="close" /></button>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- B: Night globe (glass over a dark planet)

function Night({ pool, owned }: P) {
  const root = useRef<HTMLDivElement>(null)
  const n = total(owned)
  const stars = useMemo(() => starShadows(260), [])
  const W = window.innerWidth, H = window.innerHeight
  const zoomFor = (open: boolean) => wholeGlobeZoom(open ? W * 0.54 : W, H, open ? 0.8 : 0.86)
  // Opening the sheet slides the globe left (camera padding) so it stays in view beside the sheet
  const coll = useCollection(root, '.b-sheet', { xPercent: 12 }, (open) =>
    camera({ padding: { top: 0, bottom: 0, left: 0, right: open ? W * 0.46 : 0 }, zoom: zoomFor(open), duration: 800 }))
  useGSAP(() => { if (!START_OPEN) enterHome(root.current!) }, { scope: root })
  useEffect(() => { if (START_OPEN) MAP?.once('load', () => MAP?.jumpTo({ padding: { top: 0, bottom: 0, left: 0, right: W * 0.46 }, zoom: zoomFor(true) })) }, [])
  return (
    <div className="dir-b" ref={root}>
      <div className="b-stars" style={{ boxShadow: stars }} />
      <MapBg cam={{ lng: -96, lat: 30, zoom: zoomFor(false), pitch: 0, bearing: 0 }} flyFrom={{ lng: -40, zoom: zoomFor(false) - 0.4 }} className="b-map" pinCls="b-pin" owned={owned} />
      <nav className="b-rail" aria-label="Main" data-in="left">
        <LogoMark className="b-logo" />
        <button className={coll.open ? '' : 'on'} onClick={coll.hide} aria-label="Globe"><Icon i="globe" /><span>Globe</span></button>
        <button className={coll.open ? 'on' : ''} onClick={coll.show} aria-label="Collection"><Icon i="cards" /><span>Cards</span></button>
        <button aria-label="Packs"><Icon i="pack" /><span>Packs</span><em>3</em></button>
        <div className="b-rail-end">
          <button aria-label="Effects"><Icon i="spark" /></button>
          <button aria-label="Sound"><Icon i="sound" /></button>
        </div>
      </nav>
      <div className={`b-home ${coll.open ? 'away' : ''}`}>
        <div className="b-stats glass" data-in="top">
          <div><b>{n}</b><span>places</span></div>
          <div><b>{countryCounts(pool, owned).length}</b><span>countries</span></div>
          <div><b>{tierCounts(owned).Mythic}</b><span>Mythic</span></div>
          <div className="b-timer"><Icon i="clock" /><b>1:42:10</b><span>next pack</span></div>
        </div>
        <div className="b-tray" data-in="bottom">
          <div className="b-fan">
            <MiniPack art={4} fan={-1} spread={64} rot={14} />
            <MiniPack art={2} fan={1} spread={64} rot={14} />
            <MiniPack art={0} fan={0} />
          </div>
          <div className="b-actions">
            <button className="b-open press shine">Open a pack <small>3 ready</small></button>
            <button className="b-ghost press"><Icon i="pin" />Local pack</button>
          </div>
        </div>
        <div className="b-latest glass lift" data-in="right">
          <Thumb card={owned[0].card} className="b-latest-card" />
          <div><small>Latest find</small><b>{owned[0].card.label}</b><span style={{ color: TIER_COLOR[owned[0].card.tier] }}>{owned[0].card.tier}</span></div>
        </div>
      </div>
      {coll.open ? (
        <div>
          <div className="scrim b-scrim" />
          <section className="b-sheet glass" role="dialog" aria-modal="true" aria-label="Collection">
            <header className="row-in">
              <div><h2>Collection</h2><p><b>{n}</b> of 86,371 places</p></div>
              <button className="b-x press" aria-label="Close" onClick={coll.hide}><Icon i="close" /></button>
            </header>
            <div className="b-filters">
              <label className="b-search row-in"><Icon i="search" /><input placeholder="Search your places" /></label>
              <div className="b-chips">
                {TIERS.map((t) => <button key={t} className="press row-in" style={{ '--c': TIER_COLOR[t] } as CSSProperties}><i />{t} <b>{tierCounts(owned)[t]}</b></button>)}
              </div>
            </div>
            <div className="b-grid">
              {owned.slice(0, 12).map((o, i) => (
                <div key={o.key} className={`b-cell deal lift ${i === 0 ? 'sel' : ''}`}><CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} size="sm" /></div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- C: Expedition (bright map, solid game HUD)

function Expedition({ pool, owned }: P) {
  const root = useRef<HTMLDivElement>(null)
  const n = total(owned)
  const countries = countryCounts(pool, owned)
  const latest = [...owned].sort((x, y) => y.at - x.at).slice(0, 3)
  const coll = useCollection(root, '.c-modal', { y: 30, scale: 0.97 })
  useGSAP(() => { if (!START_OPEN) enterHome(root.current!) }, { scope: root })
  return (
    <div className={`dir-c ${coll.open ? 'c-open' : ''}`} ref={root}>
      <MapBg cam={{ lng: -97, lat: 38, zoom: 3.75, pitch: 18, bearing: -4 }} flyFrom={{ zoom: 2.6, pitch: 0, bearing: 10 }} className="c-map" pinCls="c-pin" owned={owned} />
      <header className="c-player" data-in="left">
        <div className="c-brand"><LogoMark className="c-logo" /><h1>Pull the Planet</h1></div>
        <div className="c-level"><b>{n}</b> places<span>·</span><b>{countries.length}</b> countries</div>
        <ul className="c-countries">
          {countries.slice(0, 3).map(([c, k]) => (
            <li key={c}><span>{c}</span><i><em style={{ width: `${Math.min(100, k * 5)}%` }} /></i><b>{k}</b></li>
          ))}
        </ul>
      </header>
      <div className="c-tools" data-in="top">
        <button className="press"><Icon i="spark" />Full</button>
        <button className="press" aria-label="Sound"><Icon i="sound" /></button>
        <button className="c-coll-btn press" onClick={coll.open ? coll.hide : coll.show}><Icon i="cards" />Collection</button>
      </div>
      <div className={`c-home ${coll.open ? 'away' : ''}`}>
        <aside className="c-latest" data-in="right">
          <h3>Latest finds</h3>
          {latest.map((o) => (
            <div key={o.key} className="c-latest-row">
              <Thumb card={o.card} className="c-latest-card" />
              <div><b>{o.card.label}</b><span style={{ color: TIER_COLOR[o.card.tier] }}><RaritySymbol tier={o.card.tier} className="c-sym" />{o.card.tier}</span></div>
            </div>
          ))}
        </aside>
        <div className="c-pack" data-in="bottom">
          <div className="c-pack-one"><MiniPack art={0} fan={0} /></div>
          <button className="c-open press shine">Open a pack</button>
          <p><b>3</b> ready · next in 1:42:10</p>
        </div>
        <button className="c-local press" data-in="left"><span className="c-stamp">Near you</span><span><b>Today's local pack</b><small>Pick where you are</small></span></button>
      </div>
      {coll.open ? <CollectionC pool={pool} owned={owned} onClose={coll.hide} /> : null}
    </div>
  )
}

function CollectionC({ pool, owned, onClose }: P & { onClose: () => void }) {
  const counts = tierCounts(owned)
  const countries = countryCounts(pool, owned)
  return (
    <div>
      <div className="scrim c-scrim" onClick={onClose} />
      <section className="c-modal" role="dialog" aria-modal="true" aria-label="Collection">
        <aside className="c-side">
          <h2 className="row-in">Collection</h2>
          <p className="c-of row-in"><b>{total(owned)}</b> of 86,371</p>
          <h4 className="row-in">Rarity</h4>
          <ul>{TIERS.map((t) => <li key={t} className="row-in" style={{ '--c': TIER_COLOR[t] } as CSSProperties}><i />{t}<b>{counts[t]}</b></li>)}</ul>
          <h4 className="row-in">Countries</h4>
          <ul>{countries.slice(0, 6).map(([c, k]) => <li key={c} className="row-in">{c}<b>{k}</b></li>)}</ul>
          <h4 className="row-in">Version</h4>
          <ul><li className="row-in">Foil<b>{owned.filter((o) => o.foil).length}</b></li><li className="row-in">Local<b>0</b></li></ul>
        </aside>
        <div className="c-main">
          <header>
            <label className="c-search"><Icon i="search" /><input placeholder="Search your places" /></label>
            <div className="c-sort">Rarest first <Icon i="chev" /></div>
            <button className="c-x press" aria-label="Close" onClick={onClose}><Icon i="close" /></button>
          </header>
          <div className="c-grid">
            {owned.slice(0, 18).map((o) => <div key={o.key} className="deal lift"><CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} size="sm" /></div>)}
          </div>
        </div>
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
