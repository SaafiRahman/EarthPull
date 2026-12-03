// The market (Decisions 2026-12-03): browse and buy other players' cards for Stamps, list your own from the card view
// (SellBox). Listings are anonymous (developer, 2026-12-03: no usernames for now). Real game only; the browser demo has
// no other players.
import { useEffect, useMemo, useState } from 'react'
import { CardFace } from './Card'
import { TIERS, VARIANT_LABEL, type Pool, type Tier, type Variant } from './data'
import type { Copy } from './Collection'
import { DAY_MS, PACK_ART, PRICES, featured, rotation, type PackSpec } from './shop'
import { PackFace } from './Pack'
import { MAX_PRICE, MIN_PACKS_TO_SELL, MIN_PRICE, fee, fmtStamps, useCardPrices, useListings, useMarket, useMyListings, type Listing, type MarketCtx } from './marketData'

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
const serialText = (l: { serial: number | null; foil: boolean; variant?: Variant }) =>
  [l.serial != null ? `#${l.serial.toLocaleString('en-US')}` : null, l.foil ? 'Foil' : null, l.variant ? VARIANT_LABEL[l.variant] : null].filter(Boolean).join(' · ')

/** A button that needs a second tap within a few seconds (the page builds its own confirmation). */
function TwoStep({ label, confirm, onGo, disabled, className }: { label: string; confirm: string; onGo: () => Promise<void>; disabled?: boolean; className?: string }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t) }, [sure])
  return (
    <button disabled={disabled || busy} className={className}
      onClick={() => { if (!sure) { setSure(true); return } setBusy(true); setSure(false); void onGo().finally(() => setBusy(false)) }}>
      {busy ? 'Working…' : sure ? confirm : label}
    </button>
  )
}

/** The card view's selling section: list one of your copies, see what the card sells for, cancel a listing. */
export function SellBox({ cardId, copies }: { cardId: string; copies: Copy[] }) {
  const m = useMarket()
  const prices = useCardPrices(cardId)
  const free = copies.filter((c) => !c.listing)
  const [picked, setPick] = useState('')
  const pick = free.some((c) => c.pullId === picked) ? picked : free[0]?.pullId ?? '' // the picked copy, or the lowest free one
  const [price, setPrice] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const listed = copies.filter((c) => c.listing)
  if (!m || !copies.length) return null
  const n = Number(price)
  const ok = Number.isInteger(n) && n >= MIN_PRICE && n <= MAX_PRICE

  const list = async () => {
    setMsg(''); setBusy(true)
    try { await m.calls.list(pick, n); setPrice(''); setMsg('Listed. It stays in your Atlas until someone buys it.') } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const left = MIN_PACKS_TO_SELL - m.opened
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-ground/40 p-4" aria-label="Sell">
      <h3 className="font-display text-lg font-bold">Market</h3>
      {prices ? (
        <div className="text-sm text-muted">
          {prices.lowest ? <p>Cheapest for sale: <b className="text-ink">{fmtStamps(prices.lowest.price)}</b>{serialText(prices.lowest) ? ` (${serialText(prices.lowest)})` : ''}</p> : <p>Nobody is selling this card right now.</p>}
          {prices.sales.length ? (
            <p>Last sold: {prices.sales.map((s) => `${s.price.toLocaleString('en-US')}${s.foil ? ' (foil)' : ''}`).join(', ')} Stamps</p>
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
                  <select value={pick} onChange={(e) => setPick(e.target.value)} className="rounded-lg border border-line bg-ground px-2 py-1">
                    {free.map((c) => <option key={c.pullId} value={c.pullId}>{c.serial != null ? `#${c.serial.toLocaleString('en-US')}` : 'Unnumbered'}</option>)}
                  </select>
                </label>
              ) : null}
              <div className="flex gap-2">
                <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Price in Stamps"
                  placeholder="Price in Stamps" className="min-w-0 flex-1 rounded-xl border border-line bg-ground px-3 py-2" />
                <button disabled={!ok || busy || !pick} className="btn-gold rounded-xl px-4 font-display font-extrabold disabled:opacity-50">{busy ? 'Listing…' : 'List for sale'}</button>
              </div>
              <p className="text-xs text-muted">{ok ? `You get ${fmtStamps(n - fee(n))} when it sells (5% fee).` : `From ${MIN_PRICE} Stamps.`}</p>
            </form>
          ) : null}
      {msg ? <p className="text-sm" role="status">{msg}</p> : null}
    </section>
  )
}

/** The market panel: the pack shop, everyone's cards for sale, and yours. `onBuy` opens a bought pack (App.tsx). */
export function Market({ pool, onClose, onBuy, start = 'packs' }: { pool: Pool; onClose: () => void; onBuy: (spec: PackSpec) => void; start?: 'packs' | 'buy' | 'mine' }) {
  const m = useMarket()
  const [tab, setTab] = useState<'packs' | 'buy' | 'mine'>(start)
  const [tier, setTier] = useState<Tier | null>(null)
  const [q, setQ] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])
  // A name search becomes a list of card ids (the 30 best-known matches; Firestore takes at most 30 at once)
  const ids = useMemo(() => {
    const f = fold(q.trim())
    if (f.length < 2) return null
    return pool.cards.filter((c) => fold(c.label).includes(f)).sort((a, b) => a.num - b.num).slice(0, 30).map((c) => c.id)
  }, [q, pool])
  const rows = useListings({ tier: ids ? null : tier, cardIds: ids })
  const shown = rows && ids && tier ? rows.filter((r) => r.tier === tier) : rows
  if (!m) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ground/85 p-0 backdrop-blur-sm sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="mk-title" onClick={(e) => e.stopPropagation()}
        className="rise flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden border border-line bg-panel sm:h-[92vh] sm:rounded-2xl">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4">
          <h2 id="mk-title" className="font-display text-2xl font-extrabold">Market</h2>
          <span className="rounded-full border border-line px-3 py-1 text-sm font-semibold tabular-nums">{fmtStamps(m.stamps)}</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto grid h-10 w-10 place-items-center rounded-full border border-line text-muted hover:text-ink">×</button>
        </header>
        <nav className="flex gap-2 px-5 pt-3" aria-label="Market sections">
          {([['packs', 'Packs'], ['buy', 'Cards for sale'], ['mine', 'Your listings']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === k ? 'btn-gold' : 'border border-line text-muted hover:text-ink'}`}>{label}</button>
          ))}
        </nav>
        {notice ? <p className="mx-5 mt-3 text-sm" role="status">{notice}</p> : null}

        {tab === 'packs' ? <Shop pool={pool} m={m} onBuy={onBuy} /> : tab === 'buy' ? (
          <>
            <div className="flex flex-wrap items-center gap-2 px-5 py-3">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place" aria-label="Search the market"
                className="min-w-48 flex-1 rounded-xl border border-line bg-ground px-3 py-2" />
              {[null, ...[...TIERS].reverse()].map((t) => (
                <button key={t ?? 'all'} onClick={() => setTier(t)} aria-pressed={tier === t}
                  className={`rounded-full px-3 py-1 text-sm ${tier === t ? 'bg-ink text-ground' : 'border border-line text-muted hover:text-ink'}`}>{t ?? 'All'}</button>
              ))}
            </div>
            <Grid pool={pool} rows={shown} empty={ids ? 'Nobody is selling a place by that name.' : 'Nothing for sale here yet. List a card from your Atlas to be the first.'}
              render={(l) => l.sellerUid === m.uid ? <p className="text-sm text-muted">Your listing</p> : (
                <div className="flex flex-col gap-1">
                  <TwoStep label={`Buy · ${fmtStamps(l.price)}`} confirm="Tap again to buy" disabled={m.stamps < l.price}
                    className="btn-gold w-full rounded-xl px-3 py-2 font-display font-extrabold disabled:opacity-50"
                    onGo={async () => { try { await m.calls.buy(l.id); setNotice(`Bought ${pool.byId.get(l.cardId)?.label ?? 'the card'}. It's in your Atlas and on your map.`) } catch (e) { setNotice((e as Error).message) } }} />
                  {m.stamps < l.price ? <p className="text-xs text-muted">You need {fmtStamps(l.price - m.stamps)} more</p> : null}
                  <Report id={l.id} onDone={setNotice} />
                </div>
              )} />
          </>
        ) : <Mine pool={pool} m={m} onNotice={setNotice} />}
      </div>
    </div>
  )
}

function Mine({ pool, m, onNotice }: { pool: Pool; m: MarketCtx; onNotice: (s: string) => void }) {
  const rows = useMyListings(m.uid)
  return (
    <>
      <p className="px-5 pt-3 text-sm text-muted">To sell a card, open it in your Atlas or on the map and set a price. Sales pay you the price minus a 5% fee.</p>
      <Grid pool={pool} rows={rows} empty="You have nothing listed."
        render={(l) => (
          <TwoStep label="Take it down" confirm="Tap again to cancel" className="w-full rounded-xl border border-line px-3 py-2 font-semibold text-muted hover:text-ink"
            onGo={async () => { try { await m.calls.cancel(l.id); onNotice('Listing taken down. The card is yours to use again.') } catch (e) { onNotice((e as Error).message) } }} />
        )} />
    </>
  )
}

function Grid({ pool, rows, empty, render }: { pool: Pool; rows: Listing[] | null; empty: string; render: (l: Listing) => React.ReactNode }) {
  if (!rows) return <p className="p-5 text-muted">Loading…</p>
  if (!rows.length) return <p className="p-5 text-muted">{empty}</p>
  return (
    <ul className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] content-start gap-4 overflow-y-auto p-5">
      {rows.map((l) => {
        const card = pool.byId.get(l.cardId)
        if (!card) return null
        return (
          <li key={l.id} className="flex flex-col gap-2">
            <div className="aspect-[5/7]"><CardFace pool={pool} card={card} serial={l.serial} foil={l.foil} variant={l.variant} size="sm" /></div>
            <div>
              <p className="truncate font-semibold" title={card.label}>{card.label}</p>
              <p className="truncate text-xs text-muted">{[l.tier, serialText(l)].filter(Boolean).join(' · ')}</p>
            </div>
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
  if (!open) return <button onClick={() => setOpen(true)} className="self-start text-xs text-muted underline">Report</button>
  const send = async (reason: 'price' | 'other') => {
    setOpen(false)
    try { await m.calls.report(id, reason); onDone('Thanks, the report was sent.') } catch (e) { onDone((e as Error).message) }
  }
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      <span className="text-muted">Report:</span>
      <button onClick={() => void send('price')} className="underline">scam price</button>
      <button onClick={() => void send('other')} className="underline">other</button>
    </div>
  )
}

/** The pack shop (developer, 2026-12-03): the normal pack and an extra local pack always, plus three featured area or
 *  country packs that change every day. Each pays its 20 Stamps back when opened, like every pack. */
function Shop({ pool, m, onBuy }: { pool: Pool; m: MarketCtx; onBuy: (spec: PackSpec) => void }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const today = rotation(now)
  const left = DAY_MS - (now % DAY_MS)
  const h = Math.floor(left / 3_600_000), min = Math.floor((left % 3_600_000) / 60_000)
  const tile = (key: string, title: string, blurb: string, spec: PackSpec, price: number, art: number, local = false) => (
    <li key={key} className="flex flex-col gap-3 rounded-2xl border border-line bg-ground/40 p-4">
      <div className="mx-auto w-24"><PackFace kind={local ? 'local' : 'normal'} art={art} /></div>
      <div className="flex-1">
        <h3 className="font-display text-lg font-bold">{title}</h3>
        <p className="text-sm text-muted">{blurb}</p>
      </div>
      <TwoStep label={`Buy · ${fmtStamps(price)}`} confirm="Tap again to buy" disabled={m.stamps < price}
        className="btn-gold w-full rounded-xl px-3 py-2 font-display font-extrabold disabled:opacity-50" onGo={async () => onBuy(spec)} />
    </li>
  )
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4'
  return (
    <div className="flex-1 overflow-y-auto p-5">
      <p className="mb-4 text-sm text-muted">Bought packs open straight away and pay their 20 Stamps back, like every pack.
        {m.stamps < PRICES.normal ? ` You need ${fmtStamps(PRICES.normal - m.stamps)} more for a pack: open your free packs or sell a card.` : ''}</p>
      <ul className={grid}>
        {tile('normal', 'Pack', 'Five places from anywhere in North America.', { type: 'normal' }, PRICES.normal, 0)}
        {tile('local', 'Local pack', 'Five places near where you are, on top of your free one each day. Needs your location.', { type: 'local' }, PRICES.local, 0, true)}
      </ul>
      <div className="mb-3 mt-6 flex flex-wrap items-baseline gap-3">
        <h3 className="font-display text-lg font-bold">Today's packs</h3>
        <span className="text-sm text-muted tabular-nums">New packs in {h > 0 ? `${h}h ` : ''}{min}m</span>
      </div>
      <ul className={grid}>
        {today.map((r) => { const f = featured(pool, r); return tile(r.id, f.name, f.blurb, r, PRICES[r.type], PACK_ART[r.id] ?? 0) })}
      </ul>
    </div>
  )
}
