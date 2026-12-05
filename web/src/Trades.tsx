// Trading (developer, 2026-12-04: "add trading and trade requests to the game"). A page beside the side rail with three
// tabs: Requests (to you, from you, past ones), New trade (pick a player, the cards each side gives, Stamps on one side)
// and Friends. "Trade" on a market listing opens New trade with that card asked for; Counter opens it with the request
// turned around. The server (functions/src/trades.ts) checks everything again; this page only builds the offer.
import { useEffect, useMemo, useState } from 'react'
import { CardFace } from './Card'
import { TIERS, VARIANT_LABEL, type Pool } from './data'
import type { GameState } from './game'
import { StampsChip } from './Hud'
import { Cost, TwoStep } from './Market'
import { useMarket, type MarketCtx } from './marketData'
import type { OfferIn, TradeCard } from './remote'
import { MAX_CARDS_A_SIDE, TRADE_DAYS, live, otherOf, useFriends, useTrades, type Friendship, type Trade } from './tradeData'
import './pages.css'
import './trades.css'

/** What New trade starts with: a player, cards asked for (from a market listing), or a request to counter */
export interface Draft { to: string; get?: string[]; counter?: Trade }
type Tab = 'requests' | 'new' | 'friends'

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
const rank = (t: string) => TIERS.indexOf(t as (typeof TIERS)[number])
const label = (c: Pick<TradeCard, 'serial' | 'foil' | 'variant'>) =>
  [c.serial != null ? `#${c.serial.toLocaleString('en-US')}` : null, c.foil ? 'Foil' : null, c.variant ? VARIANT_LABEL[c.variant] : null].filter(Boolean).join(' · ')
const left = (ms: number) => { const h = Math.max(1, Math.round(ms / 3_600_000)); return h >= 36 ? `${Math.round(h / 24)} days left` : `${h} h left` }

export function Trades({ pool, state, onClose, onPacks, draft, preview }: { pool: Pool; state: GameState; onClose: () => void; onPacks: () => void; draft?: Draft | null; /** dev preview only: made-up requests and friends */ preview?: { trades: Trade[]; friends: Friendship[] } }) {
  const m = useMarket()
  const real = useTrades(preview ? null : m?.uid ?? null)
  const realFriends = useFriends(preview ? null : m?.uid ?? null)
  const trades = preview?.trades ?? real
  const friends = preview?.friends ?? realFriends
  const [tab, setTab] = useState<Tab>(draft ? 'new' : 'requests')
  const [start, setStart] = useState<Draft | null>(draft ?? null)
  const [n, setN] = useState(0) // a new draft remounts the builder
  const [notice, setNotice] = useState('')
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])
  if (!m) return null
  const begin = (d: Draft) => { setStart(d); setTab('new'); setN((x) => x + 1); setNotice('') }
  const incoming = trades?.filter((t) => t.to === m.uid && live(t)) ?? []

  return (
    <div className="h-page" aria-label="Trades">
      <div className="h-page-in">
        <header className="h-page-head mk-head">
          <div className="flex-1"><h1>Trades</h1><p>Swap cards with other players. Add Stamps to even out a trade.</p></div>
          <StampsChip stamps={m.stamps} onClick={onPacks} />
        </header>
        <nav className="mk-tabs" aria-label="Trade sections">
          {([['requests', 'Requests'], ['new', 'New trade'], ['friends', 'Friends']] as const).map(([k, l]) => (
            <button key={k} onClick={() => { if (k === 'new' && tab !== 'new') { setStart(null); setN((x) => x + 1) } setTab(k) }} aria-pressed={tab === k} className={tab === k ? 'on' : ''}>
              {l}{k === 'requests' && incoming.length ? <span className="tr-badge">{incoming.length}</span> : null}
            </button>
          ))}
        </nav>
        {notice ? <p className="mk-note" role="status">{notice}</p> : null}
        {tab === 'requests' ? <Requests pool={pool} m={m} trades={trades} onCounter={(t) => begin({ to: t.fromName ?? '', counter: t })} onNotice={setNotice} />
          : tab === 'new' ? <Builder key={n} pool={pool} m={m} state={state} start={start} friends={friends}
            onSent={(msg) => { setNotice(msg); setStart(null); setTab('requests') }} />
            : <Friends m={m} rows={friends} onTrade={(name) => begin({ to: name })} />}
      </div>
    </div>
  )
}

// ---- Requests ----

function Requests({ pool, m, trades, onCounter, onNotice }: { pool: Pool; m: MarketCtx; trades: Trade[] | null; onCounter: (t: Trade) => void; onNotice: (s: string) => void }) {
  if (!trades) return <p className="mk-empty">Loading…</p>
  const now = Date.now()
  const toMe = trades.filter((t) => t.to === m.uid && live(t, now))
  const fromMe = trades.filter((t) => t.from === m.uid && live(t, now))
  const past = trades.filter((t) => !live(t, now)).slice(0, 20)
  const act = (fn: () => Promise<void>, done: string) => async () => { try { await fn(); onNotice(done) } catch (e) { onNotice((e as Error).message) } }
  return (
    <>
      <section className="tr-sec">
        <h2 className="pk-h">Sent to you</h2>
        {toMe.length ? toMe.map((t) => (
          <Row key={t.id} pool={pool} t={t} me={m.uid}>
            <TwoStep label="Accept" confirm="Tap again to trade" className="mk-cta press" disabled={m.stamps < t.getStamps}
              onGo={act(() => m.calls.answerTrade(t.id, 'accept'), 'Traded. The new cards are in your Atlas and on your map.')} />
            <button className="mk-ghost press" onClick={() => onCounter(t)}>Counter</button>
            <TwoStep label="Decline" confirm="Tap again to decline" className="mk-ghost press" onGo={act(() => m.calls.answerTrade(t.id, 'decline'), 'Declined.')} />
            {m.stamps < t.getStamps ? <p className="mk-small">You need <Cost n={t.getStamps - m.stamps} /> more to accept</p> : null}
          </Row>
        )) : <p className="mk-empty tr-empty">No requests waiting for you. Trade requests from other players show up here.</p>}
      </section>
      <section className="tr-sec">
        <h2 className="pk-h">Sent by you</h2>
        {fromMe.length ? fromMe.map((t) => (
          <Row key={t.id} pool={pool} t={t} me={m.uid}>
            <span className="mk-small">Waiting for {t.toName ?? 'them'}</span>
            <TwoStep label="Cancel" confirm="Tap again to cancel" className="mk-ghost press" onGo={act(() => m.calls.answerTrade(t.id, 'cancel'), 'Request cancelled.')} />
          </Row>
        )) : <p className="mk-empty tr-empty">Nothing sent. Start one from New trade, a friend, or a card on the market.</p>}
      </section>
      {past.length ? (
        <section className="tr-sec">
          <h2 className="pk-h">Earlier</h2>
          {past.map((t) => <Row key={t.id} pool={pool} t={t} me={m.uid} past />)}
        </section>
      ) : null}
    </>
  )
}

const ENDED: Record<string, string> = { accepted: 'Traded', declined: 'Declined', cancelled: 'Cancelled', countered: 'Countered', failed: "Didn't go through", expired: 'Expired', open: 'Expired' }

/** One request from my side: what I give, what I get, and its buttons */
function Row({ pool, t, me, past, children }: { pool: Pool; t: Trade; me: string; past?: boolean; children?: React.ReactNode }) {
  const mine = t.from === me
  const other = (mine ? t.toName : t.fromName) ?? 'A player'
  const [give, get] = mine ? [t.give, t.get] : [t.get, t.give]
  const [giveS, getS] = mine ? [t.giveStamps, t.getStamps] : [t.getStamps, t.giveStamps]
  return (
    <article className={`tr-row ${past ? 'is-past' : ''}`}>
      <header className="tr-row-head">
        <b>{mine ? <>To {other}</> : <>From {other}</>}</b>
        {t.counterOf ? <span className="tr-tag">Counter offer</span> : null}
        <span className="mk-small">{past ? ENDED[t.status] + (t.status === 'failed' && t.reason ? `: ${t.reason}` : '') : left(t.expiresAt - Date.now())}</span>
      </header>
      <div className="tr-sides">
        <Side pool={pool} title="You give" cards={give} stamps={giveS} />
        <span className="tr-arrow" aria-hidden>⇄</span>
        <Side pool={pool} title="You get" cards={get} stamps={getS} />
      </div>
      {children ? <div className="tr-actions">{children}</div> : null}
    </article>
  )
}

function Side({ pool, title, cards, stamps }: { pool: Pool; title: string; cards: TradeCard[]; stamps: number }) {
  return (
    <div className="tr-side">
      <h3>{title}</h3>
      <ul className="tr-cards">
        {cards.map((c) => { const card = pool.byId.get(c.cardId); return card ? (
          <li key={c.pullId} title={`${card.label}${label(c) ? ` (${label(c)})` : ''}`}>
            <div className="aspect-[5/7]"><CardFace pool={pool} card={card} serial={c.serial} foil={c.foil} variant={c.variant} size="sm" /></div>
          </li>
        ) : null })}
        {stamps ? <li className="tr-stamps"><Cost n={stamps} /></li> : null}
        {!cards.length && !stamps ? <li className="mk-small">Nothing</li> : null}
      </ul>
    </div>
  )
}

// ---- New trade ----

function Builder({ pool, m, state, start, friends, onSent }: { pool: Pool; m: MarketCtx; state: GameState; start: Draft | null; friends: Friendship[] | null; onSent: (msg: string) => void }) {
  const c = start?.counter
  // A counter is the request turned around: I give what they asked for, I get what they offered
  const [to, setTo] = useState(start?.to ?? '')
  const [them, setThem] = useState<{ name: string; cards: TradeCard[] } | null>(null)
  const [give, setGive] = useState<string[]>(c ? c.get.map((x) => x.pullId) : [])
  const [get, setGet] = useState<string[]>(c ? c.give.map((x) => x.pullId) : start?.get ?? [])
  const [stamps, setStamps] = useState(c ? String(c.giveStamps || c.getStamps || '') : '')
  const [stampSide, setStampSide] = useState<'give' | 'get'>(c && c.getStamps ? 'give' : 'get')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async (name: string) => {
    if (!name.trim()) return
    setMsg(''); setBusy(true)
    try { const r = await m.calls.playerCards(name.trim()); setThem(r); setTo(r.name); if (r.name.toLowerCase() !== (start?.to ?? '').toLowerCase()) setGet([]) } catch (e) { setThem(null); setMsg((e as Error).message) } finally { setBusy(false) }
  }
  useEffect(() => { if (start?.to) void load(start.to) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const mine = useMemo<TradeCard[]>(() => state.owned.flatMap((o) => {
    const card = pool.byId.get(o.id)
    return o.pullId && card ? [{ pullId: o.pullId, cardId: o.id, tier: card.tier, serial: o.serial, foil: !!o.foil, variant: o.variant, listed: !!o.listing }] : []
  }), [state.owned, pool])

  const n = Number(stamps || 0)
  const stampsOk = Number.isInteger(n) && n >= 0 && n <= 1_000_000 && (stampSide === 'get' || n <= m.stamps)
  const ready = !!them && (give.length + get.length > 0) && stampsOk && !busy
  const offer: OfferIn = { give, get, giveStamps: stampSide === 'give' ? n : 0, getStamps: stampSide === 'get' ? n : 0 }
  const send = async () => {
    if (!them) return
    setMsg(''); setBusy(true)
    try {
      if (c) await m.calls.counter(c.id, offer); else await m.calls.propose(them.name, offer)
      onSent(`${c ? 'Counter offer' : 'Trade request'} sent to ${them.name}. It stays open for ${TRADE_DAYS} days.`)
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const pals = friends?.filter((f) => f.status === 'friends').map((f) => otherOf(f, m.uid).name).filter((x): x is string => !!x) ?? []

  return (
    <div className="tr-build">
      {c ? <p className="mk-intro">Counter offer to <b>{c.fromName}</b>: change what each of you gives, then send it back. Their request closes when you send.</p> : (
        <form className="tr-to" onSubmit={(e) => { e.preventDefault(); void load(to) }}>
          <label className="at-field tr-name"><input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Username" aria-label="Trade with (username)" autoCapitalize="off" spellCheck={false} /></label>
          <button className="at-btn press" disabled={busy || to.trim().length < 3}>{busy && !them ? 'Looking…' : 'Find'}</button>
          {pals.length ? <div className="at-chips tr-pals" role="group" aria-label="Friends">{pals.map((p) => <button type="button" key={p} className={`press ${them?.name === p ? 'on' : ''}`} onClick={() => void load(p)}>{p}</button>)}</div> : null}
        </form>
      )}
      {msg ? <p className="mk-note" role="alert">{msg}</p> : null}
      {them ? (
        <>
          <div className="tr-pick-grid">
            <Picker pool={pool} title="You give" cards={mine} picked={give} onPick={setGive} empty="You have no cards yet." />
            <Picker pool={pool} title={`You get from ${them.name}`} cards={them.cards} picked={get} onPick={setGet} empty={`${them.name} has no cards yet.`} />
          </div>
          <section className="tr-stamp-box">
            <h3>Stamps <span className="mk-small">(optional, on one side)</span></h3>
            <div className="tr-stamp-row">
              <div className="at-chips" role="group" aria-label="Who adds Stamps">
                <button type="button" className={`press ${stampSide === 'give' ? 'on' : ''}`} onClick={() => setStampSide('give')}>I add</button>
                <button type="button" className={`press ${stampSide === 'get' ? 'on' : ''}`} onClick={() => setStampSide('get')}>I ask for</button>
              </div>
              <input className="sell-in tr-stamp-in" inputMode="numeric" value={stamps} onChange={(e) => setStamps(e.target.value.replace(/[^0-9]/g, ''))} placeholder="0" aria-label="Stamps" />
            </div>
            {stampSide === 'give' && n > m.stamps ? <p className="mk-small">You have <Cost n={m.stamps} />.</p> : null}
          </section>
          <footer className="tr-send">
            <p className="mk-small">{give.length + get.length ? `You give ${give.length} card${give.length === 1 ? '' : 's'}${offer.giveStamps ? ` and ${offer.giveStamps.toLocaleString('en-US')} Stamps` : ''}; you get ${get.length} card${get.length === 1 ? '' : 's'}${offer.getStamps ? ` and ${offer.getStamps.toLocaleString('en-US')} Stamps` : ''}.` : 'Pick at least one card.'} Cards stay yours until they accept.</p>
            <button className="mk-cta press" disabled={!ready} onClick={() => void send()}>{busy ? 'Sending…' : c ? 'Send counter offer' : 'Send trade request'}</button>
          </footer>
        </>
      ) : !c ? <p className="mk-intro">Type a player's username, or pick a friend, to see their cards. You can also start a trade from any card on the Market.</p> : null}
    </div>
  )
}

const SHOW = 48 // cards shown at once in a picker; search to find the rest

/** A searchable grid of cards to tick, up to MAX_CARDS_A_SIDE */
function Picker({ pool, title, cards, picked, onPick, empty }: { pool: Pool; title: string; cards: TradeCard[]; picked: string[]; onPick: (ids: string[]) => void; empty: string }) {
  const [q, setQ] = useState('')
  // Cards picked when the picker opened (a counter offer, a market listing) come first; later ticks don't move anything
  const [first] = useState(() => new Set(picked))
  const list = useMemo(() => {
    const f = fold(q.trim())
    const name = (x: TradeCard) => pool.byId.get(x.cardId)?.label ?? ''
    return cards.filter((x) => !f || fold(name(x)).includes(f))
      .sort((a, b) => Number(first.has(b.pullId)) - Number(first.has(a.pullId)) || rank(b.tier) - rank(a.tier) || name(a).localeCompare(name(b)))
  }, [cards, q, pool, first])
  const toggle = (id: string) => onPick(picked.includes(id) ? picked.filter((x) => x !== id) : picked.length >= MAX_CARDS_A_SIDE ? picked : [...picked, id])
  return (
    <section className="tr-pick" aria-label={title}>
      <header className="tr-pick-head">
        <h3>{title}</h3><span className="mk-small">{picked.length}/{MAX_CARDS_A_SIDE}</span>
      </header>
      <label className="at-field"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${cards.length.toLocaleString('en-US')} cards`} aria-label={`Search: ${title}`} /></label>
      {!cards.length ? <p className="mk-empty">{empty}</p> : (
        <ul className="tr-pick-cards">
          {list.slice(0, SHOW).map((x) => {
            const card = pool.byId.get(x.cardId)
            if (!card) return null
            const on = picked.includes(x.pullId)
            return (
              <li key={x.pullId}>
                <button type="button" className={`tr-pick-card press ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(x.pullId)}
                  disabled={!on && picked.length >= MAX_CARDS_A_SIDE} title={card.label}>
                  <div className="aspect-[5/7]"><CardFace pool={pool} card={card} serial={x.serial} foil={x.foil} variant={x.variant} size="sm" /></div>
                  <span className="tr-pick-meta">{label(x) || card.tier}{x.listed ? ' · Listed' : ''}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {list.length > SHOW ? <p className="mk-small">Showing {SHOW} of {list.length.toLocaleString('en-US')}. Search to find the others.</p> : null}
    </section>
  )
}

// ---- Friends ----

function Friends({ m, rows, onTrade }: { m: MarketCtx; rows: Friendship[] | null; onTrade: (name: string) => void }) {
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setMsg(''); setBusy(true)
    try { const r = await m.calls.addFriend(name.trim()); setMsg(r === 'friends' ? `You and ${name.trim()} are friends now.` : `Friend request sent to ${name.trim()}.`); setName('') } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const act = (fn: () => Promise<void>, done: string) => async () => { try { await fn(); setMsg(done) } catch (e) { setMsg((e as Error).message) } }
  const people = (rows ?? []).map((f) => ({ f, ...otherOf(f, m.uid) }))
  const asked = people.filter((p) => p.f.status === 'pending' && p.f.from !== m.uid)
  const sent = people.filter((p) => p.f.status === 'pending' && p.f.from === m.uid)
  const pals = people.filter((p) => p.f.status === 'friends').sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
  return (
    <div className="tr-friends">
      <form className="tr-to" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 3) void add() }}>
        <label className="at-field tr-name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Username" aria-label="Add a friend by username" autoCapitalize="off" spellCheck={false} /></label>
        <button className="at-btn press" disabled={busy || name.trim().length < 3}>{busy ? 'Sending…' : 'Add friend'}</button>
      </form>
      {msg ? <p className="mk-note" role="status">{msg}</p> : null}
      {!rows ? <p className="mk-empty">Loading…</p> : null}
      {asked.length ? (
        <section className="tr-sec"><h2 className="pk-h">Friend requests</h2>
          <ul className="tr-people">{asked.map((p) => (
            <li key={p.f.id}><b>{p.name ?? 'A player'}</b>
              <button className="mk-cta press" onClick={act(() => m.calls.answerFriend(p.uid, true), `You and ${p.name} are friends now.`)}>Accept</button>
              <button className="mk-ghost press" onClick={act(() => m.calls.answerFriend(p.uid, false), 'Declined.')}>Decline</button>
            </li>))}</ul>
        </section>
      ) : null}
      {rows ? (
        <section className="tr-sec"><h2 className="pk-h">Friends</h2>
          {pals.length ? <ul className="tr-people">{pals.map((p) => (
            <li key={p.f.id}><b>{p.name ?? 'A player'}</b>
              <button className="mk-cta press" disabled={!p.name} onClick={() => p.name && onTrade(p.name)}>Trade</button>
              <TwoStep label="Remove" confirm="Tap again to remove" className="mk-ghost press" danger onGo={act(() => m.calls.answerFriend(p.uid, false), `Removed ${p.name ?? 'them'}.`)} />
            </li>))}</ul> : <p className="mk-empty tr-empty">No friends yet. Add someone by their username.</p>}
        </section>
      ) : null}
      {sent.length ? (
        <section className="tr-sec"><h2 className="pk-h">Waiting for them</h2>
          <ul className="tr-people">{sent.map((p) => (
            <li key={p.f.id}><b>{p.name ?? 'A player'}</b><span className="mk-small">Request sent</span>
              <button className="mk-ghost press" onClick={act(() => m.calls.answerFriend(p.uid, false), 'Request cancelled.')}>Cancel</button>
            </li>))}</ul>
        </section>
      ) : null}
    </div>
  )
}
