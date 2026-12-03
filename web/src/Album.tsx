// The Atlas album (stage 4 of the map-first redesign, from web/mock AtlasContents): the collection as a window over
// the map. A contents panel on the left lists every country, each opening into its regions with found / total
// (developer, 2026-11-28: there are too many countries and regions for tabs). Two views (developer, 2026-11-28: "it
// only shows 12 cards on the page at a time... maybe have a scrollable thing"): Scroll, one long sheet grouped by
// region with three card sizes, and Pages, the album spread of 12. "Show on map" closes the album and flies there.
// Motion (web-animation-skills): GSAP, transform and opacity only; the window arrives, the contents rows run down and
// the cards are dealt; filters slide the old cards out and deal the new ones; reduced motion swaps moves for fades.
// Scale: a card face is only drawn once its cell comes near the screen, so 1,500 places open as fast as 30.
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CardFace, fmtInt, type Stamp } from './Card'
import { CardModal } from './CardModal'
import { ownedCards, type OwnedCard } from './Collection'
import { TIERS, VARIANT_LABEL, variantRank, type Pool, type Tier } from './data'
import { stampOf, type GameState } from './game'
import { fitTo } from './WorldMap'

gsap.registerPlugin(useGSAP)

const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE_IN = 'power3.out', EASE_OUT = 'power2.in'
const DEAL_MAX = 24 // only the first screenful is dealt; cards further down are already in place
const DRAW_PER_FRAME = 6 // card faces drawn per frame (see `want`)
const fmt = fmtInt

const I = {
  close: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>,
  list: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>,
  book: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5zM12 6v14" /></svg>,
  chev: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>,
  pin: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" /><circle cx="12" cy="9" r="2.5" /></svg>,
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

export function Album({ pool, state, onClose }: { pool: Pool; state: GameState; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const owned = useMemo(() => ownedCards(pool, state), [pool, state])
  const tree = useMemo(() => buildTree(pool, owned), [pool, owned])
  const places = useMemo(() => new Set(owned.map((o) => o.card.id)).size, [owned])

  const [country, setCountry] = useState<string | null>(null) // null: all places
  const [region, setRegion] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [allCountries, setAllCountries] = useState(false)
  const [allRegions, setAllRegions] = useState<string | null>(null)
  const [where, setWhere] = useState('') // contents search: countries and regions
  const [tier, setTier] = useState<Tier | null>(null)
  const [version, setVersion] = useState<'foil' | 'special' | 'local' | null>(null) // only foils, other variants or Local-stamped cards
  const [sort, setSort] = useState<Sort>('rarity')
  const [find, setFind] = useState('') // card search
  const [view, setView] = useState<'scroll' | 'pages'>(() => (localStorage.getItem('ptp-album-view') === 'pages' ? 'pages' : 'scroll'))
  const [size, setSize] = useState<'S' | 'M' | 'L'>(() => (localStorage.getItem('ptp-album-size') as 'S' | 'M' | 'L') || 'M')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<OwnedCard | null>(null)
  const [leaving, setLeaving] = useState(false)
  // Phones (phone pass, 2026-11-29): the contents list folds away behind a Places button, and Pages shows one page of 6
  const [phone, setPhone] = useState(() => matchMedia('(max-width: 900px)').matches)
  useEffect(() => { const m = matchMedia('(max-width: 900px)'), f = () => setPhone(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const [whereOpen, setWhereOpen] = useState(false)
  const PER_SPREAD = phone ? 6 : 12
  useEffect(() => { localStorage.setItem('ptp-album-view', view); localStorage.setItem('ptp-album-size', size) }, [view, size])

  const { contextSafe } = useGSAP({ scope: box })
  const [regionOrder, regionRows] = useMemo(() => {
    const order = new Map<string, number>(), rows = new Map<string, RegionRow>(); let i = 0
    for (const c of tree) for (const r of c.regions) { order.set(r.code, i++); rows.set(r.code, r) }
    return [order, rows] as const
  }, [tree])
  const cur = country ? tree.find((c) => c.code === country) : undefined
  const needle = find.trim().toLowerCase()
  const shown = useMemo(() => owned
    .filter((o) => (!country || (pool.regions[o.card.region]?.country ?? o.card.region.slice(0, 2)) === country) && (!region || o.card.region === region)
      && (!tier || o.card.tier === tier) && (!version || (version === 'foil' ? o.foil : version === 'special' ? !!o.variant : !!o.local)) && (!needle || o.card.label.toLowerCase().includes(needle)))
    .sort((a, b) => sort === 'name' ? a.card.label.localeCompare(b.card.label)
      : sort === 'new' ? b.at - a.at
        : TIERS.indexOf(b.card.tier) - TIERS.indexOf(a.card.tier) || variantRank(b.foil ? 'foil' : b.variant) - variantRank(a.foil ? 'foil' : a.variant) || b.at - a.at),
  [owned, pool, country, region, tier, version, needle, sort])
  // Scroll view: one group per region, in the contents panel's order
  const groups = useMemo(() => {
    const by = new Map<string, OwnedCard[]>()
    for (const o of shown) { const g = by.get(o.card.region); if (g) g.push(o); else by.set(o.card.region, [o]) }
    return [...by.entries()].sort((a, b) => (regionOrder.get(a[0]) ?? 0) - (regionOrder.get(b[0]) ?? 0)).map(([code, cards]) => {
      const row = regionRows.get(code)
      return { code, name: pool.regions[code]?.name ?? code, country: country ? '' : pool.countries[pool.regions[code]?.country ?? ''] ?? '', found: row?.found ?? 0, total: row?.total ?? 0, cards }
    })
  }, [shown, regionOrder, regionRows, pool, country])
  const pages = Math.max(1, Math.ceil(shown.length / PER_SPREAD))
  const spread = shown.slice(page * PER_SPREAD, page * PER_SPREAD + PER_SPREAD)

  // Cards are drawn once their cell nears the screen, and stay drawn. They are drawn a few per frame, not all at once:
  // a card face is detailed (charts, foils, photo), and drawing 30-40 of them in one frame stalled opening the album
  // for ~0.6 s (2026-12-02). Until drawn, a cell shows a plain placeholder, and the deal hides the swap.
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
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
    if (!root || view !== 'scroll') return
    want([], true)
    const io = new IntersectionObserver((es) => {
      const keys: string[] = []
      for (const e of es) if (e.isIntersecting) { keys.push((e.target as HTMLElement).dataset.k!); io.unobserve(e.target) }
      want(keys)
    }, { root, rootMargin: '600px 0px' })
    root.querySelectorAll<HTMLElement>('.a-cell[data-k]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [groups, view, size, want])
  // Pages: the spread's cards, the same way
  const spreadKeys = JSON.stringify(spread.map((o) => o.key)) // a string, so the effect runs only when the spread changes (keys contain '|')
  useEffect(() => { if (view === 'pages') want(JSON.parse(spreadKeys) as string[], true) }, [view, spreadKeys, want])

  // Open: the scrim darkens, the window arrives, the contents rows run down and the first cards are dealt
  useGSAP(() => {
    const root = box.current!
    const panel = root.querySelector('.a-album'), scrim = root.querySelector('.a-scrim')
    if (REDUCE) { gsap.from([scrim, panel], { autoAlpha: 0, duration: 0.18 }); return }
    const tl = gsap.timeline({ defaults: { ease: EASE_IN } })
    tl.from(scrim, { autoAlpha: 0, duration: 0.3, ease: 'power1.out' })
      .from(panel, { y: 40, scale: 0.97, autoAlpha: 0, duration: 0.55 }, 0.05)
    runIn(root.querySelectorAll('.row-in'), { x: -14, duration: 400, stagger: 20, at: 300 })
    deal(root.querySelectorAll('.deal'), 350)
  }, { scope: box })

  const close = contextSafe(() => {
    if (leaving || !box.current) return
    setLeaving(true)
    const root = box.current
    gsap.timeline({ onComplete: onClose })
      .to(root.querySelector('.a-album'), REDUCE ? { autoAlpha: 0, duration: 0.15 } : { y: 30, scale: 0.98, autoAlpha: 0, duration: 0.26, ease: EASE_OUT })
      .to(root.querySelector('.a-scrim'), { autoAlpha: 0, duration: 0.2 }, '<0.06')
  })
  // Escape closes the album, but not while a card is open on top of it (that dialog closes first)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.querySelectorAll('[aria-modal="true"]').length === 1) close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [close])

  // Any filter or page change: the current cards slide out quickly, then the new ones are dealt
  const change = contextSafe((apply: () => void, dir = 1) => {
    const cards = [...box.current!.querySelectorAll('.deal')]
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
    deal(box.current!.querySelectorAll('.deal'), 0)
  }, { scope: box, dependencies: [country, region, tier, version, sort, page, view, size] })
  // A country opening: its regions unroll and run down one by one
  useGSAP(() => {
    if (!expanded || REDUCE) return
    const list = box.current!.querySelector(`[data-regions="${expanded}"]`)
    if (!list) return
    gsap.from(list, { height: 0, duration: 0.35, ease: 'power2.out', clearProps: 'height' })
    runIn(list.children, { x: -10, duration: 300, stagger: 25, at: 50 })
  }, { scope: box, dependencies: [expanded] })
  // The view switch's gold thumb slides to the chosen side
  useGSAP(() => {
    const thumb = box.current!.querySelector('.a-seg-thumb'), on = box.current!.querySelector('.a-seg button.on') as HTMLElement | null
    // Width set once, only the position animates: tweening width re-laid out the whole album on every frame (2026-12-02)
    if (thumb && on) { gsap.set(thumb, { width: on.offsetWidth }); gsap.to(thumb, { x: on.offsetLeft - 4, duration: REDUCE ? 0 : 0.35, ease: 'back.out(1.6)' }) }
  }, { scope: box, dependencies: [view] })

  const pick = (c: string | null, r: string | null) => {
    if (r || !c) setWhereOpen(false) // a region, or All places, closes the phone list; a country opens to its regions
    if (c === country && r === region) return
    change(() => { setCountry(c); setRegion(r); setPage(0) })
  }
  const toggleCountry = (code: string) => {
    setExpanded(expanded === code ? null : code)
    if (code !== country || region) pick(code, null)
  }
  const showOnMap = () => {
    const pts = shown.map((o) => [o.card.lon, o.card.lat] as [number, number])
    close()
    setTimeout(() => fitTo(pts), REDUCE ? 0 : 200)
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
  const card = (o: OwnedCard, cls: string, lazy: boolean) => (
    <Cell key={o.key} pool={pool} o={o} cls={cls} lazy={lazy} drawn={seen.has(o.key)} deal={dealt++ < DEAL_MAX} stamp={stampOf(o, state)} onOpen={setOpen} />
  )

  return (
    <div ref={box} className="a-albumbox">
      <div className="a-scrim" onClick={close} />
      <section className="a-album a-album2" role="dialog" aria-modal="true" aria-label="Your atlas">
        <aside className={`a-contents ${whereOpen ? 'is-open' : ''}`}>
          <button className="a-where-done press" onClick={() => setWhereOpen(false)}>Show {fmt(shown.length)} places</button>
          <h2 className="row-in">Your Atlas</h2>
          <p className="a-contents-sub row-in">{fmt(places)} of {fmt(pool.cards.length)} places found</p>
          <label className="a-find row-in"><Icon i="search" /><input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Find a country or region" aria-label="Find a country or region" /></label>
          <div className="a-tree">
            <button className={`a-row a-row-all row-in ${!country ? 'on' : ''}`} onClick={() => { setExpanded(null); pick(null, null) }}><span>All places</span><b>{fmt(places)}</b></button>
            {treeShown.map((c) => {
              const isOpen = !!w || c.code === expanded
              const regs = w || allRegions === c.code ? c.regions : c.regions.slice(0, 10)
              return (
                <div key={c.code} className={`row-in ${isOpen ? 'a-open-country' : ''}`}>
                  <button className={`a-row a-row-country ${c.found ? '' : 'none'} ${country === c.code && !region ? 'on' : ''}`} onClick={() => toggleCountry(c.code)} aria-expanded={isOpen}>
                    <Icon i="chev" className={`a-caret ${isOpen ? 'down' : ''}`} />
                    <span>{c.name}</span><b>{fmt(c.found)}<small>/{fmt(c.total)}</small></b>
                  </button>
                  {isOpen ? (
                    <div className="a-regions" data-regions={c.code}>
                      {regs.map((r) => (
                        <button key={r.code} className={`a-row a-row-region ${r.found ? '' : 'none'} ${region === r.code ? 'on' : ''}`} onClick={() => pick(c.code, r.code)}>
                          <span>{r.name}</span><b>{fmt(r.found)}<small>/{fmt(r.total)}</small></b>
                        </button>
                      ))}
                      {regs.length < c.regions.length ? <button className="a-row a-more" onClick={() => setAllRegions(c.code)}>{c.regions.length - regs.length} more regions</button> : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
            {!w && hiddenCountries > 0 ? <button className="a-row a-more row-in" onClick={() => setAllCountries(true)}>{hiddenCountries} more countries</button> : null}
            {w && !treeShown.length ? <p className="a-tree-none">Nothing called “{where}”.</p> : null}
          </div>
        </aside>

        <div className="a-book">
          <header className="a-album-head">
            <button className="a-where-btn press" onClick={() => setWhereOpen(true)} aria-label="Choose a country or region">
              <span>{scope === 'all places' ? 'All places' : scope}</span><Icon i="chev" />
            </button>
            <nav className="a-crumbs" aria-label="Showing">
              <button onClick={() => { setExpanded(null); pick(null, null) }}>All places</button>
              {cur ? <><Icon i="chev" /><button key={cur.code} className="swap" onClick={() => pick(cur.code, null)}>{cur.name}</button></> : null}
              {region ? <><Icon i="chev" /><b key={region} className="swap">{pool.regions[region]?.name}</b></> : null}
            </nav>
            <button className="a-mapbtn press" onClick={showOnMap} disabled={!shown.length}><Icon i="pin" />Show on map</button>
            <div className="a-chips" role="group" aria-label="Rarity">
              {[null, ...TIERS].map((t) => (
                <button key={t ?? 'all'} aria-pressed={tier === t} className={`press ${tier === t ? 'on' : ''}`} onClick={() => tier !== t && change(() => { setTier(t); setPage(0) })}>{t ?? 'All'}</button>
              ))}
              {(['foil', 'special', 'local'] as const).map((v) => (
                <button key={v} aria-pressed={version === v} className={`press a-chip-${v} ${version === v ? 'on' : ''}`} onClick={() => change(() => { setVersion(version === v ? null : v); setPage(0) })}>{v === 'foil' ? 'Foil' : v === 'special' ? 'Special' : 'Local'}</button>
              ))}
            </div>
          </header>
          <div className="a-tools2">
            <label className="a-find a-find-cards"><Icon i="search" /><input value={find} onChange={(e) => { setFind(e.target.value); setPage(0) }} placeholder={`Search your places in ${scope}`} aria-label="Search your places" /></label>
            <select className="a-sort" value={sort} onChange={(e) => { const v = e.target.value as Sort; change(() => setSort(v)) }} aria-label="Sort">
              <option value="rarity">Rarest first</option>
              <option value="new">Newest first</option>
              <option value="name">A to Z</option>
            </select>
            <div className="a-seg" role="tablist" aria-label="View">
              <span className="a-seg-thumb" />
              {(['scroll', 'pages'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => view !== v && change(() => { setView(v); setPage(0) })}>
                  {v === 'scroll' ? <><Icon i="list" />Scroll</> : <><Icon i="book" />Pages</>}
                </button>
              ))}
            </div>
            {view === 'scroll' ? (
              <div className="a-sizes" role="group" aria-label="Card size">
                {(['S', 'M', 'L'] as const).map((z) => <button key={z} aria-pressed={size === z} className={`press ${size === z ? 'on' : ''}`} onClick={() => size !== z && change(() => setSize(z))} aria-label={`Card size ${z}`}><i className={`a-size-${z}`} /></button>)}
              </div>
            ) : null}
          </div>

          {!owned.length ? (
            <div className="a-scroll"><p className="a-none">Your atlas is empty. Open a pack to pull your first places.</p></div>
          ) : view === 'scroll' ? (
            <div ref={scroller} className={`a-scroll a-scroll-${size}`}>
              {groups.length ? groups.map((g) => (
                <section key={g.code} className="a-group">
                  <h3>
                    <span>{g.name}{g.country ? <em>{g.country}</em> : null}</span>
                    <b>{fmt(g.found)}</b><small>of {fmt(g.total)} found</small>
                    <i style={{ width: `${Math.max(1.5, (g.found / Math.max(1, g.total)) * 100)}%` }} />
                  </h3>
                  <div className="a-grid">{g.cards.map((o) => card(o, 'a-cell', true))}</div>
                </section>
              )) : <p className="a-none">No places match.</p>}
            </div>
          ) : (
            <>
              <div className={`a-spread ${phone ? 'a-spread-one' : ''}`}>
                {(phone ? [spread] : [spread.slice(0, 6), spread.slice(6, 12)]).map((half, side) => (
                  <div key={side} className="a-page">
                    {half.map((o) => card(o, 'a-slot', false))}
                    {Array.from({ length: 6 - half.length }, (_, i) => (
                      <div key={`e${i}`} className="a-slot a-empty deal"><span>{shown.length ? '' : 'No places match'}</span><small>{shown.length ? 'Not found yet' : ''}</small></div>
                    ))}
                  </div>
                )).flatMap((p, i) => i === 0 ? [p, <div key="spine" className="a-spine" />] : [p])}
              </div>
              <footer className="a-album-foot">
                <button className="press" disabled={page === 0} onClick={() => change(() => setPage(page - 1), -1)} aria-label="Previous pages">‹</button>
                <span>{phone ? `Page ${page + 1} of ${pages}` : `Pages ${page * 2 + 1}-${page * 2 + 2} of ${pages * 2}`}</span>
                <button className="press" disabled={page >= pages - 1} onClick={() => change(() => setPage(page + 1))} aria-label="Next pages">›</button>
              </footer>
            </>
          )}
        </div>
        <button className="a-round a-close press" aria-label="Close" onClick={close}><Icon i="close" /></button>
      </section>
      {open ? (
        <CardModal pool={pool} card={open.card} serial={open.serial} foil={open.foil} variant={open.variant} stamp={stampOf(open, state)} copies={open.copies} each={open.each} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  )
}

/** One card in the album. Memoised (2026-12-02, the Atlas lagged): a cell re-renders only when its own card changes,
 *  not every time more cards scroll into view or a filter elsewhere changes. */
const Cell = memo(function Cell({ pool, o, cls, lazy, drawn, deal, stamp, onOpen }: {
  pool: Pool; o: OwnedCard; cls: string; lazy: boolean; drawn: boolean; deal: boolean; stamp: Stamp | undefined; onOpen: (o: OwnedCard) => void
}) {
  return (
    <button data-k={lazy ? o.key : undefined} className={`${cls} lift ${deal ? 'deal' : ''}`} onClick={() => onOpen(o)}
      aria-label={`${o.card.label}, ${o.card.tier}${o.variant ? `, ${VARIANT_LABEL[o.variant]}` : ''}${o.foil ? ', foil' : ''}${o.copies > 1 ? `, ${o.copies} copies` : ''}`}>
      {drawn ? <CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} variant={o.variant} stamp={stamp} size="sm" /> : <i className="a-ph" />}
      {o.copies > 1 ? <span className="a-copies">×{o.copies}</span> : null}
    </button>
  )
}, (a, b) => a.o === b.o && a.drawn === b.drawn && a.deal === b.deal && a.cls === b.cls && a.lazy === b.lazy && a.pool === b.pool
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
function deal(cards: ArrayLike<Element>, at: number) {
  Array.from(cards).forEach((el, i) => {
    if (REDUCE) { motion(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: at, fill: 'backwards' }); return }
    const r = (Math.random() * 10 - 5).toFixed(1)
    motion(el, [{ transform: `translateY(26px) rotate(${r}deg) scale(.94)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 500, delay: at + i * 35, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' })
  })
}
