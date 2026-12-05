// The market (Decisions 2026-12-03): browse and buy other players' cards for Stamps, list your own from the card view
// (SellBox). Listings are anonymous (developer, 2026-12-03: no usernames for now). Real game only; the browser demo has
// no other players. Two pages beside the side rail since the full redesign (2026-12-03, design canvas "Shop" and
// "Market"): Packs (the shop) and Market (cards for sale, your listings); the globe is hidden under them.
import { PlayerName } from './Showcase'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CardFace } from './Card'
import { LIMITED, ODDS, PREMIUM_ODDS, TIERS, VARIANTS, VARIANT_LABEL, type Pool, type Tier, type Variant } from './data'
import { StampIcon, StampsChip } from './Hud'
import './pages.css'
import type { Copy } from './Collection'
import { DAY_MS, PACK_ART, PRICES, ROTATION, SHOWN, featured, rotation, type PackSpec } from './shop'
import { PackFace } from './Pack'
import { LOCAL_EVERY_MS, MAX_PACKS, REFILL_MS, localReady, nextLocalAt, whereAmI, type GameState } from './game'
import type { LocationAccess } from './remote'
import { Trades, waiting, type Draft } from './Trades'
import { useTrades, type Friendship, type Trade } from './tradeData'
import './trades.css'
import { Requests, type Want } from './Requests'
import type { CardRequest } from './marketData'

/** The player's free packs, for the Packs page (App.tsx): open one and it opens on the map */
export interface FreePacks { state: GameState; location: LocationAccess; onOpen: (kind: 'normal' | 'local') => void }
import { MAX_PRICE, MIN_PACKS_TO_SELL, MIN_PRICE, fee, useCardPrices, useListings, useMarket, useMyListings, type Listing, type MarketCtx } from './marketData'

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
const serialText = (l: { serial: number | null; foil: boolean; variant?: Variant }) =>
  [l.serial != null ? `#${l.serial.toLocaleString('en-US')}` : null, l.foil ? 'Foil' : null, l.variant ? VARIANT_LABEL[l.variant] : null].filter(Boolean).join(' · ')

/** A button that needs a second tap within a few seconds (the page builds its own confirmation). */
/** `danger`: the second step turns red (selling cards: developer, 2026-12-04, "a bit extra warning"). */
export function TwoStep({ label, confirm, onGo, disabled, className, danger }: { label: ReactNode; confirm: string; onGo: () => Promise<void>; disabled?: boolean; className?: string; danger?: boolean }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t) }, [sure])
  return (
    <button disabled={disabled || busy} className={`${className ?? ''} ${danger && sure ? 'is-danger' : ''}`}
      onClick={() => { if (!sure) { setSure(true); return } setBusy(true); setSure(false); void onGo().finally(() => setBusy(false)) }}>
      {busy ? 'Working…' : sure ? confirm : label}
    </button>
  )
}

/** The card view's selling section: list one of your copies, see what the card sells for, cancel a listing. */
/** A star: kept cards. Quick sell, Quick sell all and Sell duplicates skip starred cards (2026-12-03). */
export function StarIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
    </svg>
  )
}
export function StarButton({ on, onToggle, className = '', nested }: { on: boolean; onToggle: () => void; className?: string; /** inside another button: a span that acts as one */ nested?: boolean }) {
  const props = {
    className: `star press ${on ? 'is-on' : ''} ${className}`, 'aria-pressed': on, 'aria-label': 'Star', title: on ? 'Starred: quick sell leaves it alone' : 'Star to keep it',
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); onToggle() },
  }
  const body = <><StarIcon on={on} /></>
  return nested
    ? <span role="button" tabIndex={0} {...props} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onToggle() } }}>{body}</span>
    : <button type="button" {...props}>{body}</button>
}

export function SellBox({ cardId, copies, quick, onSold, versions }: { cardId: string; copies: Copy[]; /** the card view's version picker, under the heading (2026-12-05) */ versions?: React.ReactNode; /** quick sell price per copy, null for limited runs */ quick: number | null; /** after a quick sell: the copies sold and the Stamps they paid */ onSold?: (pullIds: string[], got: number) => void }) {
  const m = useMarket()
  const prices = useCardPrices(cardId)
  const free = copies.filter((c) => !c.listing)
  const [picked, setPick] = useState('')
  const pick = free.some((c) => c.pullId === picked) ? picked : free[0]?.pullId ?? '' // the picked copy, or the lowest free one
  const [price, setPrice] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const listed = copies.filter((c) => c.listing)
  // Starred copies are kept: quick sell never takes them (developer, 2026-12-03)
  const starred = copies.some((c) => c.fav)
  const quickable = free.filter((c) => !c.fav)
  const qPick = quickable.some((c) => c.pullId === pick) ? pick : quickable[0]?.pullId ?? ''
  const extra = starred ? quickable : quickable.slice(1) // "the rest": keep one unless a starred copy is kept already
  if (!m || !copies.length) return null
  const n = Number(price)
  const ok = Number.isInteger(n) && n >= MIN_PRICE && n <= MAX_PRICE

  const list = async () => {
    setMsg(''); setBusy(true)
    try { await m.calls.list(pick, n); setPrice(''); setMsg('Listed. It stays in your Atlas until someone buys it.') } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const left = MIN_PACKS_TO_SELL - m.opened
  return (
    <section className="sell" aria-label="Sell">
      <div className="sell-top">
        <h3 className="sell-h">Market</h3>
        <StarButton on={starred} onToggle={async () => { try { await m.calls.star(copies.map((c) => c.pullId), !starred) } catch (e) { setMsg((e as Error).message) } }} />
      </div>
      {versions}
      {prices ? (
        <div className="text-sm text-muted">
          {prices.lowest ? <p>Cheapest for sale: <b className="text-ink"><Cost n={prices.lowest.price} /></b>{serialText(prices.lowest) ? ` (${serialText(prices.lowest)})` : ''}</p> : <p>Nobody is selling this card right now.</p>}
          {prices.sales.length ? (
            <p>Last sold: {prices.sales.map((s, i) => <span key={i}>{i ? ', ' : ''}<Cost n={s.price} />{s.foil ? ' (foil)' : ''}</span>)}</p>
          ) : <p>No sales yet.</p>}
        </div>
      ) : <p className="text-sm text-muted">Loading prices…</p>}

      {listed.map((c) => (
        <div key={c.pullId} className="flex items-center justify-between gap-3 text-sm">
          <span>{c.serial != null ? `#${c.serial.toLocaleString('en-US')}` : 'Your copy'} is listed for sale</span>
          <TwoStep label="Take it down" confirm="Tap again to cancel" className="underline"
            onGo={async () => { try { await m.calls.cancel(c.listing!) } catch (e) { setMsg((e as Error).message) } }} />
        </div>
      ))}

      {left > 0 ? <p className="text-sm text-muted">Selling opens after {MIN_PACKS_TO_SELL} packs. Open {left} more to sell cards.</p>
        : free.length ? (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) void list() }}>
              {free.length > 1 ? (
                <label className="flex items-center gap-2 text-sm">Copy
                  <select value={pick} onChange={(e) => setPick(e.target.value)} className="sell-in">
                    {free.map((c) => <option key={c.pullId} value={c.pullId}>{c.serial != null ? `#${c.serial.toLocaleString('en-US')}` : 'Unnumbered'}</option>)}
                  </select>
                </label>
              ) : null}
              <div className="flex flex-col gap-2">
                <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Price in Stamps"
                  placeholder="Price" className="sell-in" />
                <button disabled={!ok || busy || !pick} className="sell-go press">{busy ? 'Listing…' : ok ? <>List for <Cost n={n} /></> : 'List for sale'}</button>
              </div>
              <p className="text-xs text-muted">{ok ? <>You get <Cost n={n - fee(n)} /> when it sells (5% fee).</> : <>From <Cost n={MIN_PRICE} />.</>}</p>
            </form>
          ) : null}
      {quick != null && quickable.length ? (
        <div className="sell-quick">
          <p className="text-sm text-muted">Quick sell: the game buys {quickable.length > 1 ? 'a copy' : 'it'} straight away for <Cost n={quick} />. The card is gone for good.</p>
          <div className="sell-quick-row">
            <TwoStep label={<>Quick sell for <Cost n={quick} /></>} confirm="Tap again to sell" className="at-btn press" danger
              onGo={async () => { try { const got = await m.calls.quickSell([qPick]); setMsg('Sold.'); onSold?.([qPick], got) } catch (e) { setMsg((e as Error).message) } }} />
            {extra.length > 1 || (starred && extra.length) ? (
              <TwoStep label={<>{starred ? 'Sell the unstarred' : 'Sell all but one'}, <Cost n={quick * extra.length} /></>} danger confirm={`Tap again to sell ${extra.length}`} className="at-btn press"
                onGo={async () => { try { const ids = extra.map((c) => c.pullId), got = await m.calls.quickSell(ids); setMsg(`Sold ${extra.length}.`); onSold?.(ids, got) } catch (e) { setMsg((e as Error).message) } }} />
            ) : null}
          </div>
        </div>
      ) : quick == null ? <p className="text-xs text-muted">Obsidian 1 of 1s can't be quick sold. Sell them on the market.</p>
        : starred && free.length ? <p className="text-xs text-muted">Starred, so quick sell leaves it alone. Unstar it to quick sell.</p> : null}
      {msg ? <p className="text-sm" role="status">{msg}</p> : null}
    </section>
  )
}

/** The Packs page (the shop) or the Market page (cards for sale, your listings). `onBuy` opens a bought pack (App.tsx). */
export function Market({ pool, onClose, onBuy, start = 'packs', onPacks, preview, free, draft, tradePreview, requestPreview }: { pool: Pool; onClose: () => void; onBuy: (spec: PackSpec) => void; free?: FreePacks; start?: 'packs' | 'buy' | 'requests' | 'mine' | 'trades'; /** dev preview only: made-up card requests */ requestPreview?: CardRequest[]; onPacks?: () => void; /** dev preview only: listings to show instead of the real ones */ preview?: Listing[]; /** a trade to start on the Trades tab (2026-12-04) */ draft?: Draft | null; /** dev preview only: made-up trades and friends */ tradePreview?: { trades: Trade[]; friends: Friendship[] } }) {
  const m = useMarket()
  const [tab, setTab] = useState<'packs' | 'buy' | 'requests' | 'mine' | 'trades'>(start)
  // A request to start on the Requests tab ("Request one" on a card for sale)
  const [want, setWant] = useState<{ w: Want | null; n: number }>({ w: null, n: 0 })
  const ask = (w: Want) => { setWant((x) => ({ w, n: x.n + 1 })); setTab('requests') }
  const [tradeStart, setTradeStart] = useState<{ d: Draft | null; n: number }>({ d: draft ?? null, n: 0 })
  const realTrades = useTrades(tradePreview || start === 'packs' ? null : m?.uid ?? null)
  const trades = tradePreview?.trades ?? realTrades
  const offer = (seller: string, pullId: string) => { setTradeStart((t) => ({ d: { to: seller, get: [pullId] }, n: t.n + 1 })); setTab('trades') }
  const [tier, setTier] = useState<Tier | null>(null)
  const [q, setQ] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[aria-modal="true"]') && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])
  // A name search becomes a list of card ids (the 30 best-known matches; Firestore takes at most 30 at once)
  const ids = useMemo(() => {
    const f = fold(q.trim())
    if (f.length < 2) return null
    return pool.cards.filter((c) => fold(c.label).includes(f)).sort((a, b) => a.num - b.num).slice(0, 30).map((c) => c.id)
  }, [q, pool])
  const rows = useListings({ tier: ids ? null : tier, cardIds: ids })
  const real = rows && ids && tier ? rows.filter((r) => r.tier === tier) : rows
  const shown = preview ? preview.filter((r) => !tier || r.tier === tier) : real
  if (!m) return null
  const head = (title: string, sub: string) => (
    <header className="h-page-head mk-head">
      <div className="flex-1"><h1>{title}</h1><p>{sub}</p></div>
      <StampsChip stamps={m.stamps} onClick={() => (tab === 'packs' ? undefined : onPacks?.())} />
    </header>
  )
  const note = notice ? <p className="mk-note" role="status">{notice}</p> : null

  if (tab === 'packs') return (
    <div className="h-page" aria-label="Packs">
      <div className="h-page-in">
        {head('Packs', 'A free pack every hour, a free local pack every 6 hours, and packs to buy with Stamps.')}
        {note}
        {free ? <Free free={free} /> : null}
        <Shop pool={pool} m={m} onBuy={onBuy} />
      </div>
    </div>
  )

  return (
    <div className="h-page" aria-label="Market">
      <div className="h-page-in">
        {head('Market', 'Buy places from other players, ask for the ones you want, or trade cards with them.')}
        <nav className="mk-tabs" aria-label="Market sections">
          {([['buy', 'For sale'], ['requests', 'Requests'], ['mine', 'Your listings'], ['trades', 'Trades']] as const).map(([k, label]) => (
            <button key={k} onClick={() => { if (k === 'trades' && tab !== 'trades') setTradeStart((t) => ({ d: null, n: t.n + 1 })); if (k === 'requests' && tab !== 'requests') setWant((x) => ({ w: null, n: x.n + 1 })); setTab(k) }} aria-pressed={tab === k} className={tab === k ? 'on' : ''}>
              {label}{k === 'trades' && m && waiting(trades, m.uid) ? <span className="tr-badge">{waiting(trades, m.uid)}</span> : null}
            </button>
          ))}
        </nav>
        {tab === 'trades' ? null : note}
        {tab === 'trades' ? (
          free ? <Trades key={tradeStart.n} pool={pool} state={free.state} draft={tradeStart.d} trades={trades} preview={tradePreview} /> : null
        ) : tab === 'requests' ? (
          <Requests key={want.n} pool={pool} m={m} owned={free?.state.owned ?? []} trades={trades} want={want.w} preview={requestPreview}
            onNotice={setNotice} onTrades={() => { setTradeStart((t) => ({ d: null, n: t.n + 1 })); setTab('trades') }} />
        ) : tab === 'buy' ? (
          <>
            <div className="mk-tools">
              <label className="at-field mk-find"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places" aria-label="Search the market" /></label>
              <div className="at-chips" role="group" aria-label="Rarity">
                {[null, ...TIERS].map((t) => (
                  <button key={t ?? 'all'} onClick={() => setTier(t)} aria-pressed={tier === t} className={`press ${tier === t ? 'on' : ''}`}>
                    {t ? <i className={`at-dot at-dot-${t.toLowerCase()}`} /> : null}{t ?? 'All'}
                  </button>
                ))}
              </div>
            </div>
            <Grid pool={pool} rows={shown} empty={ids ? 'Nobody is selling a place by that name.' : 'Nothing for sale here yet. List a card from your Atlas to be the first.'}
              render={(l) => l.sellerUid === m.uid ? <Price l={l}><span className="mk-yours">Yours</span></Price> : (
                <>
                  <Price l={l}>
                    <TwoStep label="Buy" confirm="Sure?" disabled={m.stamps < l.price} className="mk-buy press"
                      onGo={async () => { try { await m.calls.buy(l.id); setNotice(`Bought ${pool.byId.get(l.cardId)?.label ?? 'the card'}. It's in your Atlas and on your map.`) } catch (e) { setNotice((e as Error).message) } }} />
                  </Price>
                  {m.stamps < l.price ? <p className="mk-small">You need <Cost n={l.price - m.stamps} /> more</p> : null}
                  {l.sellerName ? <button className="mk-trade press" onClick={() => offer(l.sellerName!, l.pullId)}>Offer a trade instead</button> : null}
                  {!free?.state.owned.some((o) => o.id === l.cardId) ? <button className="mk-trade press" onClick={() => ask({ cardId: l.cardId })}>Request one at your price</button> : null}
                  <Report id={l.id} onDone={setNotice} />
                </>
              )} />
          </>
        ) : <Mine pool={pool} m={m} onNotice={setNotice} />}
      </div>
    </div>
  )
}

/** A price in Stamps: the stamp icon and the number (developer, 2026-12-03: the icon, not the word). */
export function Cost({ n }: { n: number }) {
  return <span className="mk-cost" aria-label={`${n} Stamps`}><StampIcon />{n.toLocaleString('en-US')}</span>
}

/** A listing's price, big, with its button beside it. */
function Price({ l, children }: { l: Listing; children: ReactNode }) {
  return <div className="mk-price"><span className="mk-cost" aria-label={`${l.price} Stamps`}><StampIcon /><b>{l.price.toLocaleString('en-US')}</b></span>{children}</div>
}

function Mine({ pool, m, onNotice }: { pool: Pool; m: MarketCtx; onNotice: (s: string) => void }) {
  const rows = useMyListings(m.uid)
  return (
    <>
      <p className="mk-intro">To sell a card, open it in your Atlas or on the map and set a price. Sales pay you the price minus a 5% fee.</p>
      <Grid pool={pool} rows={rows} empty="You have nothing listed."
        render={(l) => (
          <Price l={l}>
            <TwoStep label="Take down" confirm="Sure?" className="mk-ghost press"
              onGo={async () => { try { await m.calls.cancel(l.id); onNotice('Listing taken down. The card is yours to use again.') } catch (e) { onNotice((e as Error).message) } }} />
          </Price>
        )} />
    </>
  )
}

function Grid({ pool, rows, empty, render }: { pool: Pool; rows: Listing[] | null; empty: string; render: (l: Listing) => React.ReactNode }) {
  if (!rows) return <p className="mk-empty">Loading…</p>
  if (!rows.length) return <p className="mk-empty">{empty}</p>
  return (
    <ul className="mk-grid">
      {rows.map((l) => {
        const card = pool.byId.get(l.cardId)
        if (!card) return null
        return (
          <li key={l.id} className="mk-item">
            <div className="aspect-[5/7]"><CardFace pool={pool} card={card} serial={l.serial} foil={l.foil} variant={l.variant} size="sm" /></div>
            <p className="mk-small mk-meta"><span>{serialText(l) || ' '}</span>{l.sellerName ? <span className="mk-seller"><PlayerName name={l.sellerName} /></span> : null}</p>
            {render(l)}
          </li>
        )
      })}
    </ul>
  )
}

function Report({ id, onDone }: { id: string; onDone: (s: string) => void }) {
  const m = useMarket()
  const [open, setOpen] = useState(false)
  if (!m) return null
  if (!open) return <button onClick={() => setOpen(true)} className="mk-report">Report</button>
  const send = async (reason: 'price' | 'other') => {
    setOpen(false)
    try { await m.calls.report(id, reason); onDone('Thanks, the report was sent.') } catch (e) { onDone((e as Error).message) }
  }
  return (
    <div className="mk-report-open">
      <span>Report:</span>
      <button onClick={() => void send('price')} className="underline">scam price</button>
      <button onClick={() => void send('other')} className="underline">other</button>
    </div>
  )
}

/** The pack shop (developer, 2026-12-03; laid out as the "Shop" mock, 2026-12-03): three region packs a day, one
 *  leaving each night, with a countdown; the normal and local packs always; what's coming up next; the odds. Each pack
 *  opens straight away. */
const hm = (ms: number) => { const m = Math.max(1, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m` }

/** Your free packs (developer, 2026-12-03): the refilling free packs, and the free local pack, explained, which used to sit
 *  under the map's pack panel with no word on what it was. */
function Free({ free }: { free: FreePacks }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const { state, location, onOpen } = free
  const next = state.nextRefill ? state.nextRefill - now : null
  const here = whereAmI(state)
  // The real game asks for the location when you open it, so "not known yet" still counts as ready unless today's is used
  const localOk = location !== 'denied' && (here ? localReady(state, now) : true)
  return (
    <section className="pk-free" aria-label="Your free packs">
      <div className="pk-free-card">
        <div className="pk-thumb"><PackFace art={0} /></div>
        <div className="flex-1">
          <span className="pk-flag pk-flag-free">Free</span>
          <h3>Free packs</h3>
          <p>A free pack every {REFILL_MS === 3_600_000 ? 'hour' : `${REFILL_MS / 3_600_000} hours`}. Hold up to {MAX_PACKS} at a time.</p>
          <p className="pk-free-state tabular-nums">{state.packs} of {MAX_PACKS} ready{next != null ? ` · next in ${hm(next)}` : ''}</p>
        </div>
        <button className="mk-cta press" disabled={!state.packs} onClick={() => onOpen('normal')}>{state.packs ? 'Open' : 'None yet'}</button>
      </div>
      <div className="pk-free-card pk-free-local">
        <div className="pk-thumb"><PackFace kind="local" art={0} /></div>
        <div className="flex-1">
          <span className="pk-flag pk-flag-free">Free · every {LOCAL_EVERY_MS / 3_600_000} hours</span>
          <h3>Local pack</h3>
          <p>Five places within 100 km of where you are right now, stamped with the town. Somewhere new? Open it there.</p>
          <p className="pk-free-state tabular-nums">{location === 'denied' ? 'Turn on location for this site in your browser to use it.'
            : localOk ? `Ready${here ? ` near ${here.label}` : ''}` : `Next in ${hm(nextLocalAt(state, now) - now)}`}</p>
        </div>
        <button className="mk-cta pk-local-go press" disabled={!localOk} onClick={() => onOpen('local')}>{localOk ? (location === 'granted' ? 'Open' : 'Allow location & open') : 'Tomorrow'}</button>
      </div>
    </section>
  )
}

function Shop({ pool, m, onBuy }: { pool: Pool; m: MarketCtx; onBuy: (spec: PackSpec) => void }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const today = rotation(now)
  const day = Math.floor(now / DAY_MS)
  const soon = Array.from({ length: SHOWN }, (_, i) => ROTATION[(day + SHOWN + i) % ROTATION.length])
  const left = DAY_MS - (now % DAY_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = `${Math.floor(left / 3_600_000)}:${pad(Math.floor((left % 3_600_000) / 60_000))}:${pad(Math.floor((left % 60_000) / 1000))}`
  const buy = (spec: PackSpec, price: number, label: ReactNode) => (
    <TwoStep label={label} confirm="Tap again to buy" disabled={m.stamps < price} className="mk-cta press" onGo={async () => onBuy(spec)} />
  )
  const stay = ['Leaves tonight', 'Here 1 more day', 'Here 2 more days']
  return (
    <>
      {m.stamps < PRICES.normal ? <p className="mk-note">You need <Cost n={PRICES.normal - m.stamps} /> more for a pack: open your free packs or sell a card.</p> : null}
      <section className="pk-today" aria-label="Today's region packs">
        <div className="pk-today-text">
          <span className="pk-flag">Today only</span>
          <h2>Today's region packs</h2>
          <p>Three regions are on sale each day. Every day one leaves and a new one arrives.</p>
          <b className="pk-clock tabular-nums">{clock}</b>
          <small>until the next change</small>
        </div>
        {today.map((r, i) => {
          const f = featured(pool, r)
          return (
            <div key={r.id} className="pk-region">
              <div className="pk-pack"><PackFace art={PACK_ART[r.id] ?? 0} name={f.name} today /></div>
              <h3>{f.name}</h3>
              <p>{f.blurb.replace(/\.$/, '')}</p>
              <small className={i === 0 ? 'pk-leaving' : ''}>{stay[i]}</small>
              {buy(r, PRICES[r.type], <Cost n={PRICES[r.type]} />)}
            </div>
          )
        })}
      </section>
      <div className="pk-lower">
        <section>
          <h2 className="pk-h">Always in the shop</h2>
          <div className="pk-always">
            <div className="pk-row">
              <div className="pk-thumb"><PackFace art={0} /></div>
              <div className="flex-1"><h3>Standard pack</h3><p>Five places from anywhere in North America.</p></div>
              {buy({ type: 'normal' }, PRICES.normal, <Cost n={PRICES.normal} />)}
            </div>
            <div className="pk-row">
              <div className="pk-thumb"><PackFace kind="local" art={0} /></div>
              <div className="flex-1"><h3>Extra local pack</h3><p>Another five places within 100 km of you, on top of your free one. Needs your location.</p></div>
              {buy({ type: 'local' }, PRICES.local, <Cost n={PRICES.local} />)}
            </div>
            <div className="pk-row">
              <div className="pk-thumb"><PackFace kind="premium" art={3} /></div>
              <div className="flex-1"><h3>Premium pack</h3><p>Five places with about three times the chance of anything rare. Clear all of a day's quests for a free one.</p></div>
              {buy({ type: 'premium' }, PRICES.premium, <Cost n={PRICES.premium} />)}
            </div>
          </div>
        </section>
        <section>
          <h2 className="pk-h">Coming up</h2>
          <ul className="pk-soon">
            {soon.map((r, i) => (
              <li key={r.id}><div className="pk-mini"><PackFace art={PACK_ART[r.id] ?? 0} name={featured(pool, r).name} /></div><div><b>{featured(pool, r).name}</b><span>{i === 0 ? 'Arrives tomorrow' : `Arrives in ${i + 1} days`}</span></div></li>
            ))}
          </ul>
        </section>
      </div>
      <Odds />
    </>
  )
}

const pct = (x: number) => (x >= 0.1 ? `${+(x * 100).toFixed(0)}%` : x >= 0.01 ? `${+(x * 100).toFixed(1)}%` : `${+(x * 100).toFixed(2)}%`)
const oneIn = (x: number) => `1 in ${Math.round(1 / x).toLocaleString('en-US')}`
// Bars on a square-root scale, so a 0.2% Mythic still shows
const bar = (x: number) => `${Math.max(2, Math.sqrt(x) * 100)}%`

/** Every odd in the game, in two tables (developer, 2026-12-03: "make it its own section ... in a fun table"). */
function Odds() {
  const plain = 1 - VARIANTS.reduce((a, x) => a + x.odds, 0)
  return (
    <section className="od" aria-label="Odds">
      <header className="od-head">
        <h2 className="pk-h">The odds</h2>
        <p>The chance for each card: every card is rolled once for its rarity and once for its variant. These are the exact numbers the server uses.</p>
      </header>
      <div className="od-grid">
        <div className="od-card">
          <h3>Rarity</h3>
          <table className="od-t">
            <thead><tr><th>Rarity</th><th>Standard, region and local packs</th><th className="od-prem">Premium pack</th></tr></thead>
            <tbody>
              {[...TIERS].reverse().map((t) => (
                <tr key={t}>
                  <td><span className={`od-tier od-tier-${t.toLowerCase()}`}><i className={`at-dot at-dot-${t.toLowerCase()}`} />{t}</span></td>
                  {[ODDS, PREMIUM_ODDS].map((o, k) => (
                    <td key={k} className={k ? 'od-prem' : ''}>
                      <span className="od-bar"><i className={`od-fill od-fill-${t.toLowerCase()}`} style={{ width: bar(o[t]) }} /></span>
                      <span className="od-num"><b>{pct(o[t])}</b></span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="od-foot">The chance for each card. Local packs use the standard odds among places near you; if there's no place that rare nearby, it comes from your province or state (every big one has its own Mythic), then your country.</p>
        </div>
        <div className="od-card">
          <h3>Variants</h3>
          <table className="od-t">
            <thead><tr><th>Variant</th><th>Chance</th><th>Copies</th></tr></thead>
            <tbody>
              {VARIANTS.map((x) => (
                <tr key={x.v}>
                  <td><span className="od-var"><i className={`od-sw od-sw-${x.v}`} />{x.label}</span></td>
                  <td><b>{oneIn(x.odds)}</b></td>
                  <td>{LIMITED[x.v] ? <span className="od-lim">{LIMITED[x.v] === 1 ? '1 of 1' : `${LIMITED[x.v]} per place`}</span> : <span className="od-unl">Unlimited</span>}</td>
                </tr>
              ))}
              <tr className="od-plain"><td><span className="od-var"><i className="od-sw od-sw-plain" />Plain</span></td><td><b>{pct(plain)}</b></td><td>–</td></tr>
            </tbody>
          </table>
          <p className="od-foot">Same on every rarity and in every pack. Limited variants are numbered in their own run (No. 7/50); once a place's run is gone, that variant comes out plain.</p>
        </div>
      </div>
    </section>
  )
}
