import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { startMotionTilt } from './Card'
import { LogoMark } from './CardBack'
import { CardPreview } from './CardPreview'
import { Album } from './Album'
import { ownedCards, type OwnedCard } from './Collection'
import { CardModal } from './CardModal'
import { TIERS, loadPool, type Pool, type Tier } from './data'
import { MAX_PACKS, loadState, newState, openPack, refill, saveState, stampOf, type GameState } from './game'
import { HometownLocate, HometownPicker } from './Hometown'
import { TIER_HEX } from './Journal'
import { WorldMap } from './WorldMap'
import './atlas.css'
import './expedition.css'
import { PackScreen } from './PackScreen'
import { isMuted, onMuteChange, setMuted } from './sfx'
import { EFFECTS, EFFECTS_LABEL, setEffects, useEffectsSetting } from './effects'
import { LIVE, TESTING, useRemote } from './remote'
import { Market } from './Market'
import type { PackSpec } from './shop'
import { MarketContext, fmtStamps, type MarketCtx } from './marketData'


export default function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  const [error, setError] = useState('')
  // The demo's state lives in this browser; the real game's (LIVE, `npm run dev:staging`) comes from the server
  const [demo, setState] = useState<GameState>(() => refill(loadState()))
  const remote = useRemote(pool)
  const [collOpen, setCollOpen] = useState(false)
  const [packOpen, setPackOpen] = useState(false)
  const fx = useEffectsSetting() // "full": a pack plays on the home globe (TourMap), so it stays visible
  const [mapCard, setMapCard] = useState<OwnedCard | null>(null)
  const closeColl = useCallback(() => setCollOpen(false), [])
  const [askHome, setAskHome] = useState(() => { const s = loadState(); return !s.hometown && s.opened === 0 })
  const [marketOpen, setMarketOpen] = useState(false)
  // A pack bought in the shop: which one, and a counter that tells the pack screen to open it
  const buySpec = useRef<PackSpec>({ type: 'normal' })
  const [buyRequest, setBuyRequest] = useState(0)
  const buy = useCallback((spec: PackSpec) => { buySpec.current = spec; setMarketOpen(false); setBuyRequest((n) => n + 1) }, [])
  const closeMarket = useCallback(() => setMarketOpen(false), [])
  // The market and Stamps are real-game only (the demo has no other players)
  const market = useMemo<MarketCtx | null>(() => LIVE && remote.user && remote.stamps != null
    ? { uid: remote.user.uid, stamps: remote.stamps, opened: remote.opened, calls: remote.market } : null,
  [remote.user, remote.stamps, remote.opened, remote.market])

  useEffect(() => { loadPool().then(setPool).catch((e) => setError(String(e.message || e))) }, [])
  useEffect(() => { if (!LIVE) saveState(demo) }, [demo])
  // Phones: tilt the big cards with the motion sensor, started on the first tap (iPhones ask for permission then)
  useEffect(() => { const f = () => startMotionTilt(); window.addEventListener('pointerdown', f, { once: true }); return () => window.removeEventListener('pointerdown', f) }, [])
  useEffect(() => { const t = setInterval(() => setState((s) => refill(s)), 15000); return () => clearInterval(t) }, [])

  const [askHere, setAskHere] = useState(false)
  const current = LIVE ? remote.state : demo
  const owned = useMemo(() => {
    if (!pool || !current) return []
    const seen = new Set<string>()
    return ownedCards(pool, current).filter((o) => (seen.has(o.card.id) ? false : (seen.add(o.card.id), true)))
  }, [pool, current])
  const onOpen = useCallback(async (kind: 'normal' | 'local' | 'bought') => {
    if (LIVE) {
      const spec = kind === 'bought' ? buySpec.current : undefined
      buySpec.current = { type: 'normal' } // the pack screen's own "buy one" is a normal pack
      return remote.open(kind, spec)
    }
    if (!pool) return []
    if (kind === 'bought') return []
    const { pulls, state: next } = openPack(pool, refill(demo), Math.random, kind)
    setState(next)
    return pulls
  }, [pool, demo, remote])

  const reset = () => {
    const fresh = newState()
    setState(fresh)
    setAskHome(true)
  }

  if (error) return <p className="p-8 text-center text-muted">{error}</p>
  if (!pool) return <p className="p-8 text-center text-muted">Loading 86,000 places…</p>
  if (location.hash === '#cards') return <CardPreview pool={pool} />
  // Dev only: the pack shop with a pretend balance, to look at without signing in (2026-12-03)
  if (import.meta.env.DEV && location.hash === '#shop') return (
    <MarketContext.Provider value={{ uid: 'preview', stamps: 120, opened: 12, calls: remote.market }}>
      <div className="dir-a atlas-root"><Market pool={pool} onClose={() => {}} onBuy={() => {}} /></div>
    </MarketContext.Provider>
  )
  if (LIVE && remote.user === undefined) return <p className="p-8 text-center text-muted">Checking sign-in…</p>
  if (LIVE && !remote.user) return <SignIn onSignIn={remote.signIn} />
  const state = LIVE ? remote.state : demo
  if (!state) return <p className="p-8 text-center text-muted">Loading your collection…</p>
  // The hometown question: the demo remembers it in this browser; the real game asks until the first pack is opened
  const skipKey = `ptp-skip-home-${remote.user?.uid ?? ''}`
  const total = state.owned.length
  const counts = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
  for (const o of state.owned) { const c = pool.byId.get(o.id); if (c) counts[c.tier]++ }
  const showHome = LIVE ? state.opened === 0 && !state.hometown && !skippedHome(skipKey) : askHome

  return (
    <MarketContext.Provider value={market}>
    <div className="dir-a atlas-root">
      <WorldMap owned={owned} hidden={packOpen && fx !== 'full'} onOpenCard={setMapCard} />
      <div className="a-frame" />
      {!packOpen ? (
        <>
          <header className="a-plaque">
            <LogoMark className="a-logo" />
            <div><h1>Pull the Planet</h1><p>{!LIVE ? 'North America · Demo' : import.meta.env.MODE === 'prod' ? 'North America' : 'Staging'}</p></div>
          </header>
          <div className="a-tally">
            <div className="a-tally-row"><b>{total.toLocaleString('en-US')}</b><span>of 86,371 places found</span></div>
            <div className="a-bar"><i style={{ width: `${Math.max(1.5, Math.min(100, (owned.length / 86371) * 100 * 40))}%` }} /></div>
            <ul className="a-tiers">
              {TIERS.map((t) => <li key={t} style={{ '--c': TIER_HEX[t] } as CSSProperties}><i />{t}<b>{counts[t]}</b></li>)}
            </ul>
            {market ? <button onClick={() => setMarketOpen(true)} className="a-stamps press" title="Open the market">
              <b className="tabular-nums">{fmtStamps(market.stamps)}</b><span>Market</span>
            </button> : null}
          </div>
          <div className="a-tools">
            {market ? <button onClick={() => setMarketOpen(true)} className="a-round press" aria-label={`Market (${fmtStamps(market.stamps)})`} title="Market">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 10h16l-1.5-5h-13zM5 10v9h14v-9M9 19v-5h6v5" />
              </svg>
              <span className="a-round-tag tabular-nums">{market.stamps.toLocaleString('en-US')}</span>
            </button> : null}
            <EffectsButton />
            <MuteButton />
            {LIVE ? <button onClick={() => void remote.signOut()} className="a-round press" title={`Sign out (${remote.user?.email ?? ''})`} aria-label="Sign out">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
            </button> : <ResetButton onReset={reset} />}
          </div>
        </>
      ) : null}
      <main className={`atlas-stage ${packOpen ? 'is-open' : ''}`}>
        <PackScreen pool={pool} state={state} onOpen={onOpen} live={LIVE ? { location: remote.location, reset: TESTING ? remote.resetForTesting : undefined, stamps: remote.stamps } : undefined} buyRequest={buyRequest}
          onAddPack={() => setState((s) => refill({ ...s, packs: Math.min(MAX_PACKS, s.packs + 1) }))}
          onChangeHere={() => setAskHere(true)}
          onResetLocal={() => setState((s) => ({ ...s, localDay: null }))}
          ownedCount={total} onOpenCollection={() => setCollOpen(true)} onActive={setPackOpen} />
      </main>
      {collOpen ? <Album pool={pool} state={state} onClose={closeColl} /> : null}
      {mapCard ? (
        <CardModal pool={pool} card={mapCard.card} serial={mapCard.serial} foil={mapCard.foil} breakout={mapCard.breakout} stamp={stampOf(mapCard, state)} copies={mapCard.copies} each={mapCard.each} onClose={() => setMapCard(null)} />
      ) : null}
      {showHome && LIVE ? (
        <HometownLocate onLocate={remote.setHometown} onSkip={() => { skipHome(skipKey); setAskHome((v) => !v) }} />
      ) : showHome ? (
        <HometownPicker pool={pool}
          onPick={(h) => { setState((s) => ({ ...s, hometown: h })); setAskHome(false) }}
          onSkip={() => setAskHome(false)} />
      ) : null}
      {askHere ? (
        <HometownPicker pool={pool} title="Where are you?"
          blurb="Your local pack holds places near this town. In the real game this comes from your rough location; in the demo, pick any town to pretend you've travelled there."
          skipLabel="Cancel"
          onPick={(h) => { setState((s) => ({ ...s, here: h })); setAskHere(false) }}
          onSkip={() => setAskHere(false)} />
      ) : null}
      {marketOpen && market ? <Market pool={pool} onClose={closeMarket} onBuy={buy} /> : null}
    </div>
    </MarketContext.Provider>
  )
}

function skippedHome(key: string): boolean { try { return localStorage.getItem(key) === '1' } catch { return false } }
function skipHome(key: string) { try { localStorage.setItem(key, '1') } catch { /* asked again next visit */ } }

/** The real game starts signed out: one button, Google sign-in. */
function SignIn({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
      <LogoMark className="h-16 w-16" />
      <div>
        <h1 className="font-display text-3xl font-extrabold">Pull the Planet</h1>
        <p className="mt-2 max-w-sm text-muted">Every real place on Earth is a card. Sign in to open your packs and start your map.</p>
      </div>
      <button disabled={busy} className="btn-gold rounded-2xl px-8 py-3 font-display text-lg font-extrabold"
        onClick={async () => {
          setErr(''); setBusy(true)
          try { await onSignIn() } catch (e) {
            const code = (e as { code?: string }).code ?? ''
            setErr(code === 'auth/popup-closed-by-user' ? '' : code === 'auth/unauthorized-domain'
              ? 'Sign-in is not allowed on this address yet (add it under Authentication > Settings > Authorized domains).'
              : 'Sign-in failed. Try again.')
          } finally { setBusy(false) }
        }}>
        {busy ? 'Signing in…' : 'Sign in with Google'}
      </button>
      {err ? <p className="max-w-sm text-sm text-mythic" role="alert">{err}</p> : null}
    </div>
  )
}

/** Two-step reset (the page builds its own confirmation instead of window.confirm). */
function ResetButton({ onReset }: { onReset: () => void }) {
  const [sure, setSure] = useState(false)
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t) }, [sure])
  return sure
    ? <button className="font-semibold text-mythic underline" onClick={() => { setSure(false); onReset() }}>Tap again to erase your collection</button>
    : <button className="underline" onClick={() => setSure(true)}>Start over</button>
}

/** Pack-opening effects: Full (globe tour), Light (only the big dives), Off. Tapping cycles through them. */
function EffectsButton() {
  const fx = useEffectsSetting()
  const next = EFFECTS[(EFFECTS.indexOf(fx) + 1) % EFFECTS.length]
  return (
    <button onClick={() => setEffects(next)} title={`Effects: ${EFFECTS_LABEL[fx]} (tap for ${EFFECTS_LABEL[next]})`}
      aria-label={`Effects: ${EFFECTS_LABEL[fx]}. Switch to ${EFFECTS_LABEL[next]}`}
      className={`a-round press ${fx === 'off' ? 'is-off' : ''}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        {fx === 'off' ? <path d="m4 4 16 16" /> : null}
      </svg>
      <span className="a-round-tag">{EFFECTS_LABEL[fx]}</span>
    </button>
  )
}

/** Sound on or off (remembered in this browser). */
function MuteButton() {
  const [muted, set] = useState(isMuted)
  useEffect(() => onMuteChange(set), [])
  return (
    <button onClick={() => setMuted(!muted)} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={!muted}
      className="a-round press">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {muted ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
      </svg>
    </button>
  )
}
