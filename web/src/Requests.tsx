// The Market's Requests tab (developer, 2026-12-05: "someone can post a card that they want and at what price, and
// someone can like offer them or counter offer a price"). Laid out as the "board" mock the developer picked: a grid of
// wanted cards like For sale; the ones you can fill are outlined in orange with "Sell for N" on the tile.
//   - Post a request: a place, which copy (any, plain, foil or a variant) and a price. The Stamps are set aside at once
//     (server: requests.ts), so selling to a request needs no answer from the requester.
//   - Counter: ask a different price for your copy. That's a trade request (Trades tab) carrying the request's id;
//     accepting it closes the request and gives the set-aside Stamps back first.
//   - Requests close after REQUEST_DAYS days, or when filled or cancelled; the Stamps come back.
// Styles in trades.css (.rq-*).
import { PlayerName } from './Showcase'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { imageUrl, regionName, TIERS, type Pool, type Tier, type Variant } from './data'
import { CardFace } from './Card'
import type { Owned } from './game'
import { TIER_HEX } from './Survey'
import { Cost, TwoStep } from './Market'
import { FINISHES, MAX_PRICE, MIN_PACKS_TO_SELL, MIN_PRICE, finishLabel, matches, REQUEST_DAYS, useCardPrices, useMyRequests, useRequests, type CardRequest, type Finish, type MarketCtx } from './marketData'
import type { Trade } from './tradeData'

const DAY = 86_400_000
const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
const left = (r: CardRequest, now: number) => {
  const ms = r.expiresAt - now
  return ms >= DAY ? `${Math.ceil(ms / DAY)} days left` : `${Math.max(1, Math.ceil(ms / 3_600_000))} h left`
}
/** The copy you'd sell to a request: not listed, unstarred first, plain before variants, the highest number first */
function bestCopy(r: CardRequest, owned: Owned[]): Owned | null {
  const fits = owned.filter((o) => o.id === r.cardId && o.pullId && !o.listing && matches(r.finish, o))
  fits.sort((a, b) => Number(!!a.fav) - Number(!!b.fav) || Number(!!(a.variant || a.foil)) - Number(!!(b.variant || b.foil)) || (b.serial ?? 0) - (a.serial ?? 0))
  return fits[0] ?? null
}

export interface Want { cardId: string; finish?: Finish }

export function Requests({ pool, m, owned, trades, want, preview, onNotice, onTrades }: {
  pool: Pool; m: MarketCtx; /** the player's cards */ owned: Owned[]; trades: Trade[] | null
  /** open the request form on this place (from "Request one" elsewhere) */ want?: Want | null
  /** dev preview only: made-up requests */ preview?: CardRequest[]
  onNotice: (s: string) => void; /** open the Trades tab (counter offers live there) */ onTrades: () => void
}) {
  const live = useRequests()
  const mineLive = useMyRequests(preview ? null : m.uid)
  const [now] = useState(() => Date.now())
  const all = useMemo(() => (preview ?? live)?.filter((r) => r.status === 'open' && r.expiresAt > now) ?? null, [preview, live, now])
  // Your own requests past their time: close them so the Stamps come back (the server also does it every hour)
  useEffect(() => {
    if (mineLive?.some((r) => r.status === 'open' && r.expiresAt <= Date.now())) void m.calls.sweepRequests().catch(() => {})
  }, [mineLive, m.calls])
  const [view, setView] = useState<'all' | 'fill' | 'mine'>('all')
  const [tier, setTier] = useState<Tier | null>(null)
  const [q, setQ] = useState('')
  const [form, setForm] = useState<Want | null>(want ?? null)
  const [counter, setCounter] = useState<string | null>(null)

  const fill = useMemo(() => new Map((all ?? []).filter((r) => r.uid !== m.uid).flatMap((r) => { const c = bestCopy(r, owned); return c ? [[r.id, c] as const] : [] })), [all, owned, m.uid])
  const mine = (all ?? []).filter((r) => r.uid === m.uid)
  // Counter offers waiting for you on your requests
  const offers = (id: string) => (trades ?? []).filter((t) => t.requestId === id && t.status === 'open' && t.to === m.uid && t.expiresAt > now).length
  const f = fold(q.trim())
  const shown = (all ?? []).filter((r) => (view === 'fill' ? fill.has(r.id) : view === 'mine' ? r.uid === m.uid : true)
    && (!tier || r.tier === tier) && (f.length < 2 || fold(pool.byId.get(r.cardId)?.label ?? '').includes(f)))
  // The ones you can fill first, then newest
  shown.sort((a, b) => Number(fill.has(b.id)) - Number(fill.has(a.id)))

  const sell = async (r: CardRequest, c: Owned) => {
    try {
      const got = await m.calls.fillRequest(r.id, c.pullId!)
      onNotice(`Sold ${pool.byId.get(r.cardId)?.label ?? 'the card'} to ${r.name ?? 'them'}. You got ${got.toLocaleString('en-US')} Stamps.`)
    } catch (e) { onNotice((e as Error).message) }
  }
  const canSell = m.opened >= MIN_PACKS_TO_SELL

  return (
    <>
      <div className="mk-tools rq-tools">
        <label className="at-field mk-find"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search requests" aria-label="Search requests" /></label>
        <div className="at-chips" role="group" aria-label="Show">
          {([['all', 'All'], ['fill', `I can fill · ${fill.size}`], ['mine', `Yours · ${mine.length}`]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={`press ${view === k ? 'on' : ''}`}>{label}</button>
          ))}
        </div>
        <div className="at-chips" role="group" aria-label="Rarity">
          {TIERS.map((t) => (
            <button key={t} onClick={() => setTier(tier === t ? null : t)} aria-pressed={tier === t} className={`press ${tier === t ? 'on' : ''}`}>
              <i className={`at-dot at-dot-${t.toLowerCase()}`} />{t}
            </button>
          ))}
        </div>
        <button className="mk-cta press rq-post" onClick={() => setForm({ cardId: '' })}>+ Post a request</button>
      </div>
      {m.held ? <p className="mk-intro tabular-nums"><Cost n={m.held} /> set aside for your requests. They come back if a request is cancelled or runs out.</p> : null}

      {!all ? <p className="mk-empty">Loading…</p> : !shown.length ? (
        <p className="mk-empty">{view === 'fill' ? "Nobody wants a card you have right now." : view === 'mine' ? 'You have no requests open. Post one for a place you want.'
          : f.length >= 2 || tier ? 'No requests match.' : 'No requests yet. Post the first: name a place and a price, and anyone who has it can sell it to you.'}</p>
      ) : (
        <ul className="rq-grid">
          {shown.map((r) => {
            const card = pool.byId.get(r.cardId)
            if (!card) return null
            const copy = fill.get(r.id), yours = r.uid === m.uid, n = yours ? offers(r.id) : 0
            return (
              <li key={r.id} className={`rq ${copy ? 'can' : ''} ${yours ? 'is-yours' : ''}`} style={{ '--t': TIER_HEX[r.tier] } as CSSProperties}>
                <span className="rq-card">{card.image ? <img src={imageUrl(card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>
                <div className="rq-body">
                  {copy ? <span className="rq-flag">You have one</span> : yours ? <span className="rq-flag rq-flag-yours">Your request</span> : null}
                  <b className="rq-name">{card.label}</b>
                  <span className="rq-what"><em>{r.tier}</em><span className={`rq-fin rq-fin-${r.finish}`}>{finishLabel(r.finish)}</span></span>
                  <span className="rq-price"><Cost n={r.price} /></span>
                  <span className="rq-meta">{yours ? 'You' : r.name ? <PlayerName name={r.name} /> : 'A player'} · {left(r, now)}</span>
                </div>
                {counter === r.id && copy ? (
                  <Counter r={r} copy={copy} m={m} onDone={(s) => { setCounter(null); if (s) onNotice(s) }} />
                ) : (
                  <div className="rq-acts">
                    {yours ? (
                      <>
                        {n ? <button className="mk-cta press" onClick={onTrades}>{n} {n === 1 ? 'offer' : 'offers'} in Trades</button> : null}
                        <TwoStep label="Cancel request" confirm="Tap again to cancel" className="mk-ghost press"
                          onGo={async () => { try { await m.calls.cancelRequest(r.id); onNotice(`Request cancelled. Your ${r.price.toLocaleString('en-US')} Stamps are back.`) } catch (e) { onNotice((e as Error).message) } }} />
                      </>
                    ) : copy ? (
                      <>
                        <TwoStep label={<>Sell for {r.price.toLocaleString('en-US')}</>} confirm={copy.serial != null ? `Sell #${copy.serial.toLocaleString('en-US')}?` : 'Tap again to sell'}
                          danger className="mk-buy press" disabled={!canSell} onGo={() => sell(r, copy)} />
                        <button className="mk-ghost press" disabled={!r.name || !canSell} onClick={() => setCounter(r.id)}>Counter</button>
                      </>
                    ) : (
                      <button className="mk-ghost press" onClick={() => setForm({ cardId: r.cardId, finish: r.finish })}>Request one too</button>
                    )}
                  </div>
                )}
                {copy && !canSell ? <p className="mk-small rq-note">Open {MIN_PACKS_TO_SELL - m.opened} more packs to sell to other players.</p> : null}
              </li>
            )
          })}
        </ul>
      )}
      {form ? <PostForm pool={pool} m={m} owned={owned} start={form} onClose={(s) => { setForm(null); if (s) { onNotice(s); setView('mine') } }} /> : null}
    </>
  )
}

/** Ask a different price for your copy: a trade request to the requester (they accept or decline it in Trades). */
function Counter({ r, copy, m, onDone }: { r: CardRequest; copy: Owned; m: MarketCtx; onDone: (s?: string) => void }) {
  const [price, setPrice] = useState(String(Math.round(r.price * 1.25)))
  const [busy, setBusy] = useState(false)
  const n = Number(price)
  const ok = Number.isInteger(n) && n >= MIN_PRICE && n <= MAX_PRICE && n !== r.price
  const send = async () => {
    setBusy(true)
    try {
      await m.calls.propose(r.name!, { give: [copy.pullId!], get: [], giveStamps: 0, getStamps: n, requestId: r.id })
      onDone(`Counter offer sent: your copy for ${n.toLocaleString('en-US')} Stamps. ${r.name} can accept it in Trades.`)
    } catch (e) { onDone((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="rq-counter" onSubmit={(e) => { e.preventDefault(); if (ok) void send() }}>
      <label className="at-field"><span className="sr-only">Your price in Stamps</span>
        <input autoFocus inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Your price in Stamps" />
      </label>
      <button className="mk-buy press" disabled={!ok || busy}>{busy ? 'Sending…' : 'Ask'}</button>
      <button type="button" className="mk-ghost press" onClick={() => onDone()}>Back</button>
    </form>
  )
}

/** Post a request (developer, 2026-12-05: "a bit larger, more visual, so you can like search for cards with their actual
 *  card art"): a big panel with the real card faces to pick from on the left, and the picked card, shown in the finish
 *  asked for, with which copy and the price on the right. With no search it browses the rarest places. */
const BROWSE = 48
const RANK: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }
export function PostForm({ pool, m, owned, start, onClose }: { pool: Pool; m: MarketCtx; owned: Owned[]; start: Want; onClose: (s?: string) => void }) {
  const [cardId, setCard] = useState(start.cardId)
  const [finish, setFinish] = useState<Finish>(start.finish ?? 'any')
  const [q, setQ] = useState('')
  const [tier, setTier] = useState<Tier | null>(null)
  const [price, setPrice] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const card = cardId ? pool.byId.get(cardId) : undefined
  const have = useMemo(() => new Set(owned.map((o) => o.id)), [owned])
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])
  const f = fold(q.trim())
  const found = useMemo(() => {
    const search = f.length >= 2
    const rows = pool.cards.filter((c) => (tier ? c.tier === tier : search || RANK[c.tier] >= 3) && (!search || fold(c.label).includes(f) || fold(regionName(pool, c.region)).includes(f)))
    if (!search) rows.sort((a, b) => RANK[b.tier] - RANK[a.tier] || a.num - b.num)
    else rows.sort((a, b) => Number(!fold(a.label).startsWith(f)) - Number(!fold(b.label).startsWith(f)) || a.num - b.num)
    return { rows: rows.slice(0, BROWSE), more: rows.length > BROWSE ? rows.length - BROWSE : 0 }
  }, [f, tier, pool])
  const n = Number(price)
  const ok = !!card && Number.isInteger(n) && n >= MIN_PRICE && n <= MAX_PRICE && n <= m.stamps
  const post = async () => {
    setBusy(true); setMsg('')
    try { await m.calls.postRequest(card!.id, finish, n); onClose(`Request posted for ${card!.label}. ${n.toLocaleString('en-US')} Stamps are set aside.`) } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const look = finish === 'any' || finish === 'plain' ? {} : finish === 'foil' ? { foil: true } : { variant: finish as Variant }
  // At the top of the game's root (a portal, keeping its colours and fonts), so the side rail and the phone's bottom bar don't draw over it
  return createPortal(
    <div className="rq-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="rq-dialog rq-big" role="dialog" aria-modal="true" aria-label="Post a request" onSubmit={(e) => { e.preventDefault(); if (ok) void post() }}>
        <section className="rq-browse" aria-label="Pick a place">
          <header className="rq-dh"><h2>Post a request</h2></header>
          <div className="rq-find">
            <label className="at-field"><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search places or regions" aria-label="Search for a place" /></label>
            <div className="at-chips" role="group" aria-label="Rarity">
              {TIERS.map((t) => (
                <button type="button" key={t} onClick={() => setTier(tier === t ? null : t)} aria-pressed={tier === t} className={`press ${tier === t ? 'on' : ''}`}>
                  <i className={`at-dot at-dot-${t.toLowerCase()}`} />{t}
                </button>
              ))}
            </div>
          </div>
          <p className="mk-small rq-browse-note">{f.length >= 2 ? (found.rows.length ? `${found.rows.length + found.more} ${found.rows.length + found.more === 1 ? 'place' : 'places'}${found.more ? `, showing the first ${BROWSE}. Type more to narrow it down.` : ''}` : 'No place by that name.')
            : tier ? `${tier} places. Search to find a particular one.` : 'The rarest places. Search for any of 86,371.'}</p>
          <ul className="rq-cards">
            {found.rows.map((c) => (
              <li key={c.id}>
                <button type="button" className={`rq-cardpick press ${c.id === cardId ? 'on' : ''}`} onClick={() => setCard(c.id)} aria-pressed={c.id === cardId} aria-label={`${c.label}, ${c.tier}`}>
                  <span className="aspect-[5/7] block"><CardFace pool={pool} card={c} serial={null} size="sm" /></span>
                  {have.has(c.id) ? <span className="rq-have">In your Atlas</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <aside className="rq-side">
          <button type="button" className="rq-x press" onClick={() => onClose()} aria-label="Close">×</button>
          {card ? (
            <>
              <div className="rq-big-card"><CardFace pool={pool} card={card} serial={null} size="md" {...look} /></div>
              <div className="rq-side-name">
                <b>{card.label}</b>
                <span className="rq-what" style={{ '--t': TIER_HEX[card.tier] } as CSSProperties}><em>{card.tier}</em> · {regionName(pool, card.region)}{have.has(card.id) ? ' · in your Atlas' : ''}</span>
                <PriceHint cardId={card.id} />
              </div>
            </>
          ) : <div className="rq-big-card rq-empty-card"><span>Pick a place</span></div>}

          <div className="rq-field"><span className="rq-lbl">Which copy</span>
            <div className="at-chips rq-fins" role="group" aria-label="Which copy">
              {FINISHES.map((x) => <button type="button" key={x} onClick={() => setFinish(x)} aria-pressed={finish === x} className={`press ${finish === x ? 'on' : ''}`}>{finishLabel(x)}</button>)}
            </div>
          </div>

          <div className="rq-field"><span className="rq-lbl">Your offer</span>
            <label className="at-field rq-amount"><input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))} placeholder={`From ${MIN_PRICE}`} aria-label="Your offer in Stamps" /><span>Stamps</span></label>
            {n > m.stamps ? <p className="mk-small">You have {m.stamps.toLocaleString('en-US')} Stamps to offer.</p> : null}
          </div>

          <p className="mk-small rq-how">{ok ? <>The <Cost n={n} /> are set aside now.</> : 'Your offer is set aside when you post.'} Anyone with a matching copy can sell it to you at once
            (they get your offer less the 5% fee), or send a counter offer to Trades. Open for {REQUEST_DAYS} days; cancel any time for your Stamps back.</p>
          {msg ? <p className="mk-note rq-msg" role="status">{msg}</p> : null}
          <button className="mk-cta press rq-go" disabled={!ok || busy}>{busy ? 'Posting…' : !card ? 'Pick a place first' : ok ? <>Post request · {n.toLocaleString('en-US')}</> : 'Post request'}</button>
        </aside>
      </form>
    </div>,
    document.querySelector('.atlas-root') ?? document.body,
  )
}

/** What the place goes for on the market, to price a request */
function PriceHint({ cardId }: { cardId: string }) {
  const p = useCardPrices(cardId)
  if (!p) return <span className="mk-small">Loading prices…</span>
  const bits = [p.sales[0] ? `Last sold for ${p.sales[0].price.toLocaleString('en-US')}` : 'No sales yet', p.lowest ? `cheapest for sale ${p.lowest.price.toLocaleString('en-US')}` : 'none for sale']
  return <span className="mk-small">{bits.join(' · ')}</span>
}
