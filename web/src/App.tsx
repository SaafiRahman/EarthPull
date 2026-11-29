import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { startMotionTilt } from './Card'
import { LogoMark } from './CardBack'
import { CardPreview } from './CardPreview'
import { Collection, ownedCards, type OwnedCard } from './Collection'
import { CardModal } from './CardModal'
import { TIERS, loadPool, type Pool, type Tier } from './data'
import { MAX_PACKS, loadState, newState, openPack, refill, saveState, stampOf, type GameState } from './game'
import { HometownPicker } from './Hometown'
import { TIER_HEX } from './Journal'
import { WorldMap } from './WorldMap'
import './atlas.css'
import { PackScreen } from './PackScreen'
import { isMuted, onMuteChange, setMuted } from './sfx'
import { EFFECTS, EFFECTS_LABEL, setEffects, useEffectsSetting } from './effects'
import { LIVE, TESTING, useRemote } from './remote'


export default function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  const [error, setError] = useState('')
  // The demo's state lives in this browser; the real game's (LIVE, `npm run dev:staging`) comes from the server
  const [demo, setState] = useState<GameState>(() => refill(loadState()))
  const remote = useRemote(pool)
  const [collOpen, setCollOpen] = useState(false)
  const [packOpen, setPackOpen] = useState(false)
  const [mapCard, setMapCard] = useState<OwnedCard | null>(null)
  // The collection closes on Escape (not while a card is open on top of it: that dialog closes first)
  useEffect(() => {
    if (!collOpen) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.querySelectorAll('[aria-modal="true"]').length === 1) setCollOpen(false) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [collOpen])
  const [askHome, setAskHome] = useState(() => { const s = loadState(); return !s.hometown && s.opened === 0 })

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
  const onOpen = useCallback(async (kind: 'normal' | 'local') => {
    if (LIVE) return remote.open(kind)
    if (!pool) return []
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
    <div className="dir-a atlas-root">
      <WorldMap owned={owned} hidden={packOpen} onOpenCard={setMapCard} />
      <div className="a-frame" />
      {!packOpen ? (
        <>
          <header className="a-plaque">
            <LogoMark className="a-logo" />
            <div><h1>Pull the Planet</h1><p>{LIVE ? 'Staging' : 'North America · Demo'}</p></div>
          </header>
          <div className="a-tally">
            <div className="a-tally-row"><b>{total.toLocaleString('en-US')}</b><span>of 86,371 places found</span></div>
            <div className="a-bar"><i style={{ width: `${Math.max(1.5, Math.min(100, (owned.length / 86371) * 100 * 40))}%` }} /></div>
            <ul className="a-tiers">
              {TIERS.map((t) => <li key={t} style={{ '--c': TIER_HEX[t] } as CSSProperties}><i />{t}<b>{counts[t]}</b></li>)}
            </ul>
          </div>
          <div className="a-tools">
            <EffectsButton />
            <MuteButton />
            {LIVE ? <button onClick={() => void remote.signOut()} className="a-round press" title={`Sign out (${remote.user?.email ?? ''})`} aria-label="Sign out">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
            </button> : <ResetButton onReset={reset} />}
          </div>
        </>
      ) : null}
      <main className={`atlas-stage ${packOpen ? 'is-open' : ''}`}>
        <PackScreen pool={pool} state={state} onOpen={onOpen} live={LIVE ? { location: remote.location, reset: TESTING ? remote.resetForTesting : undefined } : undefined}
          onAddPack={() => setState((s) => refill({ ...s, packs: Math.min(MAX_PACKS, s.packs + 1) }))}
          onChangeHere={() => setAskHere(true)}
          onResetLocal={() => setState((s) => ({ ...s, localDay: null }))}
          ownedCount={total} onOpenCollection={() => setCollOpen(true)} onActive={setPackOpen} />
      </main>
      {collOpen ? (
        <div className="a-coll" role="dialog" aria-modal="true" aria-label="Your atlas">
          <div className="a-coll-scrim" onClick={() => setCollOpen(false)} />
          <section className="a-coll-panel">
            <button className="a-round a-coll-x press" aria-label="Close" onClick={() => setCollOpen(false)}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <Collection pool={pool} state={state} />
          </section>
        </div>
      ) : null}
      {mapCard ? (
        <CardModal pool={pool} card={mapCard.card} serial={mapCard.serial} foil={mapCard.foil} stamp={stampOf(mapCard, state)} copies={mapCard.copies} onClose={() => setMapCard(null)} />
      ) : null}
      {showHome ? (
        <HometownPicker pool={pool}
          blurb={LIVE ? 'Your first pack always holds a place within 50 km of your hometown. Pick any town in North America. Only the town is saved.' : undefined}
          onPick={(h) => {
            if (LIVE) remote.setHometown(h).catch(() => setError('Could not save your hometown. Reload and try again.'))
            else { setState((s) => ({ ...s, hometown: h })); setAskHome(false) }
          }}
          onSkip={() => { if (LIVE) { skipHome(skipKey); setAskHome((v) => !v) } else setAskHome(false) }} />
      ) : null}
      {askHere ? (
        <HometownPicker pool={pool} title="Where are you?"
          blurb="Your local pack holds places near this town. In the real game this comes from your rough location; in the demo, pick any town to pretend you've travelled there."
          skipLabel="Cancel"
          onPick={(h) => { setState((s) => ({ ...s, here: h })); setAskHere(false) }}
          onSkip={() => setAskHere(false)} />
      ) : null}
    </div>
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
