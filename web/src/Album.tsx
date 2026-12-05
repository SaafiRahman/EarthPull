// The Atlas: the collection. A full page beside the side rail since the full redesign (2026-12-03, design canvas
// "Atlas"; the globe is hidden under it). Before that, a window over the map (stage 4 of the map-first redesign). A contents panel on the left lists every country, each opening into its regions with found / total
// (developer, 2026-11-28: there are too many countries and regions for tabs). Two views (developer, 2026-11-28: "it
// only shows 12 cards on the page at a time... maybe have a scrollable thing"): Scroll, one long sheet grouped by
// region with three card sizes, and Pages, the album spread of 12. "Show on map" closes the album and flies there.
// Motion (web-animation-skills): GSAP, transform and opacity only; the window arrives, the contents rows run down and
// the cards are dealt; filters slide the old cards out and deal the new ones; reduced motion swaps moves for fades.
// Scale: a card face is only drawn once its cell comes near the screen, so 1,500 places open as fast as 30.
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CardFace, fmtInt, type Stamp } from './Card'
import { CardModal } from './CardModal'
import { ownedCards, type OwnedCard } from './Collection'
import { LIMITED, TIERS, VARIANTS, VARIANT_LABEL, quickPrice, variantRank, type Pool, type Tier, type Variant } from './data'
import { Cost, TwoStep, StarIcon } from './Market'
import { useMarket } from './marketData'
import { discovered, stampOf, type GameState } from './game'
import { fitTo } from './WorldMap'
import { Glossary } from './Glossary'
import './pages.css'

gsap.registerPlugin(useGSAP)

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE_IN = 'power3.out'
const DEAL_MAX = 24 // only the first screenful is dealt; cards further down are already in place
const EVERY_STEP = 480 // All cards: drawn in steps as you scroll (2026-12-05: all 86,000 at once would stall the page)
const DRAW_PER_FRAME = 6 // card faces drawn per frame (see `want`)
const fmt = fmtInt

const I = {
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>,
  chev: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>,
}
const Icon = ({ i, className = '' }: { i: keyof typeof I; className?: string }) => <span className={`ico ${className}`} aria-hidden>{I[i]}</span>

interface RegionRow { code: string; name: string; total: number; found: number }
interface CountryRow { code: string; name: string; total: number; found: number; regions: RegionRow[] }
type Sort = 'rarity' | 'new' | 'name'

/** Countries and their regions with found / total, most found first. Found counts places, not copies or versions. */
function buildTree(pool: Pool, owned: OwnedCard[]): CountryRow[] {
  const totals = new Map<string, number>(), found = new Map<string, Set<string>>()
  for (const c of pool.cards) totals.set(c.region, (totals.get(c.region) ?? 0) + 1)
  for (const o of owned) { const s = found.get(o.card.region) ?? new Set(); s.add(o.card.id); found.set(o.card.region, s) }
  const by = new Map<string, CountryRow>()
  for (const [code, t] of totals) {
    const cc = pool.regions[code]?.country ?? code.slice(0, 2)
    let e = by.get(cc)
    if (!e) { e = { code: cc, name: pool.countries[cc] ?? cc, total: 0, found: 0, regions: [] }; by.set(cc, e) }
    const f = found.get(code)?.size ?? 0
    e.total += t; e.found += f
    e.regions.push({ code, name: pool.regions[code]?.name ?? code, total: t, found: f })
  }
  const list = [...by.values()].sort((x, y) => y.found - x.found || x.name.localeCompare(y.name))
  list.forEach((c) => c.regions.sort((x, y) => y.found - x.found || x.name.localeCompare(y.name)))
  return list
}

export function Album({ pool, state, onClose, stamps }: { pool: Pool; state: GameState; onClose: () => void; /** the Stamps chip, top right */ stamps?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // What you hold, plus places you discovered and sold since (developer, 2026-12-03: "as long as it's been discovered"),
  // shown faded with "Sold"
  const owned = useMemo(() => {
    const held = ownedCards(pool, state), have = new Set(held.map((o) => o.card.id))
    const gone: OwnedCard[] = [...discovered(state)].filter((id) => !have.has(id)).flatMap((id) => {
      const card = pool.byId.get(id)
      return card ? [{ key: `gone:${id}`, card, serial: null, copies: 0, at: 0, hometown: false, foil: false, each: [], gone: true }] : []
    })
    return [...held, ...gone]
  }, [pool, state])
  // All cards (developer, 2026-12-05: "glossary where you can check out every card in the game"; first called Every
  // card, renamed Owned / All cards): the places you never found join the list, greyed out; tapping one opens the side
  // panel (Glossary.tsx) to request or buy it
  const [every, setEvery] = useState(false)
  const all = useMemo(() => {
    if (!every) return owned
    const had = new Set(owned.map((o) => o.card.id))
    const missing: OwnedCard[] = pool.cards.filter((c) => !had.has(c.id)).map((card) => ({ key: `all:${card.id}`, card, serial: null, copies: 0, at: 0, hometown: false, foil: false, each: [], missing: true }))
    return [...owned, ...missing]
  }, [every, owned, pool])
  const [glossed, setGlossed] = useState<OwnedCard | null>(null)
  const tree = useMemo(() => buildTree(pool, owned), [pool, owned])
  const places = useMemo(() => new Set(owned.map((o) => o.card.id)).size, [owned])

  const [country, setCountry] = useState<string | null>(null) // null: all places
  const [region, setRegion] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [allCountries, setAllCountries] = useState(false)
  const [allRegions, setAllRegions] = useState<string | null>(null)
  const [where, setWhere] = useState('') // contents search: countries and regions
  const [tiers, setTiers] = useState<Tier[]>([]) // rarities shown; none picked = all (multi-select, 2026-12-03)
  // Variants shown (any of them; none = all), and Local / Starred on top: they combine, e.g. Local + Gold (developer, 2026-12-03)
  const [variants, setVariants] = useState<(Variant | 'plain')[]>([])
  const [localOnly, setLocalOnly] = useState(false)
  const [starredOnly, setStarredOnly] = useState(false)
  const [sort, setSort] = useState<Sort>('rarity')
  const [find, setFind] = useState('') // card search
  const [size, setSize] = useState<'S' | 'M' | 'L'>(() => (localStorage.getItem('ptp-album-size') as 'S' | 'M' | 'L') || 'M')
  const [open, setOpen] = useState<OwnedCard | null>(null)
  // Sold places are hidden unless asked for (developer, 2026-12-03: "sold items should be hidden by default")
  const [ownedOnly, setOwnedOnly] = useState(true)
  // Select cards to quick sell in one go (developer, 2026-12-03). Picking an entry sells its copies that can go: not
  // starred, not listed, not a limited run.
  const market = useMarket()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [sellMsg, setSellMsg] = useState('')
  const sellOf = useCallback((o: OwnedCard) => {
    const price = quickPrice(o.card.tier, o.foil, o.variant)
    return price == null || o.gone ? [] : o.each.filter((c) => !c.listing && !c.fav).map((c) => ({ pullId: c.pullId, price }))
  }, [])
  // Phones (phone pass, 2026-11-29): the contents list folds away behind a Places button
  const [whereOpen, setWhereOpen] = useState(false)
  // Scroll only: the Pages view from the old book design was removed (developer, 2026-12-03)
  useEffect(() => { localStorage.setItem('ptp-album-size', size) }, [size])

  const { contextSafe } = useGSAP({ scope: box })
  const [regionOrder, regionRows] = useMemo(() => {
    const order = new Map<string, number>(), rows = new Map<string, RegionRow>(); let i = 0
    for (const c of tree) for (const r of c.regions) { order.set(r.code, i++); rows.set(r.code, r) }
    return [order, rows] as const
  }, [tree])
  const cur = country ? tree.find((c) => c.code === country) : undefined
  const needle = find.trim().toLowerCase()
  const matched = useMemo(() => all
    .filter((o) => (!country || (pool.regions[o.card.region]?.country ?? o.card.region.slice(0, 2)) === country) && (!region || o.card.region === region)
      && (!tiers.length || tiers.includes(o.card.tier)) && (!variants.length || variants.includes(o.variant ?? (o.foil ? 'foil' : 'plain'))) && (!localOnly || !!o.local) && (!starredOnly || o.each.some((c) => c.fav)) && (!needle || o.card.label.toLowerCase().includes(needle)) && (every || !ownedOnly || !o.gone))
    .sort((a, b) => sort === 'name' ? a.card.label.localeCompare(b.card.label)
      : sort === 'new' ? b.at - a.at
        : TIERS.indexOf(b.card.tier) - TIERS.indexOf(a.card.tier) || variantRank(b.foil ? 'foil' : b.variant) - variantRank(a.foil ? 'foil' : a.variant) || b.at - a.at || a.card.num - b.card.num),
  [all, pool, country, region, tiers, variants, localOnly, starredOnly, needle, sort, ownedOnly, every])
  // All cards is every place (86,000+): in region order, so the next step only ever adds cards at the bottom, and
  // drawn EVERY_STEP more at a time as you near the end (the sentinel below)
  const [limit, setLimit] = useState(EVERY_STEP)
  useEffect(() => setLimit(EVERY_STEP), [every, country, region, tiers, variants, localOnly, starredOnly, needle, sort])
  const ordered = useMemo(() => every ? [...matched].sort((a, b) => (regionOrder.get(a.card.region) ?? 0) - (regionOrder.get(b.card.region) ?? 0)) : matched, [every, matched, regionOrder])
  const shown = useMemo(() => (every ? ordered.slice(0, limit) : ordered), [every, ordered, limit])
  const sentinel = useRef<HTMLDivElement>(null)
  const more = every && shown.length < ordered.length
  useEffect(() => {
    const el = sentinel.current, root = scroller.current
    if (!more || !el || !root) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setLimit((l) => l + EVERY_STEP) }, { root, rootMargin: '1600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, shown.length])
  // Scroll view: one group per region, in the contents panel's order
  const groups = useMemo(() => {
    const by = new Map<string, OwnedCard[]>()
    for (const o of shown) { const g = by.get(o.card.region); if (g) g.push(o); else by.set(o.card.region, [o]) }
    return [...by.entries()].sort((a, b) => (regionOrder.get(a[0]) ?? 0) - (regionOrder.get(b[0]) ?? 0)).map(([code, cards]) => {
      const row = regionRows.get(code)
      return { code, name: pool.regions[code]?.name ?? code, country: country ? '' : pool.countries[pool.regions[code]?.country ?? ''] ?? '', found: row?.found ?? 0, total: row?.total ?? 0, cards }
    })
  }, [shown, regionOrder, regionRows, pool, country])

  // Cards are drawn once their cell nears the screen, and stay drawn. They are drawn a few per frame, not all at once:
  // a card face is detailed (charts, foils, photo), and drawing 30-40 of them in one frame stalled opening the album
  // for ~0.6 s (2026-12-02). Until drawn, a cell shows a plain placeholder, and the deal hides the swap.
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const seenNow = useRef(seen) // the drawn cards, for the observer below (only cards not yet drawn are watched)
  seenNow.current = seen
  const queue = useRef<{ keys: string[]; queued: Set<string>; raf: number }>({ keys: [], queued: new Set(), raf: 0 })
  // Newest requests go first (what you are looking at now), and a new view or filter drops requests nobody waits for
  const want = useCallback((keys: string[], reset = false) => {
    const q = queue.current
    if (reset) { q.keys = []; q.queued.clear() }
    const fresh = keys.filter((k) => !q.queued.has(k))
    fresh.forEach((k) => q.queued.add(k))
    q.keys.unshift(...fresh)
    if (q.raf || !q.keys.length) return
    const step = () => {
      const batch = q.keys.splice(0, DRAW_PER_FRAME)
      batch.forEach((k) => q.queued.delete(k))
      setSeen((s) => { if (batch.every((k) => s.has(k))) return s; const n = new Set(s); batch.forEach((k) => n.add(k)); return n })
      q.raf = q.keys.length ? requestAnimationFrame(step) : 0
    }
    q.raf = requestAnimationFrame(step)
  }, [])
  useEffect(() => () => cancelAnimationFrame(queue.current.raf), [])
  useEffect(() => {
    const root = scroller.current
    if (!root) return
    want([], true)
    const io = new IntersectionObserver((es) => {
      const keys: string[] = []
      for (const e of es) if (e.isIntersecting) { keys.push((e.target as HTMLElement).dataset.k!); io.unobserve(e.target) }
      want(keys)
    }, { root, rootMargin: '600px 0px' })
    root.querySelectorAll<HTMLElement>('.at-cell[data-k]').forEach((el) => { if (!seenNow.current.has(el.dataset.k!)) io.observe(el) })
    return () => io.disconnect()
  }, [groups, size, want])

  // Open: the page fades up, the contents rows run down and the first cards are dealt
  useGSAP(() => {
    const root = box.current!
    gsap.from(root.querySelector('.at-main'), REDUCE ? { autoAlpha: 0, duration: 0.15 } : { y: 10, autoAlpha: 0, duration: 0.4, ease: EASE_IN })
    runIn(root.querySelectorAll('.row-in'), { x: -14, duration: 400, stagger: 20, at: 100 })
    deal(onScreen(root), 150)
  }, { scope: box })

  const close = onClose
  // Escape goes back to the map, but not while a card is open on top (that closes first)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [close])

  // Any filter or page change: the current cards slide out quickly, then the new ones are dealt
  const change = contextSafe((apply: () => void, dir = 1) => {
    const cards = onScreen(box.current!)
    if (REDUCE || !cards.length) { apply(); return }
    // The change must happen even if this exit is cut short (cancelled by another change, or a slow frame)
    let done = false
    const go = () => { if (!done) { done = true; apply() } }
    stopMotion(box.current!)
    const out = cards.map((el, i) => motion(el, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-30 * dir}px)`, opacity: 0 }],
      { duration: 160, delay: i * 6, easing: 'cubic-bezier(.55,0,1,.45)', fill: 'forwards' }))
    out[out.length - 1].finished.then(go, go)
    setTimeout(go, 450)
  })
  const first = useRef(true)
  useGSAP(() => {
    if (first.current) { first.current = false; return } // the first deal is part of the open animation
    scroller.current?.scrollTo({ top: 0 })
    stopMotion(box.current!) // the exit's hidden end state, on every card React kept (dealt again or not)
    deal(onScreen(box.current!), 0)
  }, { scope: box, dependencies: [country, region, tiers, variants, localOnly, starredOnly, sort, size, ownedOnly, every] })
  // A country opening: its regions unroll and run down one by one
  useGSAP(() => {
    if (!expanded || REDUCE) return
    const list = box.current!.querySelector(`[data-regions="${expanded}"]`)
    if (!list) return
    gsap.from(list, { height: 0, duration: 0.35, ease: 'power2.out', clearProps: 'height' })
    runIn(list.children, { x: -10, duration: 300, stagger: 25, at: 50 })
  }, { scope: box, dependencies: [expanded] })
  const pick = (c: string | null, r: string | null) => {
    if (r || !c) setWhereOpen(false) // a region, or All places, closes the phone list; a country opens to its regions
    if (c === country && r === region) return
    change(() => { setCountry(c); setRegion(r) })
  }
  const toggleCountry = (code: string) => {
    setExpanded(expanded === code ? null : code)
    if (code !== country || region) pick(code, null)
  }
  const showOnMap = () => {
    const pts = shown.map((o) => [o.card.lon, o.card.lat] as [number, number])
    close()
    setTimeout(() => fitTo(pts, 8, { trim: 0.1 }), 60) // once the globe is back; the farthest 10% left out
  }

  // Contents search: countries whose name matches, or that have a region that matches (then only those regions show)
  const w = where.trim().toLowerCase()
  const treeShown = w
    ? tree.map((c) => c.name.toLowerCase().includes(w) ? c : { ...c, regions: c.regions.filter((r) => r.name.toLowerCase().includes(w)) })
      .filter((c) => c.name.toLowerCase().includes(w) || c.regions.length)
    : allCountries ? tree : tree.filter((c, i) => c.found > 0 || i < 8)
  const hiddenCountries = tree.length - treeShown.length
  const scope = region ? pool.regions[region]?.name ?? region : cur?.name ?? 'all places'

  let dealt = 0
  const togglePick = useCallback((o: OwnedCard) => {
    if (!sellOf(o).length) return
    setPicked((s) => { const n = new Set(s); if (n.has(o.key)) n.delete(o.key); else n.add(o.key); return n })
  }, [sellOf])
  const selling = shown.filter((o) => picked.has(o.key)).flatMap(sellOf)
  // Select all never takes a limited run (Gold, Glitched, Starlight); they can still be picked one by one (2026-12-05)
  const pickable = shown.filter((o) => sellOf(o).length && !(o.variant && LIMITED[o.variant]))
  const allPicked = pickable.length > 0 && pickable.every((o) => picked.has(o.key))
  const stopPicking = () => { setPicking(false); setPicked(new Set()) }
  const sellPicked = async () => {
    if (!market || !selling.length) return
    try {
      let got = 0
      for (let i = 0; i < selling.length; i += 100) got += await market.calls.quickSell(selling.slice(i, i + 100).map((x) => x.pullId))
      setSellMsg(`Sold ${selling.length} card${selling.length === 1 ? '' : 's'} for ${got.toLocaleString('en-US')} Stamps.`)
      setPicked(new Set())
    } catch (e) { setSellMsg((e as Error).message) }
  }
  useEffect(() => { if (!sellMsg) return; const t = setTimeout(() => setSellMsg(''), 5000); return () => clearTimeout(t) }, [sellMsg])
  const card = (o: OwnedCard, cls: string, lazy: boolean) => (
    <Cell key={o.key} pool={pool} o={o} cls={cls} lazy={lazy} drawn={seen.has(o.key)} deal={dealt++ < DEAL_MAX} stamp={stampOf(o, state)} yours={every && !o.missing && !o.gone}
      onOpen={picking ? togglePick : (x) => (x.missing || x.gone ? setGlossed(x) : setOpen(x))}
      pick={picking ? (!sellOf(o).length ? 'no' : picked.has(o.key) ? 'on' : 'off') : undefined} />
  )

  const bar = (found: number, total: number) => <i className="at-bar" style={{ '--f': `${Math.max(1.5, (found / Math.max(1, total)) * 100)}%` } as CSSProperties} />
  return (
    <div ref={box} className={`h-page at-page ${glossed ? 'has-gl' : ''}`} aria-label="Your atlas">
      <aside className={`at-contents ${whereOpen ? 'is-open' : ''}`}>
        <p className="at-label row-in">Contents</p>
        <label className="at-field row-in"><Icon i="search" /><input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Find a country or region" aria-label="Find a country or region" /></label>
        <div className="at-tree">
          <button className={`at-row at-country row-in ${!country ? 'on' : ''}`} onClick={() => { setExpanded(null); pick(null, null) }}>
            <span>All places</span><b>{fmt(places)} <small>of {fmt(pool.cards.length)}</small></b>{bar(places, pool.cards.length)}
          </button>
          {treeShown.map((c) => {
            const isOpen = !!w || c.code === expanded
            const regs = w || allRegions === c.code ? c.regions : c.regions.slice(0, 10)
            return (
              <div key={c.code} className="row-in">
                <button className={`at-row at-country ${c.found ? '' : 'none'} ${country === c.code && !region ? 'on' : ''}`} onClick={() => toggleCountry(c.code)} aria-expanded={isOpen}>
                  <span>{c.name}</span><b>{fmt(c.found)} <small>of {fmt(c.total)}</small></b>{bar(c.found, c.total)}
                </button>
                {isOpen ? (
                  <div className="at-regions" data-regions={c.code}>
                    {regs.map((r) => (
                      <button key={r.code} className={`at-row at-region ${r.found ? '' : 'none'} ${region === r.code ? 'on' : ''}`} onClick={() => pick(c.code, r.code)}>
                        <span>{r.name}</span><b>{fmt(r.found)} <small>of {fmt(r.total)}</small></b>
                      </button>
                    ))}
                    {regs.length < c.regions.length ? <button className="at-row at-more" onClick={() => setAllRegions(c.code)}>{c.regions.length - regs.length} more regions</button> : null}
                  </div>
                ) : null}
              </div>
            )
          })}
          {!w && hiddenCountries > 0 ? <button className="at-row at-more row-in" onClick={() => setAllCountries(true)}>{hiddenCountries} more countries</button> : null}
          {w && !treeShown.length ? <p className="at-none">Nothing called “{where}”.</p> : null}
        </div>
        <button className="at-where-done press" onClick={() => setWhereOpen(false)}>Show {fmt(shown.length)} places</button>
      </aside>

      <div className="at-main">
        {/* The top of the Atlas, redesigned (developer, 2026-12-03: "fully redesign the entire top of this page"): the title
            and progress with your Stamps; one toolbar (search, Rarity and Show menus, sort, view); then the filters in
            use as pills, and the selling tools. */}
        <header className="atb-head">
          <div className="atb-title">
            <div className="gl-titlerow"><h1>Atlas</h1>
              <div className="gl-seg" role="group" aria-label="Show">
                {([[false, 'Owned'], [true, 'All cards']] as const).map(([v, label]) => (
                  <button key={label} aria-pressed={every === v} className={`press ${every === v ? 'on' : ''}`} onClick={() => { if (every !== v) change(() => { setEvery(v); setPicking(false); setPicked(new Set()); if (!v) setGlossed(null) }) }}>{label}</button>
                ))}
              </div>
            </div>
            <p><b>{fmt(places)}</b> of {fmt(pool.cards.length)} places found{scope !== 'all places' ? <> · <b>{scope}</b></> : null}{every ? ' · grey ones you haven’t found yet' : ''}</p>
            <i className="atb-progress" aria-hidden><i style={{ width: `${Math.max(0.6, (places / pool.cards.length) * 100)}%` }} /></i>
          </div>
          {stamps}
        </header>

        <div className="atb-bar">
          <button className="at-where-btn press" onClick={() => setWhereOpen(true)} aria-label="Choose a country or region">
            <span>{scope === 'all places' ? 'All places' : scope}</span><Icon i="chev" />
          </button>
          <label className="at-field atb-find"><Icon i="search" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={every ? 'Search all places' : 'Search your places'} aria-label={every ? 'Search all places' : 'Search your places'} /></label>
          <Menu label="Rarity" count={tiers.length} items={TIERS.map((t) => ({ key: t, label: t, dot: <i className={`at-dot at-dot-${t.toLowerCase()}`} />, on: tiers.includes(t) }))}
            onToggle={(t) => change(() => { setTiers(tiers.includes(t as Tier) ? tiers.filter((x) => x !== t) : [...tiers, t as Tier]) })}
            onClear={tiers.length ? () => change(() => { setTiers([]) }) : undefined} />
          <Menu label="Variant" count={variants.length}
            items={[...VARIANTS.map((x) => ({ key: x.v, label: x.label, dot: <i className={`od-sw atb-sw od-sw-${x.v}`} />, on: variants.includes(x.v) })),
              { key: 'plain', label: 'Plain', dot: <i className="od-sw atb-sw od-sw-plain" />, on: variants.includes('plain') }]}
            onToggle={(k) => change(() => { const v = k as Variant | 'plain'; setVariants(variants.includes(v) ? variants.filter((x) => x !== v) : [...variants, v]) })}
            onClear={variants.length ? () => change(() => { setVariants([]) }) : undefined} />
          <Menu label="Show" count={+localOnly + +starredOnly + +!ownedOnly}
            items={[
              { key: 'local', label: 'Local only', dot: <i className="at-dot at-dot-local" />, on: localOnly },
              { key: 'starred', label: 'Starred only', dot: <i className="at-dot-star"><StarIcon on /></i>, on: starredOnly },
              { key: 'owned', label: 'Show sold places', dot: <i className="at-dot at-dot-owned" />, on: !ownedOnly },
            ]}
            onToggle={(k) => change(() => { if (k === 'local') setLocalOnly(!localOnly); else if (k === 'starred') setStarredOnly(!starredOnly); else setOwnedOnly(!ownedOnly) })}
            onClear={localOnly || starredOnly || !ownedOnly ? () => change(() => { setLocalOnly(false); setStarredOnly(false); setOwnedOnly(true) }) : undefined} />
          <select className="at-sort atb-sort" value={sort} onChange={(e) => { const v = e.target.value as Sort; change(() => setSort(v)) }} aria-label="Sort">
            <option value="rarity">Rarest first</option>
            <option value="new">Newest first</option>
            <option value="name">A to Z</option>
          </select>
          <div className="at-sizes atb-sizes" role="group" aria-label="Card size">
              {(['S', 'M', 'L'] as const).map((z) => <button key={z} aria-pressed={size === z} className={`press ${size === z ? 'on' : ''}`} onClick={() => size !== z && change(() => setSize(z))} aria-label={`Card size ${z}`}><i className={`at-size-${z}`} /></button>)}
            </div>
        </div>

        <div className="atb-sub">
          <div className="atb-pills">
            <span className="atb-count">{fmt(every ? ordered.length : shown.length)} shown</span>
            <button className="atb-maplink press" onClick={showOnMap} disabled={!shown.length}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" /></svg>Show on map</button>
            <i className="atb-div" aria-hidden />
            {tiers.map((t) => <button key={t} className="atb-pill press" onClick={() => change(() => { setTiers(tiers.filter((x) => x !== t)) })} aria-label={`Remove ${t}`}><i className={`at-dot at-dot-${t.toLowerCase()}`} />{t}<b aria-hidden>×</b></button>)}
            {variants.map((v) => <button key={v} className="atb-pill press" onClick={() => change(() => { setVariants(variants.filter((x) => x !== v)) })} aria-label={`Remove ${v === 'plain' ? 'Plain' : VARIANT_LABEL[v]}`}><i className={`od-sw atb-sw od-sw-${v}`} />{v === 'plain' ? 'Plain' : VARIANT_LABEL[v]}<b aria-hidden>×</b></button>)}
            {localOnly ? <button className="atb-pill press" onClick={() => change(() => { setLocalOnly(false) })} aria-label="Remove Local only"><i className="at-dot at-dot-local" />Local<b aria-hidden>×</b></button> : null}
            {starredOnly ? <button className="atb-pill press" onClick={() => change(() => { setStarredOnly(false) })} aria-label="Remove Starred only"><i className="at-dot-star"><StarIcon on /></i>Starred<b aria-hidden>×</b></button> : null}
            {!ownedOnly ? <button className="atb-pill press" onClick={() => change(() => { setOwnedOnly(true) })} aria-label="Hide sold places again"><i className="at-dot at-dot-owned" />Sold shown<b aria-hidden>×</b></button> : null}
            {tiers.length || variants.length || localOnly || starredOnly || !ownedOnly ? <button className="atb-clear" onClick={() => change(() => { setTiers([]); setVariants([]); setLocalOnly(false); setStarredOnly(false); setOwnedOnly(true) })}>Clear all</button> : null}
          </div>
          {market && !every ? (
            <div className="atb-sell">
              {stamps ? <SellDupes pool={pool} state={state} /> : null}
              {picking ? (
                <button className="atb-btn press" onClick={stopPicking}>Cancel</button>
              ) : (
                <>
                  <button className="atb-btn press" onClick={() => setPicking(true)}>Select</button>
                  <button className="atb-btn press" disabled={!pickable.length} onClick={() => { setPicking(true); setPicked(new Set(pickable.map((o) => o.key))) }}
                    title="Every card the filters show that can be quick sold">Select all {fmt(pickable.length)}</button>
                </>
              )}
            </div>
          ) : null}
        </div>

        {!owned.length && !every ? (
          <div className="at-scroll"><p className="at-none">Your atlas is empty. Open a pack to pull your first places.</p></div>
        ) : (
          <div ref={scroller} className={`at-scroll at-scroll-${size}`}>
            {groups.length ? groups.map((g) => (
              <section key={g.code} className="at-group">
                <h3><span>{g.name}{g.country ? <em>{g.country}</em> : null}</span><small>{fmt(g.found)} of {fmt(g.total)}</small></h3>
                <div className="at-grid">{g.cards.map((o) => card(o, 'at-cell', true))}</div>
              </section>
            )) : <p className="at-none">No places match.</p>}
            {more ? <div ref={sentinel} className="gl-sentinel" aria-hidden /> : null}
          </div>
        )}
        {picking || sellMsg ? (
          <div className="at-sel rise" role="region" aria-label="Quick sell selected cards">
            {sellMsg ? <span className="at-sel-msg" role="status">{sellMsg}</span> : (
              <>
                <span className="at-sel-n"><b>{picked.size}</b> selected{selling.length !== picked.size ? ` · ${selling.length} cards` : ''}</span>
                <button className="at-btn press" disabled={!pickable.length} onClick={() => setPicked(allPicked ? new Set() : new Set(pickable.map((o) => o.key)))}>{allPicked ? 'Clear' : `Select all ${fmt(pickable.length)}`}</button>
                <span className="at-sel-note">Starred, listed and limited cards are skipped.</span>
                <TwoStep className="at-sel-go press" danger disabled={!selling.length} confirm={`Tap again to sell ${selling.length}`}
                  label={<>Quick sell · <Cost n={selling.reduce((t, x) => t + x.price, 0)} /></>} onGo={sellPicked} />
              </>
            )}
          </div>
        ) : null}
      </div>
      {glossed ? <Glossary key={glossed.key} pool={pool} o={glossed} state={state} onClose={() => setGlossed(null)}
        onMap={() => { const at: [number, number] = [glossed.card.lon, glossed.card.lat]; close(); setTimeout(() => fitTo([at], 8), 60) }} /> : null}
      {open ? (
        <CardModal pool={pool} card={open.card} serial={open.serial} foil={open.foil} variant={open.variant} stamp={stampOf(open, state)} copies={open.copies} each={open.each} onClose={() => setOpen(null)}
          versions={versionsOf(owned, open)} start={open.key} stampFor={(o) => stampOf(o, state)}
          onMap={() => { const at: [number, number] = [open.card.lon, open.card.lat]; close(); setTimeout(() => fitTo([at], 8), 60) }} />
      ) : null}
    </div>
  )
}

/** One card in the album. Memoised (2026-12-02, the Atlas lagged): a cell re-renders only when its own card changes,
 *  not every time more cards scroll into view or a filter elsewhere changes. */
/** A toolbar menu of on/off choices (the Atlas's Rarity and Show filters). Closes on a click outside or Escape. */
function Menu({ label, count, items, onToggle, onClear }: {
  label: string; count: number; items: { key: string; label: string; dot: ReactNode; on: boolean; group?: string }[]
  onToggle: (key: string) => void; onClear?: () => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', away); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc) }
  }, [open])
  const groups = [...new Set(items.map((x) => x.group ?? ''))]
  return (
    <div className="atb-menu" ref={box}>
      <button className={`atb-btn atb-menu-btn press ${count ? 'is-set' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}{count ? <span className="atb-n">{count}</span> : null}
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <div className="atb-pop rise" role="menu">
          {groups.map((g) => (
            <div key={g} className="atb-pop-group">
              {g ? <span className="atb-pop-h">{g}</span> : null}
              {items.filter((x) => (x.group ?? '') === g).map((x) => (
                <button key={x.key} role="menuitemcheckbox" aria-checked={x.on} className={`atb-item ${x.on ? 'on' : ''}`} onClick={() => onToggle(x.key)}>
                  <span className="atb-box" aria-hidden>{x.on ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
                  {x.dot}{x.label}
                </button>
              ))}
            </div>
          ))}
          {onClear ? <button className="atb-pop-clear" onClick={() => { onClear(); setOpen(false) }}>Clear</button> : null}
        </div>
      ) : null}
    </div>
  )
}

const Cell = memo(function Cell({ pool, o, cls, lazy, drawn, deal, stamp, onOpen, pick, yours }: {
  pool: Pool; o: OwnedCard; cls: string; lazy: boolean; drawn: boolean; deal: boolean; stamp: Stamp | undefined; onOpen: (o: OwnedCard) => void
  /** Every card view: tag the ones you have */ yours?: boolean
  /** Selecting to quick sell: on, off, or no (can't be quick sold); undefined when not selecting */ pick?: 'on' | 'off' | 'no'
}) {
  return (
    <button data-k={lazy ? o.key : undefined} className={`${cls} lift ${deal ? 'deal' : ''} ${o.gone ? 'is-gone' : ''} ${o.missing ? 'is-missing' : ''} ${pick ? `pk-${pick}` : ''}`} onClick={() => onOpen(o)}
      aria-pressed={pick ? pick === 'on' : undefined}
      aria-label={`${o.card.label}, ${o.card.tier}${o.missing ? ', not found yet' : ''}${o.gone ? ', sold' : ''}${o.each.some((c) => c.fav) ? ', starred' : ''}${o.variant ? `, ${VARIANT_LABEL[o.variant]}` : ''}${o.foil ? ', foil' : ''}${o.copies > 1 ? `, ${o.copies} copies` : ''}`}>
      {drawn ? <CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} variant={o.variant} stamp={stamp} size="sm" /> : <i className="at-ph" />}
      {o.copies > 1 ? <span className="at-copies">×{o.copies}</span> : null}
      {o.gone ? <span className="at-gone">Sold</span> : null}
      {yours ? <span className="gl-yours">Yours</span> : null}
      {o.each.some((c) => c.fav) ? <span className="at-star" aria-label="Starred"><StarIcon on /></span> : null}
      {pick && pick !== 'no' ? <span className="at-check" aria-hidden>{pick === 'on' ? <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="square"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span> : null}
    </button>
  )
}, (a, b) => a.o === b.o && a.pick === b.pick && a.yours === b.yours && a.drawn === b.drawn && a.deal === b.deal && a.cls === b.cls && a.lazy === b.lazy && a.pool === b.pool
  && a.stamp?.kind === b.stamp?.kind && a.stamp?.place === b.stamp?.place && a.stamp?.date === b.stamp?.date)

// Card and row motion uses the browser's Web Animations API, not GSAP (2026-12-02, the Atlas lagged): GSAP reads each
// element's current transform before animating it, and with writes in between every read forced a full layout of the
// album (380 forced layouts in one profile, ~45 ms each). element.animate() reads nothing, and its transform and
// opacity run off the main thread. Only our own animations are tagged and stopped (cards also tilt).
// Kept in a list (root.getAnimations() would also walk every card's own CSS animations).
const running = new Set<Animation>()
function motion(el: Element, frames: Keyframe[], o: KeyframeAnimationOptions): Animation {
  const a = el.animate(frames, o)
  running.add(a)
  // a finished deal or slide-in has nothing left to undo; an exit keeps its hidden end state until stopped
  if (o.fill !== 'forwards') a.finished.then(() => running.delete(a), () => running.delete(a))
  return a
}
function stopMotion(root: Element) {
  for (const a of running) if (root.contains((a.effect as KeyframeEffect | null)?.target ?? null)) { a.cancel(); running.delete(a) }
}
/** Rows slide in from the left one after another (the contents list). */
function runIn(els: ArrayLike<Element>, o: { x: number; duration: number; stagger: number; at: number }) {
  Array.from(els).forEach((el, i) => motion(el, REDUCE ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateX(${o.x}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: REDUCE ? 150 : o.duration, delay: o.at + i * o.stagger, easing: 'cubic-bezier(.215,.61,.355,1)', fill: 'backwards' }))
}

/** Cards land one by one, as if dealt: from slightly below with a small tilt, settling with a soft overshoot. */
/** Every card on screen (and just below), top to bottom. The deal used to take the first DEAL_MAX cards, and with
 *  narrow cards the rest of the screen sat in place while those slid in (developer, 2026-12-05: "there's like 3 cards
 *  already spawned in at the bottom"). One layout read, before any animation starts. */
function onScreen(root: Element): Element[] {
  const bottom = innerHeight + 60
  const out: Element[] = []
  for (const el of root.querySelectorAll('.at-cell')) {
    const top = el.getBoundingClientRect().top
    if (top > bottom) break // cells come in document order
    out.push(el)
  }
  return out
}

function deal(cards: ArrayLike<Element>, at: number) {
  // The whole screen lands in under a second however many cards fit on it
  const step = Math.min(35, 700 / Math.max(1, cards.length))
  Array.from(cards).forEach((el, i) => {
    if (REDUCE) { motion(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: at, fill: 'backwards' }); return }
    const r = (Math.random() * 10 - 5).toFixed(1)
    motion(el, [{ transform: `translateY(26px) rotate(${r}deg) scale(.94)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 500, delay: at + i * step, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' })
  })
}

/** Real game: quick sell every extra copy (developer, 2026-12-03). Keeps one copy of each card in each version (plain,
 *  Foil, each variant, Local pull), the lowest number; never touches limited runs or listed cards. */
function SellDupes({ pool, state }: { pool: Pool; state: GameState }) {
  const m = useMarket()
  const [msg, setMsg] = useState('')
  const extra = useMemo(() => {
    const keep = new Set<string>(), out: { pullId: string; price: number }[] = []
    const sorted = [...state.owned].sort((a, b) => (a.serial ?? 0) - (b.serial ?? 0))
    for (const o of sorted) {
      const card = pool.byId.get(o.id)
      const key = `${o.id}|${o.foil ? 'foil' : ''}|${o.variant ?? ''}|${o.local ?? ''}|${o.hometown ? 'h' : ''}`
      if (!keep.has(key)) { keep.add(key); continue }
      const price = card ? quickPrice(card.tier, o.foil, o.variant) : null
      if (o.pullId && !o.listing && !o.fav && price != null) out.push({ pullId: o.pullId, price })
    }
    return out
  }, [pool, state.owned])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 4000); return () => clearTimeout(t) }, [msg])
  if (!m) return null
  if (msg) return <span className="at-dupes-msg" role="status">{msg}</span>
  if (!extra.length) return null
  const total = extra.reduce((a, x) => a + x.price, 0)
  return (
    <TwoStep className="at-btn at-dupes press" danger label={<>Sell {extra.length} duplicate{extra.length === 1 ? '' : 's'} · <Cost n={total} /></>} confirm={`Tap again to sell ${extra.length}`}
      onGo={async () => {
        try {
          let got = 0
          for (let i = 0; i < extra.length; i += 100) got += await m.calls.quickSell(extra.slice(i, i + 100).map((x) => x.pullId))
          setMsg(`Sold ${extra.length} for ${got.toLocaleString('en-US')} Stamps`)
        } catch (e) { setMsg((e as Error).message) }
      }} />
  )
}

/** Every version you hold of a place (not sold ones), plain first, then by how special the finish is */
export function versionsOf(list: OwnedCard[], o: OwnedCard): OwnedCard[] {
  return list.filter((x) => x.card.id === o.card.id && !x.gone && !x.missing)
    .sort((a, b) => variantRank(a.foil ? 'foil' : a.variant) - variantRank(b.foil ? 'foil' : b.variant) || +!!a.local - +!!b.local)
}
