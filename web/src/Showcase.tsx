// Profiles with a showcase (developer, 2026-12-05: "display some of their like best cards in like a showcase that other
// people can like click on their profile and see"). Laid out as the "display case" mock the developer picked after
// three rounds ("make it look nicer, it looks super generic and a bit busy"): a ring avatar and name, the six cards
// behind glass on felt, one line of numbers, one rarity bar, and (your own page) four achievements.
//   ProfileLayout   the page both profiles share (Profile.tsx is yours, PlayerProfile here is anyone else's)
//   PlayerName      any player's name in the game: tapping it opens their profile (PlayerContext, set in App.tsx)
//   ShowcaseEditor  pick up to six of your cards, in order
// Other players never see your hometown (a real town is personal).
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CardFace, type Stamp } from './Card'
import { ownedCards, type OwnedCard } from './Collection'
import { LIMITED, TIERS, VARIANTS, VARIANT_LABEL, variantRank, type IndexCard, type Pool, type Tier, type Variant } from './data'
import { stampOf, type GameState } from './game'
import { SHOWCASE_MAX, usePlayer, useRarityRank, useShowcase, type PublicPlayer, type ShowcaseCard } from './marketData'
import { TIER_HEX } from './Survey'
import './profile.css'

const fmt = (n: number) => n.toLocaleString('en-US')

// ---- Opening anyone's profile from their name ----

export const PlayerContext = createContext<((name: string) => void) | null>(null)

/** A player's name; tapping it opens their profile. Plain text where profiles can't open (or no name). */
export function PlayerName({ name, className = '' }: { name: string | null | undefined; className?: string }) {
  const open = useContext(PlayerContext)
  if (!name) return null
  if (!open) return <span className={className}>{name}</span>
  return <button type="button" className={`pl-name ${className}`} onClick={(e) => { e.stopPropagation(); open(name) }} title={`See ${name}'s profile`}>{name}</button>
}

// ---- The shared page ----

export interface Shown { key: string; card: IndexCard; foil: boolean; variant?: Variant; serial: number | null; pullId?: string
  /** the Local sticker: only on your own view (it names a town you were in, like the hometown) */ stamp?: Stamp }

/** What a copy says under it on the shelf: its run, finish or number */
export function copyLabel(s: { foil: boolean; variant?: Variant; serial: number | null; card: IndexCard }): string {
  const run = s.variant ? LIMITED[s.variant] : undefined
  if (s.variant) return run && s.serial != null ? `${VARIANT_LABEL[s.variant]} · ${s.serial} of ${run}` : VARIANT_LABEL[s.variant]
  if (s.foil) return s.serial != null ? `Foil · No. ${fmt(s.serial)}` : 'Foil'
  return s.serial != null ? `No. ${fmt(s.serial)}` : s.card.tier
}

export function resolveShowcase(pool: Pool, cards: ShowcaseCard[] | null): Shown[] | null {
  if (!cards) return null
  return cards.flatMap((c) => {
    const card = pool.byId.get(c.cardId)
    return card ? [{ key: c.pullId, card, foil: c.foil, variant: c.variant, serial: c.serial, pullId: c.pullId }] : []
  })
}

export function ProfileLayout({ pool, name, sub, actions, shown, empty, onCard, cardHint, numbers, byTier, below, label }: {
  pool: Pool; name: string; sub: ReactNode; actions: ReactNode
  /** the showcase; null while loading */ shown: Shown[] | null; empty: ReactNode
  onCard?: (s: Shown) => void; cardHint?: string
  numbers: [string, string][]; byTier: Record<Tier, number> | null; below?: ReactNode; label: string
}) {
  const totals = useMemo(() => { const t = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>; for (const c of pool.cards) t[c.tier]++; return t }, [pool])
  const found = byTier ? TIERS.reduce((a, t) => a + byTier[t], 0) : 0
  return (
    <div className="pf" aria-label={label}>
      <header className="pf-top">
        <div className="pf-av" aria-hidden>{name.slice(0, 1).toUpperCase()}</div>
        <div className="pf-who"><h1>{name}</h1><p>{sub}</p></div>
        <div className="pf-act">{actions}</div>
      </header>

      <section className="pf-case" aria-label="Showcase">
        {shown == null ? <div className="pf-row">{Array.from({ length: SHOWCASE_MAX }, (_, i) => <div key={i} className="pf-slot is-empty"><i className="pf-ph" /></div>)}</div>
          : shown.length ? (
            <div className="pf-row" style={{ '--n': shown.length } as CSSProperties}>
              {shown.map((s) => (
                <div key={s.key} className="pf-slot">
                  {onCard ? (
                    <button className="pf-card lift" onClick={() => onCard(s)} aria-label={`${s.card.label}, ${s.card.tier}. ${cardHint ?? ''}`} title={cardHint}>
                      <CardFace pool={pool} card={s.card} serial={s.serial} foil={s.foil} variant={s.variant} stamp={s.stamp} size="md" />
                    </button>
                  ) : <div className="pf-card"><CardFace pool={pool} card={s.card} serial={s.serial} foil={s.foil} variant={s.variant} stamp={s.stamp} size="md" /></div>}
                  <small>{copyLabel(s)}</small>
                </div>
              ))}
            </div>
          ) : <div className="pf-empty">{empty}</div>}
      </section>

      <div className="pf-eng">{numbers.map(([a, b]) => <span key={b}><b className="tabular-nums">{a}</b>{b}</span>)}</div>

      <div className={`pf-under ${below ? '' : 'is-one'}`}>
        <section>
          <p className="pf-lbl">Collection by rarity</p>
          {byTier ? (
            <>
              <div className="pf-spec" aria-hidden>{TIERS.map((t) => <i key={t} style={{ flex: Math.max(byTier[t], found * 0.015), background: TIER_HEX[t] }} />)}</div>
              <div className="pf-spk">{TIERS.map((t) => (
                <div key={t}><b className="tabular-nums">{fmt(byTier[t])}</b><span><i style={{ background: TIER_HEX[t] }} />{t}</span><small className="tabular-nums">of {fmt(totals[t])}</small></div>
              ))}</div>
            </>
          ) : <p className="pf-wait">Loading…</p>}
        </section>
        {below}
      </div>
    </div>
  )
}

// ---- Someone else's profile ----

/** Opened from any player's name. `onTrade` starts a trade with them (for one of their showcase cards, if picked). */
export function PlayerProfile({ pool, name, me, onClose, onTrade, demo = false }: {
  pool: Pool; name: string; /** your own username, to send you to your own page */ me?: string | null; onClose: () => void
  onTrade?: (name: string, pullId?: string) => void; /** the browser demo: made-up players */ demo?: boolean
}) {
  const live = usePlayer(demo ? null : name)
  const p: PublicPlayer | null | undefined = demo ? demoPlayer(name) : live
  const real = useShowcase(demo || !p ? null : p.uid)
  const shown = demo ? demoShowcase(pool, name) : resolveShowcase(pool, p ? real : [])
  const rank = useRarityRank(demo || !p ? null : p.rarity)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const mine = !!me && me.toLowerCase() === name.toLowerCase()
  return createPortal(
    <div className="h-page pf-page pf-over rise" role="dialog" aria-modal="true" aria-label={`${name}'s profile`}>
      <button className="h-close press pf-close" onClick={onClose} aria-label="Close">×</button>
      {p === undefined ? <p className="pf-wait pf-center">Loading {name}…</p>
        : p === null ? <p className="pf-wait pf-center">There's no player called {name} any more.</p> : (
          <ProfileLayout pool={pool} name={p.name} label={`${p.name}'s profile`}
            sub={p.since ? `Exploring since ${new Date(p.since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}` : 'Explorer'}
            actions={onTrade && !mine ? <button className="mk-cta press" onClick={() => onTrade(p.name)}>Trade with {p.name}</button> : null}
            shown={shown} empty={<><b>{p.name} hasn't picked a showcase yet.</b></>}
            onCard={onTrade && !mine ? (s) => onTrade(p.name, s.pullId) : undefined} cardHint={onTrade && !mine ? 'Offer a trade for it' : undefined}
            numbers={[[fmt(p.places), 'places'], [fmt(p.countries), p.countries === 1 ? 'country' : 'countries'], ...(rank ? [[`#${fmt(rank)}`, 'rarest'] as [string, string]] : []), [fmt(p.opened), 'packs']]}
            byTier={p.byTier ?? null} />
        )}
    </div>,
    document.querySelector('.atlas-root') ?? document.body,
  )
}

// The browser demo's made-up players (Leaderboards.tsx): a showcase and numbers worked out from the name, the same every visit
function seed(name: string) { let h = 2166136261; for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296) }
function demoPlayer(name: string): PublicPlayer {
  const r = seed(name), places = 120 + Math.floor(r() * 1400)
  const byTier = { Common: Math.round(places * 0.63), Rare: Math.round(places * 0.28), Epic: Math.round(places * 0.07), Legendary: Math.round(places * 0.017), Mythic: Math.floor(r() * 4) } as Record<Tier, number>
  return { uid: `demo:${name}`, name, places: TIERS.reduce((a, t) => a + byTier[t], 0), countries: 4 + Math.floor(r() * 30), opened: 20 + Math.floor(r() * 200), rarity: 0, stamps: 0, byTier, since: Date.UTC(2026, 10, 1 + Math.floor(r() * 28)) }
}
function demoShowcase(pool: Pool, name: string): Shown[] {
  const r = seed(name + '#'), rare = pool.cards.filter((c) => c.tier === 'Mythic' || c.tier === 'Legendary' || c.tier === 'Epic')
  const finishes: { foil: boolean; variant?: Variant }[] = [{ foil: false }, { foil: true }, { foil: false, variant: 'gold' }, { foil: false }, { foil: false, variant: 'etched' }, { foil: true }]
  return Array.from({ length: 4 + Math.floor(r() * 3) }, (_, i) => {
    const card = rare[Math.floor(r() * rare.length)], f = finishes[i]
    return { key: `${card.id}${i}`, card, ...f, serial: f.variant === 'gold' ? 1 + Math.floor(r() * 50) : 1 + Math.floor(r() * 900) }
  })
}

// ---- Picking your showcase ----

const PICK_MAX = 240
export function ShowcaseEditor({ pool, state, start, onSave, onClose }: {
  pool: Pool; state: GameState; /** what's on show now */ start: Shown[]
  onSave: (picked: OwnedCard[]) => Promise<void>; onClose: () => void
}) {
  const owned = useMemo(() => ownedCards(pool, state).sort((a, b) => TIERS.indexOf(b.card.tier) - TIERS.indexOf(a.card.tier)
    || variantRank(b.foil ? 'foil' : b.variant) - variantRank(a.foil ? 'foil' : a.variant) || b.at - a.at), [pool, state])
  // An entry is on show if one of its copies is
  const [picked, setPicked] = useState<OwnedCard[]>(() => start.flatMap((s) => owned.find((o) => o.key === s.key || o.each.some((c) => c.pullId && c.pullId === s.pullId)) ?? []))
  const [q, setQ] = useState('')
  const [tier, setTier] = useState<Tier | null>(null)
  // Finish: plain, foil, a variant, or local pulls (developer, 2026-12-05); only the ones you own are offered
  const [finish, setFinish] = useState<string | null>(null)
  const finishOf = (o: OwnedCard) => o.variant ?? (o.foil ? 'foil' : 'plain')
  const finishes = useMemo(() => {
    const have = new Set(owned.map(finishOf))
    return [...(have.has('plain') ? [['plain', 'Plain']] : []), ...VARIANTS.filter((x) => have.has(x.v)).map((x) => [x.v, x.label]),
      ...(owned.some((o) => o.local) ? [['local', 'Local']] : [])] as [string, string][]
  }, [owned])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const needle = q.trim().toLowerCase()
  const list = owned.filter((o) => (!tier || o.card.tier === tier) && (!finish || (finish === 'local' ? !!o.local : finishOf(o) === finish)) && (!needle || o.card.label.toLowerCase().includes(needle)))
  const toggle = (o: OwnedCard) => setPicked((p) => p.includes(o) ? p.filter((x) => x !== o) : p.length >= SHOWCASE_MAX ? p : [...p, o])
  const save = async () => {
    setBusy(true); setErr('')
    try { await onSave(picked); onClose() } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return createPortal(
    <div className="pf-scrim" onClick={onClose}>
      <div className="pf-ed rise" role="dialog" aria-modal="true" aria-label="Edit your showcase" onClick={(e) => e.stopPropagation()}>
        <header className="pf-ed-head">
          <div><h2>Your showcase</h2><p>Pick up to {SHOWCASE_MAX} cards, in the order they stand. Everyone who opens your profile sees them.</p></div>
          <button className="h-close press" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="pf-ed-shelf">
          {Array.from({ length: SHOWCASE_MAX }, (_, i) => {
            const o = picked[i]
            return o ? (
              <button key={o.key} className="pf-ed-slot lift" onClick={() => toggle(o)} aria-label={`Take ${o.card.label} off the shelf`} title="Take it off">
                <CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} variant={o.variant} stamp={stampOf(o, state)} size="sm" /><b aria-hidden>{i + 1}</b>
              </button>
            ) : <div key={i} className="pf-ed-slot is-empty"><b aria-hidden>{i + 1}</b></div>
          })}
        </div>
        <div className="pf-ed-bar">
          <label className="at-field pf-ed-find"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your places" aria-label="Search your places" /></label>
          <div className="at-chips">
            {([null, ...TIERS] as (Tier | null)[]).map((t) => <button key={t ?? 'all'} className={`press ${tier === t ? 'on' : ''}`} onClick={() => setTier(t)}>{t ?? 'All'}</button>)}
          </div>
          {finishes.length > 1 ? (
            <div className="at-chips pf-ed-fin" role="group" aria-label="Finish">
              <button className={`press ${!finish ? 'on' : ''}`} onClick={() => setFinish(null)}>Any finish</button>
              {finishes.map(([k, label]) => (
                <button key={k} className={`press ${finish === k ? 'on' : ''}`} onClick={() => setFinish(finish === k ? null : k)}>
                  {k === 'local' ? <i className="at-dot at-dot-local" aria-hidden /> : <i className={`od-sw pf-sw od-sw-${k}`} aria-hidden />}{label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="pf-ed-grid">
          {list.slice(0, PICK_MAX).map((o) => {
            const at = picked.indexOf(o)
            return (
              <button key={o.key} className={`pf-ed-cell lift ${at >= 0 ? 'on' : ''}`} onClick={() => toggle(o)} aria-pressed={at >= 0}
                disabled={at < 0 && picked.length >= SHOWCASE_MAX} aria-label={`${o.card.label}, ${o.card.tier}`}>
                <CardFace pool={pool} card={o.card} serial={o.serial} foil={o.foil} variant={o.variant} stamp={stampOf(o, state)} size="sm" />
                {at >= 0 ? <b className="pf-ed-n">{at + 1}</b> : null}
              </button>
            )
          })}
          {!list.length ? <p className="pf-wait">{owned.length ? 'No cards match.' : 'Open a pack to get cards to show.'}</p> : null}
        </div>
        <footer className="pf-ed-foot">
          {err ? <span className="pf-err" role="alert">{err}</span> : <span className="pf-wait">{picked.length} of {SHOWCASE_MAX} picked</span>}
          <button className="mk-ghost press" onClick={() => setPicked([])} disabled={!picked.length}>Clear</button>
          <button className="mk-cta press" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save showcase'}</button>
        </footer>
      </div>
    </div>,
    document.querySelector('.atlas-root') ?? document.body,
  )
}

/** The demo keeps your showcase in this browser */
const DEMO_KEY = 'ptp-showcase'
export function demoShowcaseLoad(pool: Pool, state: GameState): Shown[] {
  let keys: string[] = []
  try { keys = JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]') } catch { /* none */ }
  const owned = ownedCards(pool, state)
  return keys.flatMap((k) => { const o = owned.find((x) => x.key === k); return o ? [{ key: o.key, card: o.card, foil: o.foil, variant: o.variant, serial: o.serial, stamp: stampOf(o, state) }] : [] })
}
export function demoShowcaseSave(picked: OwnedCard[]) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(picked.map((o) => o.key))) } catch { /* this visit only */ } }
