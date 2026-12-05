import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { startMotionTilt } from './Card'
import { LogoMark } from './CardBack'
import { CardPreview, seedVariants } from './CardPreview'
import { SoundBoard } from './SoundBoard'
import { AchievementToast, Achievements } from './Achievements'
import { rarityScore, type Leader } from './Leaderboards'
import { localStats, progressOf, stepId } from './awards'
import { Album, versionsOf } from './Album'
import { ownedCards, type OwnedCard } from './Collection'
import { CardModal } from './CardModal'
import { loadPool, type Pool, type Tier } from './data'
import { MAX_PACKS, discovered, loadState, newState, openPack, refill, saveState, stampOf, type GameState } from './game'
import { HometownLocate, HometownPicker } from './Hometown'
import { UsernamePicker } from './Username'
import { Bell } from './Notices'
import { Goals } from './Goals'
import { MapFilterButton, applyFilter, isFiltered, useMapFilter } from './MapFilter'
import { GearIcon, LatestFinds, Progress, SettingsDrawer, SideRail, StampsChip, type Section } from './Hud'
import { PlayerContext, PlayerProfile } from './Showcase'
import type { Draft } from './Trades'
import { Profile } from './Profile'
import './hud.css'
import { WorldMap, fitTo } from './WorldMap'
import './atlas.css'
import './expedition.css'
import { PackScreen, type Kind } from './PackScreen'
import type { PackLook } from './Pack'
import { useEffectsSetting } from './effects'
import { setGlobe, useGlobe, useGlobeSwap } from './globeSetting'
import { Home } from './Home'
import { GlobeButton, GlobeChoice } from './GlobeChoice'
import { LIVE, STAMPS_PER_PACK, STARTING_STAMPS, TESTING, useRemote } from './remote'
import { Market } from './Market'
import type { Friendship, Trade } from './tradeData'
import type { PackSpec } from './shop'
import { MarketContext, type CardRequest, type Listing, type MarketCtx } from './marketData'
import { LegalLinks } from './Legal'


export default function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  const [error, setError] = useState('')
  // The demo's state lives in this browser; the real game's (LIVE, `npm run dev:staging`) comes from the server
  const [demo, setState] = useState<GameState>(() => refill(loadState()))
  const remote = useRemote(pool)
  // Which section is open over the globe (side rail, redesign 2026-12-03)
  const [section, setSection] = useState<Section>('map')
  const [settings, setSettings] = useState(false)
  // Which page a bug report was sent from (Legal.tsx reads it)
  useEffect(() => { document.body.dataset.section = section }, [section])
  const collOpen = section === 'atlas'
  const [packOpen, setPackOpen] = useState(false)
  const globe = useGlobe() // null until chosen: no globe drawn behind the question (2026-12-05)
  const swap = useGlobeSwap(globe)
  const fx = useEffectsSetting() // "full": a pack plays on the home globe (TourMap), so it stays visible
  const [mapCard, setMapCard] = useState<OwnedCard | null>(null)
  const toMap = useCallback(() => setSection('map'), [])
  const [askHome, setAskHome] = useState(() => { const s = loadState(); return !s.hometown && s.opened === 0 })
  const [renaming, setRenaming] = useState(false)
  // Trades live on the Market page's Trades tab (developer, 2026-12-04). An alert opens it; each time starts it afresh
  const [tradeN, setTradeN] = useState(0) // 0: the Market opens on For sale
  const toTrades = useCallback(() => { setMapCard(null); setTradeN((n) => n + 1); setSection('market') }, [])
  // Any player's name opens their profile (2026-12-05, Showcase.tsx); "Trade with" starts a trade on the Trades tab
  const [player, setPlayer] = useState<string | null>(null)
  const [tradeDraft, setTradeDraft] = useState<Draft | null>(null)
  const tradeWith = useCallback((to: string, pullId?: string) => { setPlayer(null); setTradeDraft({ to, get: pullId ? [pullId] : undefined }); toTrades() }, [toTrades])
  // A pack bought in the shop: which one, and a counter that tells the pack screen to open it
  const buySpec = useRef<PackSpec>({ type: 'normal' })
  const [request, setRequest] = useState<{ kind: Kind; n: number; look?: PackLook; spec?: PackSpec } | null>(null)
  const buy = useCallback((spec: PackSpec) => {
    buySpec.current = spec; setSection('map')
    setRequest((r) => ({ kind: 'bought', n: (r?.n ?? 0) + 1, spec, look: spec.type === 'premium' ? 'premium' : spec.type === 'local' ? 'local' : 'normal' }))
  }, [])
  // A free pack opened from the Packs page: back to the map, where it opens
  const openFree = useCallback((kind: 'normal' | 'local') => { setSection('map'); setRequest((r) => ({ kind, n: (r?.n ?? 0) + 1 })) }, [])
  // The market and Stamps are real-game only (the demo has no other players)
  const market = useMemo<MarketCtx | null>(() => LIVE && remote.user && remote.stamps != null
    ? { uid: remote.user.uid, stamps: remote.stamps, opened: remote.opened, calls: remote.market, held: remote.held } : null,
  [remote.user, remote.stamps, remote.opened, remote.market, remote.held])

  useEffect(() => { loadPool().then(setPool).catch((e) => setError(String(e.message || e))) }, [])
  useEffect(() => { if (!LIVE) saveState(demo) }, [demo])
  // Phones: tilt the big cards with the motion sensor, started on the first tap (iPhones ask for permission then)
  useEffect(() => { const f = () => startMotionTilt(); window.addEventListener('pointerdown', f, { once: true }); return () => window.removeEventListener('pointerdown', f) }, [])
  useEffect(() => { const t = setInterval(() => setState((s) => refill(s)), 15000); return () => clearInterval(t) }, [])

  const [askHere, setAskHere] = useState(false)
  const current = LIVE ? remote.state : demo
  const entries = useMemo(() => (pool && current ? ownedCards(pool, current) : []), [pool, current])
  const owned = useMemo(() => onePerPlace(entries), [entries])
  // What the globe shows (developer, 2026-12-04: filter the cards on the globe); filtered before one-per-place, so a foil
  // copy of a place also held plain still counts for "Foils & variants"
  const [mapFilter, setMapFilter] = useMapFilter()
  const onMap = useMemo(() => (isFiltered(mapFilter) ? onePerPlace(applyFilter(entries, mapFilter)) : owned), [entries, owned, mapFilter])
  // Achievements (2026-12-04): the server's totals and record in the real game (local ones until it has them), the
  // demo's worked out from its cards
  const achStats = useMemo(() => (LIVE ? remote.achievements?.stats : null) ?? (pool && current ? localStats(pool, current) : null), [pool, current, remote.achievements])
  const achEarned = LIVE ? remote.achievements?.earned : undefined
  // Leaderboards (2026-12-04): the demo puts you among made-up players, scored from your own cards
  const demoYou = useMemo<Leader | undefined>(() => (LIVE || !achStats ? undefined : {
    uid: 'you', name: 'You', places: achStats.places, rarity: rarityScore(achStats), stamps: STARTING_STAMPS + (current?.opened ?? 0) * STAMPS_PER_PACK,
    mythic: achStats.byTier.Mythic ?? 0, legendary: achStats.byTier.Legendary ?? 0, epic: achStats.byTier.Epic ?? 0,
  }), [achStats, current?.opened])
  const achieved = useMemo(() => (achStats ? progressOf(achStats, current?.opened ?? 0, achEarned) : null), [achStats, current?.opened, achEarned])
  // Steps earned since this visit began pop up (the first set seen is the baseline: nothing pops for old ones)
  const seenSteps = useRef<Set<string> | null>(null)
  const [toasts, setToasts] = useState<string[][]>([])
  useEffect(() => {
    if (!achieved || (LIVE && !remote.achievements)) return
    const now = achieved.flatMap((p) => p.a.steps.map((_, i) => (p.at[i] ? stepId(p.a.key, i, p.a.steps.length) : '')).filter(Boolean))
    if (!seenSteps.current) { seenSteps.current = new Set(now); return }
    const fresh = now.filter((id) => !seenSteps.current!.has(id))
    if (!fresh.length) return
    fresh.forEach((id) => seenSteps.current!.add(id))
    setToasts((q) => [...q, ...(fresh.length > 3 ? [fresh] : fresh.map((id) => [id]))])
  }, [achieved, remote.achievements])
  const nextToast = useCallback(() => setToasts((q) => q.slice(1)), [])
  const onOpen = useCallback(async (kind: Kind) => {
    if (LIVE) {
      const spec = kind === 'bought' ? buySpec.current : undefined
      buySpec.current = { type: 'normal' } // the pack screen's own "buy one" is a normal pack
      return remote.open(kind, spec)
    }
    if (!pool) return []
    if (kind === 'bought' || kind === 'premium') return [] // the demo has no shop and no quests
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
  if (location.hash === '#sounds') return <SoundBoard />
  if (import.meta.env.DEV && location.hash === '#variants') { seedVariants(pool); return null }
  // Dev only: the pack shop with a pretend balance, to look at without signing in (2026-12-03)
  // and #market the Market page with made-up listings
  // #username: the first sign-in username pop-up (every name counts as taken, to show the error)
  if (import.meta.env.DEV && location.hash === '#username') {
    return <UsernamePicker onSave={async () => { throw new Error('That username is taken.') }} />
  }
  // Dev preview of the map's mini shop as the signed-in game shows it
  if (import.meta.env.DEV && (location.hash === '#minishop' || location.hash === '#minishop-staging')) return (
    <div className="dir-a atlas-root"><main className="atlas-stage">
      <PackScreen pool={pool} state={demo} onOpen={async () => []} onAddPack={() => {}} onChangeHere={() => {}} onResetLocal={() => {}} onActive={() => {}}
        live={{ location: 'prompt', stamps: 1195, reset: location.hash === '#minishop-staging' ? async () => {} : undefined }} onShop={() => {}} onBuy={() => {}} />
    </main></div>
  )
  if (import.meta.env.DEV && (location.hash === '#shop' || location.hash === '#market')) {
    const mk = location.hash === '#market'
    const preview = mk ? pool.cards.filter((c) => c.image && !c.image.includes('minimap')).filter((_, i) => i % 997 === 0).slice(0, 12).map((c, i) => ({
      id: `p${i}`, cardId: c.id, tier: c.tier, serial: c.tier === 'Common' ? null : 3 + i * 17, foil: i % 5 === 2, sellerUid: i === 3 ? 'preview' : 'x', price: [4800, 310, 85, 45, 12, 92][i % 6], status: 'open', listedAt: 0,
    })) as unknown as Listing[] : undefined
    return (
      <MarketContext.Provider value={{ uid: 'preview', stamps: 120, opened: 12, calls: remote.market }}>
        <div className="dir-a atlas-root"><SideRail active={mk ? 'market' : 'packs'} go={() => {}} hide={[]} extra={<Bell uid="preview" pool={pool} />} /><Market pool={pool} start={mk ? 'buy' : 'packs'} preview={preview} onClose={() => {}} onBuy={() => {}}
          free={{ state: demo, location: 'prompt', onOpen: () => {} }} /></div>
      </MarketContext.Provider>
    )
  }
  // Dev preview of the Market's Requests tab (2026-12-05): made-up requests, two for cards the demo player has and one of
  // their own; nothing is sent
  if (import.meta.env.DEV && location.hash === '#requests') {
    const others = pool.cards.filter((c) => c.image && !c.image.includes('minimap')).filter((_, i) => i % 1499 === 0)
    const owned = [...demo.owned, { id: others[20].id, serial: 41, at: 0 }, { id: others[21].id, serial: null, at: 0 }].map((o, i) => ({ ...o, pullId: `d${i}` }))
    const n = owned.length
    const names = ['Marisol_K', 'northbound', 'Jae', 'tidepool', 'hollowpine', 'saltflats', 'Okonkwo', 'quietcartographer', 'littlecompass']
    const fins = ['gold', 'foil', 'etched', 'any', 'plain', 'reverse', 'any', 'starlight'] as const
    const day = 86_400_000, t0 = Date.now()
    const reqs = [
      { cardId: owned[n - 2].id, finish: 'any' as const, price: 120 }, { cardId: owned[n - 1].id, finish: 'plain' as const, price: 30 },
      ...others.slice(0, 9).map((c, i) => ({ cardId: c.id, finish: fins[i % fins.length], price: [2400, 900, 260, 25, 18, 640, 75, 340, 55][i] })),
    ].map((r, i) => ({ ...r, id: `r${i}`, status: 'open', uid: i === 6 ? 'preview' : `u${i}`, name: names[i % names.length], tier: pool.byId.get(r.cardId)!.tier, expiresAt: t0 + ((i * 5) % 7 + 0.5) * day })) as unknown as CardRequest[]
    return (
      <MarketContext.Provider value={{ uid: 'preview', stamps: 1240, opened: 12, held: 75, calls: remote.market }}>
        <div className="dir-a atlas-root"><SideRail active="market" go={() => {}} hide={[]} extra={<Bell uid="preview" pool={pool} />} /><Market pool={pool} start="requests" requestPreview={reqs} onClose={() => {}} onBuy={() => {}}
          free={{ state: { ...demo, owned }, location: 'prompt', onOpen: () => {} }} tradePreview={{ trades: [], friends: [] }} /></div>
      </MarketContext.Provider>
    )
  }
  // Dev preview of the Trades page (2026-12-04): made-up requests, friends and another player's cards; sending does nothing
  if (import.meta.env.DEV && location.hash.startsWith('#trades')) {
    const pick = (n: number, k: number) => pool.cards.filter((c) => c.image && !c.image.includes('minimap')).filter((_, i) => i % k === 0).slice(0, n)
    const tc = (c: (typeof pool.cards)[number], i: number) => ({ pullId: `x${c.id}`, cardId: c.id, tier: c.tier, serial: c.tier === 'Common' ? null : 4 + i * 13, foil: i % 4 === 1 })
    const theirs = pick(40, 613).map(tc), mine = demo.owned.map((o, i) => ({ ...o, pullId: o.pullId ?? `p${i}` }))
    const mc = (i: number) => ({ pullId: mine[i]?.pullId ?? 'p0', cardId: mine[i]?.id ?? theirs[0].cardId, tier: pool.byId.get(mine[i]?.id ?? '')?.tier ?? 'Common', serial: mine[i]?.serial ?? null, foil: false })
    const soon = Date.now() + 2 * 86_400_000
    const trades = [
      { id: 't1', status: 'open', from: 'u_maya', to: 'preview', fromName: 'maya_maps', toName: 'you', give: theirs.slice(0, 2), get: [mc(0)], giveStamps: 0, getStamps: 40, expiresAt: soon },
      { id: 't2', status: 'open', from: 'u_jo', to: 'preview', fromName: 'jo_travels', toName: 'you', give: [theirs[5]], get: [mc(1), mc(2)], giveStamps: 120, getStamps: 0, expiresAt: Date.now() + 5 * 3_600_000, counterOf: 't0' },
      { id: 't3', status: 'open', from: 'preview', to: 'u_sam', fromName: 'you', toName: 'sam_99', give: [mc(3)], get: [theirs[9]], giveStamps: 0, getStamps: 0, expiresAt: soon },
      { id: 't4', status: 'accepted', from: 'preview', to: 'u_maya', fromName: 'you', toName: 'maya_maps', give: [mc(4)], get: [theirs[12]], giveStamps: 0, getStamps: 0, expiresAt: soon },
      { id: 't5', status: 'failed', reason: "One of their cards isn't in their collection any more.", from: 'u_sam', to: 'preview', fromName: 'sam_99', toName: 'you', give: [theirs[14]], get: [mc(5)], giveStamps: 0, getStamps: 0, expiresAt: soon },
    ] as unknown as Trade[]
    const friends = [
      { id: 'f1', uids: ['preview', 'u_maya'], from: 'preview', names: { u_maya: 'maya_maps' }, status: 'friends' },
      { id: 'f2', uids: ['preview', 'u_jo'], from: 'u_jo', names: { u_jo: 'jo_travels' }, status: 'friends' },
      { id: 'f3', uids: ['preview', 'u_kit'], from: 'u_kit', names: { u_kit: 'kit_atlas' }, status: 'pending' },
      { id: 'f4', uids: ['preview', 'u_lee'], from: 'preview', names: { u_lee: 'lee_explores' }, status: 'pending' },
    ] as Friendship[]
    const calls = { ...remote.market, playerCards: async (name: string) => ({ uid: 'u', name, cards: theirs }), propose: async () => {}, counter: async () => {}, answerTrade: async () => {}, addFriend: async () => 'sent' as const, answerFriend: async () => {} }
    const tab = location.hash.split('/')[1]
    return (
      <MarketContext.Provider value={{ uid: 'preview', stamps: 640, opened: 12, calls }}>
        <div className="dir-a atlas-root"><SideRail active="market" go={() => {}} hide={[]} extra={<Bell uid="preview" pool={pool} />} />
          <Market pool={pool} start="trades" onClose={() => {}} onBuy={() => {}} tradePreview={{ trades, friends }} free={{ state: { ...demo, owned: mine }, location: 'prompt', onOpen: () => {} }}
            draft={tab === 'new' ? { to: 'maya_maps', get: [theirs[3].pullId] } : tab === 'counter' ? { to: 'maya_maps', counter: trades[0] } : null} />
        </div>
      </MarketContext.Provider>
    )
  }
  // Dev preview of the Atlas as the signed-in game shows it (Select, quick sell); selling here does nothing
  if (import.meta.env.DEV && location.hash === '#atlas') return (
    <MarketContext.Provider value={{ uid: 'preview', stamps: 120, opened: 12, calls: { ...remote.market, quickSell: async (ids) => ids.length * 4 } }}>
      <div className="dir-a atlas-root"><SideRail active="atlas" go={() => {}} hide={[]} />
        <Album pool={pool} state={{ ...demo, owned: demo.owned.map((o, i) => ({ ...o, pullId: o.pullId ?? `p${i}` })) }} onClose={() => {}} stamps={<span />} /></div>
    </MarketContext.Provider>
  )
  if (LIVE && remote.user === undefined) return <p className="p-8 text-center text-muted">Checking sign-in…</p>
  if (LIVE && !remote.user) return <SignIn onSignIn={remote.signIn} />
  const state = LIVE ? remote.state : demo
  if (!state) return <p className="p-8 text-center text-muted">Loading your collection…</p>
  // The hometown question: the demo remembers it in this browser; the real game asks until the first pack is opened
  const skipKey = `ptp-skip-home-${remote.user?.uid ?? ''}`
  const total = discovered(state).size // places discovered, sold ones too (2026-12-03; was every copy held)
  const counts = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
  for (const o of state.owned) { const c = pool.byId.get(o.id); if (c) counts[c.tier]++ }
  const showHome = LIVE ? state.opened === 0 && !state.hometown && !skippedHome(skipKey) : askHome

  return (
    <MarketContext.Provider value={market}>
    <PlayerContext.Provider value={setPlayer}>
    <div className={`dir-a atlas-root ${swap.home && section === 'map' && !packOpen ? 'is-home' : ''}`}>
      {/* Hidden, not removed, under a full page or a pack without the tour (developer, 2026-12-03: hide the globe under the
          other pages). Measured: a still globe costs nothing per frame, but hidden it isn't drawn at all, and it comes
          back instantly with its camera and tiles (rebuilding it would take seconds). */}
      {/* Globe off (developer, 2026-12-05: hide it "so it's a bit easier to run for low-end PCs"): not drawn at all, and
          the globe-free home page (Home.tsx) fills the middle. Switching cross-fades the two (useGlobeSwap). */}
      {swap.map ? (
        <div className={`globe-layer is-${swap.map}`}>
          <WorldMap owned={onMap} hidden={packOpen ? fx !== 'full' : section !== 'map' || !!mapCard} onOpenCard={setMapCard} onReady={swap.mapReady} />
        </div>
      ) : null}
      {swap.home && section === 'map' && !packOpen ? (
        <div className={`hm-layer is-${swap.home}`}>
          <Home pool={pool} owned={owned} found={total} onOpen={setMapCard} onAtlas={() => setSection('atlas')} onGlobe={() => setGlobe('full')} waiting={swap.map === 'wait'} />
        </div>
      ) : null}
      {!packOpen ? (
        <>
          <SideRail active={section} go={(s) => { setMapCard(null); setTradeN(0); setTradeDraft(null); setPlayer(null); setSection(s) }} hide={market ? [] : ['packs', 'market']} onSettings={() => setSettings(true)}
            extra={LIVE && remote.user ? <Bell uid={remote.user.uid} pool={pool} onTrades={() => { setTradeDraft(null); toTrades() }} /> : null} />
          {section === 'map' ? <div className="h-top">
            {/* The map's own tools as one joined group (developer, 2026-12-05: five separate things in a row was too many);
                Settings joins them only on phones, where the rail is a tab bar with no room */}
            <div className="h-tools">
              {globe ? <GlobeButton on={globe === 'full'} waiting={swap.map === 'wait'} /> : null}
              {globe === 'full' && swap.map === 'in' ? <MapFilterButton filter={mapFilter} onChange={setMapFilter} shown={onMap.length} total={owned.length} live={LIVE} /> : null}
              <button className="gb-btn h-panel press h-tools-set" onClick={() => setSettings(true)} aria-haspopup="dialog" aria-label="Settings" title="Settings"><GearIcon /></button>
            </div>
            <Progress found={total} counts={counts} />
            {market ? <StampsChip stamps={market.stamps} onClick={() => setSection('packs')} /> : null}
          </div> : null}
          {section === 'map' && swap.map === 'in' && !swap.home ? <LatestFinds owned={owned} onOpen={setMapCard} onAtlas={() => setSection('atlas')} /> : null}
          {section === 'map' ? <Goals achieved={achieved} onAchievements={() => setSection('achievements')} live={LIVE} daily={LIVE ? remote.daily : undefined} onClaim={LIVE ? remote.claimQuest : undefined} /> : null}
          {!LIVE ? <p className="h-demo">Demo</p> : import.meta.env.MODE !== 'prod' ? <p className="h-demo">Staging</p> : null}
        </>
      ) : null}
      <main className={`atlas-stage ${packOpen ? 'is-open' : ''}`}>
        <PackScreen pool={pool} state={state} onOpen={onOpen} live={LIVE ? { location: remote.location, reset: TESTING ? remote.resetForTesting : undefined, stamps: remote.stamps } : undefined} request={request} onShop={LIVE ? () => setSection('packs') : undefined} onBuy={LIVE ? buy : undefined}
          onAddPack={() => setState((s) => refill({ ...s, packs: Math.min(MAX_PACKS, s.packs + 1) }))}
          onChangeHere={() => setAskHere(true)}
          onResetLocal={() => setState((s) => ({ ...s, localDay: null, lastLocalAt: null }))}
          onActive={setPackOpen} />
      </main>
      {collOpen ? <Album pool={pool} state={state} onClose={toMap} stamps={market ? <StampsChip stamps={market.stamps} onClick={() => setSection('packs')} /> : null} /> : null}
      {mapCard ? (
        <CardModal pool={pool} card={mapCard.card} serial={mapCard.serial} foil={mapCard.foil} variant={mapCard.variant} stamp={stampOf(mapCard, state)} copies={mapCard.copies} each={mapCard.each} onClose={() => setMapCard(null)}
          versions={versionsOf(entries, mapCard)} start={mapCard.key} stampFor={(o) => stampOf(o, state)}
          onMap={() => { const at: [number, number] = [mapCard.card.lon, mapCard.card.lat]; setMapCard(null); setSection('map'); setTimeout(() => fitTo([at], 8), 60) }} />
      ) : null}
      {LIVE && remote.username === null ? (
        <UsernamePicker onSave={remote.setUsername} />
      ) : renaming && remote.username ? (
        <UsernamePicker current={remote.username} onSave={remote.setUsername} onCancel={() => setRenaming(false)} />
      ) : globe === null ? (
        <GlobeChoice />
      ) : showHome && LIVE ? (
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
      {(section === 'packs' || section === 'market') && market ? <Market key={`${section}${tradeN}`} pool={pool} start={section === 'packs' ? 'packs' : tradeN ? 'trades' : 'buy'} onClose={toMap} onBuy={buy} onPacks={() => setSection('packs')}
        draft={tradeN ? tradeDraft : null} free={{ state, location: remote.location, onOpen: openFree }} /> : null}
      {section === 'achievements' && achStats ? (
        <Achievements stats={achStats} opened={state.opened} earned={achEarned} live={LIVE} onClose={toMap} uid={LIVE ? remote.user?.uid : undefined} demoYou={demoYou} />
      ) : null}
      {toasts.length && !packOpen ? <AchievementToast key={toasts[0].join()} ids={toasts[0]} live={LIVE} onDone={nextToast} onOpen={() => { nextToast(); setSection('achievements') }} /> : null}
      {section === 'profile' ? (
        <Profile pool={pool} state={state} owned={owned} onClose={toMap} achieved={achieved} onAchievements={() => setSection('achievements')} name={remote.username ?? undefined}
          onSettings={() => setSettings(true)} settingsOpen={settings} />
      ) : null}
      {settings ? <SettingsDrawer onClose={() => setSettings(false)} account={LIVE ? (<>
          <div className="h-row"><span>Username: {remote.username}<small>Shown on your market listings and trades</small></span>
            <button className="h-ghost press" onClick={() => setRenaming(true)}>Change</button></div>
          <div className="h-row"><span>Signed in with Google<small>Nobody else sees your Google name or email</small></span>
            <button className="h-ghost press" onClick={() => void remote.signOut()}>Sign out</button></div>
        </>) : (
          <div className="h-row"><span>Demo collection<small>Kept in this browser only</small></span><ResetButton onReset={reset} /></div>
        )} /> : null}
      {player ? <PlayerProfile key={player} pool={pool} name={player} me={remote.username} onClose={() => setPlayer(null)} onTrade={market ? tradeWith : undefined} demo={!LIVE} /> : null}
    </div>
    </PlayerContext.Provider>
    </MarketContext.Provider>
  )
}

/** One entry per place (the first: ownedCards puts the best copy first) */
function onePerPlace(list: OwnedCard[]): OwnedCard[] {
  const seen = new Set<string>()
  return list.filter((o) => (seen.has(o.card.id) ? false : (seen.add(o.card.id), true)))
}

function skippedHome(key: string): boolean { try { return localStorage.getItem(key) === '1' } catch { return false } }
function skipHome(key: string) { try { localStorage.setItem(key, '1') } catch { /* asked again next visit */ } }

/** The real game starts signed out: one button, Google sign-in. */
function SignIn({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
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
      <p className="max-w-sm text-xs text-muted">By signing in you agree to the <a className="underline" href="#terms">Terms</a> and the <a className="underline" href="#privacy">Privacy policy</a>.</p>
      <LegalLinks className="absolute inset-x-0 bottom-0 pb-[max(16px,env(safe-area-inset-bottom))]" />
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
