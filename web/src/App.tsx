import { useCallback, useEffect, useState } from 'react'
import { startMotionTilt } from './Card'
import { LogoMark } from './CardBack'
import { CardPreview } from './CardPreview'
import { Collection } from './Collection'
import { loadPool, type Pool } from './data'
import { MAX_PACKS, loadState, newState, openPack, refill, saveState, type GameState } from './game'
import { HometownPicker } from './Hometown'
import { MapView } from './MapView'
import { PackScreen } from './PackScreen'
import { isMuted, onMuteChange, setMuted } from './sfx'
import { EFFECTS, EFFECTS_LABEL, setEffects, useEffectsSetting } from './effects'
import { LIVE, TESTING, useRemote } from './remote'

type Tab = 'packs' | 'collection' | 'map'
const TABS: [Tab, string][] = [['packs', 'Packs'], ['collection', 'Collection'], ['map', 'Map']]

export default function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  const [error, setError] = useState('')
  // The demo's state lives in this browser; the real game's (LIVE, `npm run dev:staging`) comes from the server
  const [demo, setState] = useState<GameState>(() => refill(loadState()))
  const remote = useRemote(pool)
  const [tab, setTab] = useState<Tab>('packs')
  const [askHome, setAskHome] = useState(() => { const s = loadState(); return !s.hometown && s.opened === 0 })

  useEffect(() => { loadPool().then(setPool).catch((e) => setError(String(e.message || e))) }, [])
  useEffect(() => { if (!LIVE) saveState(demo) }, [demo])
  // Phones: tilt the big cards with the motion sensor, started on the first tap (iPhones ask for permission then)
  useEffect(() => { const f = () => startMotionTilt(); window.addEventListener('pointerdown', f, { once: true }); return () => window.removeEventListener('pointerdown', f) }, [])
  useEffect(() => { const t = setInterval(() => setState((s) => refill(s)), 15000); return () => clearInterval(t) }, [])

  const [askHere, setAskHere] = useState(false)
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
    setTab('packs')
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
  const showHome = LIVE ? state.opened === 0 && !state.hometown && !skippedHome(skipKey) : askHome

  return (
    <div className="flex h-full flex-col">
      <header className="app-header flex items-center justify-between gap-3 px-4 py-2 sm:py-3">
        <div className="flex items-center gap-2 font-display text-lg font-extrabold tracking-tight"><LogoMark className="h-7 w-7" />Pull the Planet <span className="ml-1 hidden rounded border border-accent/30 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-widest text-accent/80 sm:inline">{LIVE ? 'Staging' : 'North America demo'}</span></div>
        <div className="flex items-center gap-2">
        <EffectsButton />
        <MuteButton />
        {LIVE ? <button onClick={() => void remote.signOut()} className="h-9 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted hover:text-ink" title={remote.user?.email ?? ''}>Sign out</button> : null}
        <nav className="hidden gap-1 rounded-xl border border-line bg-ground/60 p-1 sm:flex" aria-label="Sections">
          {TABS.map(([id, label]) => (
            <button
              key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${tab === id ? 'bg-panel-2 text-accent shadow-[inset_0_0_0_1px_rgba(226,184,90,.35)]' : 'text-muted hover:text-ink'}`}
            >
              {label}{id === 'packs' && state.packs ? <span className="ml-1.5 rounded-full bg-accent px-1.5 text-xs text-ground">{state.packs}</span> : null}
            </button>
          ))}
        </nav>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'packs' ? (
          <PackScreen pool={pool} state={state} onOpen={onOpen} live={LIVE ? { location: remote.location, reset: TESTING ? remote.resetForTesting : undefined } : undefined}
            onAddPack={() => setState((s) => refill({ ...s, packs: Math.min(MAX_PACKS, s.packs + 1) }))}
            onChangeHere={() => setAskHere(true)}
            onResetLocal={() => setState((s) => ({ ...s, localDay: null }))} />
        ) : tab === 'collection' ? (
          <>
            <Collection pool={pool} state={state} />
            {LIVE ? null : <p className="pb-6 text-center text-xs text-muted sm:hidden">Demo: serials are simulated. <ResetButton onReset={reset} /></p>}
          </>
        ) : <MapView pool={pool} state={state} />}
      </main>
      {/* Phones: tabs in a bottom bar, where the thumb is */}
      <nav className="app-tabbar grid grid-cols-3 pb-[env(safe-area-inset-bottom)] sm:hidden" aria-label="Sections">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
            className={`flex flex-col items-center gap-0.5 py-2 text-xs font-semibold ${tab === id ? 'text-accent' : 'text-muted'}`}>
            <TabIcon id={id} />
            <span>{label}{id === 'packs' && state.packs ? <span className="ml-1 rounded-full bg-accent px-1.5 text-[10px] text-ground">{state.packs}</span> : null}</span>
          </button>
        ))}
      </nav>
      {tab !== 'map' ? (
        <footer className="hidden flex-wrap justify-between gap-2 border-t border-line bg-ground/70 px-4 py-2 text-xs text-muted">
          <span className="hidden sm:inline">Demo: packs roll in your browser and serial numbers are simulated. Places from GeoNames, Wikidata and Wikipedia; photos from Wikimedia Commons.</span>
          <ResetButton onReset={reset} />
        </footer>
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
      className={`flex h-9 items-center gap-1.5 rounded-lg border border-line px-2 text-xs font-semibold hover:text-accent ${fx === 'off' ? 'text-muted' : 'text-ink'}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        {fx === 'off' ? <path d="m4 4 16 16" /> : null}
      </svg>
      <span className="w-8 text-left">{EFFECTS_LABEL[fx]}</span>
    </button>
  )
}

/** Sound on or off (remembered in this browser). */
function MuteButton() {
  const [muted, set] = useState(isMuted)
  useEffect(() => onMuteChange(set), [])
  return (
    <button onClick={() => setMuted(!muted)} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-pressed={!muted}
      className="grid h-9 w-9 place-items-center rounded-lg border border-line text-muted hover:text-accent">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {muted ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
      </svg>
    </button>
  )
}

function TabIcon({ id }: { id: Tab }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
      {id === 'packs' ? <><path d="M6 3h12l-1 3H7z" {...p} /><rect x="5" y="6" width="14" height="15" rx="2" {...p} /><path d="m12 10 1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 16.2l-2.5 1.4.6-2.8L8 12.9l2.8-.3z" {...p} /></> : null}
      {id === 'collection' ? <><rect x="3" y="6" width="11" height="15" rx="2" {...p} /><path d="M8 3h11a2 2 0 0 1 2 2v13" {...p} /></> : null}
      {id === 'map' ? <><path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z" {...p} /><circle cx="12" cy="11" r="2.2" {...p} /></> : null}
    </svg>
  )
}
