// The real game (Roadmap Phase 2): Google sign-in, and every pack opened by the Cloud Functions in server/
// (openPack, openLocalPack, setHometown). Only used when the app runs with VITE_BACKEND=firebase
// (`npm run dev:staging`); the plain demo (`npm run dev`) keeps rolling packs in the browser.
//
// The player's state is read live from Firestore, which the security rules allow for their own documents only:
//   pack_state/{uid}  packs, nextRefill, opened, localDay
//   users/{uid}       hometownCard, username
//   pulls (uid == me) every card they own
import { initializeApp, type FirebaseApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { collection, doc, getFirestore, onSnapshot, query, updateDoc, where, type Timestamp } from 'firebase/firestore'
import type { Daily } from './quests'
import { getFunctions, httpsCallable, type FunctionsError } from 'firebase/functions'
import type { Stats } from './awards'
import { useEffect, useMemo, useState } from 'react'
import type { Pool, Tier, Variant } from './data'
import type { PackSpec } from './shop'
import type { Finish } from './marketData'
import { MAX_PACKS, refill, type GameState, type Hometown, type Owned, type Pulled } from './game'

export const LIVE = import.meta.env.VITE_BACKEND === 'firebase'
// Testing tools (refill packs, new local pack) only against staging; the server refuses them anywhere else too
export const TESTING = LIVE && import.meta.env.VITE_FIREBASE_PROJECT_ID === 'pull-the-planet-staging'

let app: FirebaseApp | null = null
export function firebase(): FirebaseApp {
  app ??= initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  })
  return app
}

interface ServerPull { cardId: string; tier: Tier; serial: number | null; cap: number | null; foil: boolean; variant?: Variant; hometown?: boolean; localTown?: string; fresh?: number; pullId?: string }
interface PullDoc extends ServerPull { at?: Timestamp; id: string; listing?: string; fav?: boolean }
interface PackDoc {
  packs?: number; nextRefill?: number | null; opened?: number; localDay?: string; lastLocalAt?: number; stamps?: number; daily?: Daily; premium?: number; held?: number
  stats?: Stats & { v?: number }; ach?: Record<string, number> // achievements (server achievements.ts)
}

// Stamps (Decisions 2026-12-03; the server's packs.ts has the same numbers and is the one that counts)
export const STARTING_STAMPS = 100
export const PACK_PRICE = 100
export const STAMPS_PER_PACK = 0 // was 20 until 2026-12-05; same as server/functions/src/packs.ts

const townOf = (pool: Pool, id: string | undefined): Hometown | null => {
  const c = id ? pool.byId.get(id) : undefined
  return c ? { id: c.id, label: c.label, lat: c.lat, lon: c.lon } : null
}

function toPulled(pool: Pool, p: ServerPull): Pulled | null {
  const card = pool.byId.get(p.cardId)
  if (!card) return null // a card the server has but this browser's pool doesn't (shouldn't happen: same index)
  return { card, serial: p.serial, cap: p.cap, foil: p.foil, variant: p.variant, hometown: p.hometown, local: townOf(pool, p.localTown)?.label, fresh: p.fresh, pullId: p.pullId }
}

/** Turn a function error into a sentence for the player. */
function message(e: unknown): string {
  const err = e as FunctionsError
  const details = err.details as { nextRefill?: number; nextLocal?: number } | undefined
  const when = (t?: number) => (t ? ` Next one at ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : '')
  if (err.code === 'functions/resource-exhausted') return `${err.message}${when(details?.nextRefill ?? details?.nextLocal)}`
  if (err.code === 'functions/failed-precondition' || err.code === 'functions/invalid-argument') return err.message
  if (err.code === 'functions/unauthenticated') return 'Sign in again to open packs.'
  return 'Something went wrong opening the pack. Try again in a moment.'
}

const MAC = /Mac/.test(navigator.platform || navigator.userAgent)
/** Why the browser gave no position, in words the player can act on. A site can have permission and still get nothing
 *  when the computer itself keeps location from the browser (a friend's Mac, 2026-12-03: "Could not get your location"
 *  with location allowed for the site). */
function locationError(e: GeolocationPositionError): string {
  if (e.code === e.PERMISSION_DENIED) return 'Location is blocked for this site. Allow it from the icon at the left of the address bar, then try again.'
  if (e.code === e.TIMEOUT) return 'Finding your location took too long. Try again.'
  return MAC
    ? "Your Mac didn't share a location with the browser. Turn it on in System Settings > Privacy & Security > Location Services (for your browser too), restart the browser, and try again."
    : "Your device didn't share a location with the browser. Check that location is on in your system settings (on Windows: Settings > Privacy & security > Location) and that Wi-Fi is on, then try again."
}

/** The browser's position, rounded to about 1 km (only the nearest town is kept, on the server). */
function position(): Promise<{ lat: number; lon: number }> {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) { rej(new Error('This browser has no location.')); return }
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 }),
      (e) => rej(new Error(locationError(e))),
      { enableHighAccuracy: false, timeout: 30000, maximumAge: 10 * 60 * 1000 },
    )
  })
}

export type LocationAccess = 'granted' | 'prompt' | 'denied' | 'unknown'

export interface Remote {
  user: User | null | undefined // undefined while Firebase checks for a saved sign-in
  state: GameState | null // null until the first read arrives
  location: LocationAccess
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  open: (kind: 'normal' | 'local' | 'bought' | 'premium', spec?: PackSpec) => Promise<Pulled[]> // spec: which pack a bought one is
  stamps: number | null // null until the first read arrives
  held: number // Stamps set aside for the player's open card requests (requests.ts, 2026-12-05)
  daily: Daily | null // today's quest progress (quests.ts); null until the first read arrives
  claimQuest: (id: string) => Promise<number> // resolves with the Stamps it paid
  opened: number // packs opened, ever (selling needs MIN_PACKS_TO_SELL)
  market: MarketCalls
  setHometown: () => Promise<string> // from the player's location; resolves with the town's name
  username: string | null | undefined // undefined while loading, null until the player picks one
  setUsername: (name: string) => Promise<void> // throws an Error with a sentence for the player (taken, too short)
  resetForTesting: (which: 'normal' | 'local') => Promise<void>
  /** Achievements: the server's totals (null until kept: syncAchievements builds them) and the steps earned, with when */
  achievements: { stats: Stats | null; earned: Record<string, number> } | null
}

/** The market's server calls (functions/src/market.ts). Each throws an Error with a sentence for the player. */
export interface MarketCalls {
  list: (pullId: string, price: number) => Promise<void>
  cancel: (listingId: string) => Promise<void>
  buy: (listingId: string) => Promise<void>
  report: (listingId: string, reason: 'price' | 'other') => Promise<void>
  quickSell: (pullIds: string[]) => Promise<number> // resolves with the Stamps earned
  /** Star a card to keep it (quick sell skips starred cards). Written straight to the card; the rules allow only `fav`. */
  star: (pullIds: string[], on: boolean) => Promise<void>
  // Trading and friends (functions/src/trades.ts, 2026-12-04)
  propose: (to: string, offer: OfferIn) => Promise<void>
  answerTrade: (id: string, how: 'accept' | 'decline' | 'cancel') => Promise<void>
  counter: (id: string, offer: OfferIn) => Promise<void>
  playerCards: (name: string) => Promise<{ uid: string; name: string; cards: TradeCard[] }>
  addFriend: (name: string) => Promise<'sent' | 'friends'>
  /** Accept a friend request, or (accept false) decline it, cancel yours, or unfriend */
  answerFriend: (uid: string, accept: boolean) => Promise<void>
  // Card requests (functions/src/requests.ts, 2026-12-05). A counter offer is `propose` with the request's id.
  postRequest: (cardId: string, finish: Finish, price: number) => Promise<void>
  cancelRequest: (id: string) => Promise<void>
  fillRequest: (id: string, pullId: string) => Promise<number> // resolves with the Stamps earned, after the fee
  sweepRequests: () => Promise<void> // close your own requests past their time
  setShowcase: (pullIds: string[]) => Promise<void> // your profile's showcase, up to 6 of your cards in order (2026-12-05)
}

/** One card in a trade, as the server stores it in the request */
export interface TradeCard { pullId: string; cardId: string; tier: Tier; serial: number | null; foil: boolean; variant?: Variant; listed?: boolean }
/** An offer from the sender's side: their cards (give), the other player's (get), Stamps on one side */
export interface OfferIn { give: string[]; get: string[]; giveStamps: number; getStamps: number; /** a counter offer to this card request */ requestId?: string }

async function call<T = unknown>(name: string, data: object): Promise<T> {
  try {
    return (await httpsCallable<object, T>(getFunctions(firebase(), 'us-central1'), name)(data)).data
  } catch (e) {
    const code = (e as FunctionsError).code ?? ''
    // The server's refusals are already sentences for the player
    if (/invalid-argument|failed-precondition|not-found|already-exists|resource-exhausted|permission-denied/.test(code)) throw new Error((e as Error).message)
    if (code === 'functions/unauthenticated') throw new Error('Sign in again first.')
    throw new Error('Something went wrong. Try again in a moment.')
  }
}
/** A bug report or a message to the developer (server reports.ts). Needs a sign-in. */
export const sendReport = (r: { kind: 'bug' | 'contact' | 'privacy'; text: string; reply?: string; page: string; ua: string; screen: string }) =>
  call<{ id: string }>('sendReport', r)
/** Whether a player is signed in right now (the report form asks before sending). */
export const signedIn = () => LIVE && !!getAuth(firebase()).currentUser
/**
 * Wake the game's server functions before the player needs them (2026-12-04: "everything is really slow"). Each Cloud
 * Function is its own server that shuts down when nobody uses it for a while; the first call after that waits 2-3 s
 * for it to start (measured: 2.3-3.1 s cold, 0.13 s warm). A request without a sign-in is turned away at once and
 * changes nothing, but it starts the server, so the real call a moment later finds it running. Sent when the game
 * loads and every 5 minutes while the tab is open.
 */
const WARM = ['openPack', 'buyPack', 'openPremium', 'openLocalPack', 'claimQuest', 'quickSell', 'listCard', 'buyListing', 'proposeTrade', 'answerTrade', 'playerCards', 'syncAchievements', 'request', 'setShowcase']
function warmUp() {
  const project = import.meta.env.VITE_FIREBASE_PROJECT_ID
  if (!LIVE || !project) return
  for (const name of WARM) {
    void fetch(`https://us-central1-${project}.cloudfunctions.net/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"data":{}}', keepalive: true,
    }).catch(() => { /* only a wake-up call */ })
  }
}
let warming = 0
function keepWarm() {
  if (warming) return
  warmUp()
  warming = window.setInterval(() => { if (document.visibilityState === 'visible') warmUp() }, 5 * 60 * 1000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') warmUp() })
}

const MARKET: MarketCalls = {
  propose: async (to, offer) => { await call('proposeTrade', { to, ...offer }) },
  answerTrade: async (id, how) => { await call('answerTrade', { id, how }) },
  counter: async (id, offer) => { await call('answerTrade', { id, how: 'counter', ...offer }) },
  playerCards: (name) => call('playerCards', { name }),
  addFriend: async (name) => (await call<{ result: 'sent' | 'friends' }>('friend', { name })).result,
  answerFriend: async (uid, accept) => { await call('friend', { uid, accept }) },
  postRequest: async (cardId, finish, price) => { await call('request', { how: 'post', cardId, finish, price }) },
  cancelRequest: async (id) => { await call('request', { how: 'cancel', id }) },
  fillRequest: async (id, pullId) => (await call<{ got: number }>('request', { how: 'fill', id, pullId })).got,
  sweepRequests: async () => { await call('request', { how: 'sweep' }) },
  setShowcase: async (pullIds) => { await call('setShowcase', { pullIds }) },
  list: async (pullId, price) => { await call('listCard', { pullId, price }) },
  cancel: async (listingId) => { await call('cancelListing', { listingId }) },
  buy: async (listingId) => { await call('buyListing', { listingId }) },
  report: async (listingId, reason) => { await call('reportListing', { listingId, reason }) },
  quickSell: async (pullIds) => (await call<{ stamps: number }>('quickSell', { pullIds })).stamps,
  star: async (pullIds, on) => {
    const db = getFirestore(firebase())
    try { await Promise.all(pullIds.map((id) => updateDoc(doc(db, 'pulls', id), { fav: on }))) } catch { throw new Error("Couldn't star that card. Try again in a moment.") }
  },
}

export function useRemote(pool: Pool | null): Remote {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [pack, setPack] = useState<PackDoc | null>(null)
  const [home, setHome] = useState<string | undefined>()
  const [username, setName] = useState<string | null | undefined>()
  const [pulls, setPulls] = useState<PullDoc[] | null>(null)
  const [found, setFound] = useState<string[]>([])
  const [location, setLocation] = useState<LocationAccess>('unknown')
  const [lastTown, setLastTown] = useState<string | undefined>()

  useEffect(() => (LIVE ? onAuthStateChanged(getAuth(firebase()), setUser) : undefined), [])
  useEffect(() => { if (LIVE) keepWarm() }, [])
  // Achievements: a player whose totals aren't kept yet (from before achievements) has them rebuilt from their history
  // once; the server pays what they had already reached. Once per signed-in session at most.
  const [synced, setSynced] = useState<string | null>(null)
  useEffect(() => {
    if (!LIVE || !user || !pack || synced === user.uid) return
    if (pack.stats?.v === 1 || !pack.opened) return
    setSynced(user.uid)
    void call('syncAchievements', {}).catch(() => setSynced(null))
  }, [user, pack, synced])

  // Live reads of this player's own documents
  useEffect(() => {
    if (!LIVE || !user) { setPack(null); setHome(undefined); setName(undefined); setPulls(null); return }
    const db = getFirestore(firebase())
    const offs = [
      onSnapshot(doc(db, 'pack_state', user.uid), (s) => setPack((s.data() as PackDoc | undefined) ?? {})),
      onSnapshot(doc(db, 'users', user.uid), (s) => { setHome(s.data()?.hometownCard as string | undefined); setName((s.data()?.username as string | undefined) ?? null) }),
      // Cards you buy arrive here and cards you sell leave (a sale moves the pull's uid)
      // Every place ever had, sold ones too (the Atlas shows those as discovered)
      onSnapshot(query(collection(db, 'found'), where('uid', '==', user.uid)), (s) => setFound(s.docs.map((d) => d.data().cardId as string)), () => setFound([])),
      onSnapshot(query(collection(db, 'pulls'), where('uid', '==', user.uid)), (s) => setPulls(s.docs.map((d) => ({ ...(d.data() as PullDoc), id: d.id })))),
    ]
    return () => offs.forEach((f) => f())
  }, [user])

  // Whether the browser will hand over a location (developer, 2026-11-28: local packs only for players who allow it)
  useEffect(() => {
    if (!LIVE || !navigator.permissions) return
    let status: PermissionStatus | null = null
    navigator.permissions.query({ name: 'geolocation' }).then((s) => {
      status = s
      setLocation(s.state)
      s.onchange = () => setLocation(s.state)
    }).catch(() => setLocation('unknown'))
    return () => { if (status) status.onchange = null }
  }, [])

  const state = useMemo<GameState | null>(() => {
    if (!pool || !pack || !pulls) return null
    const owned: Owned[] = pulls.map((p) => ({
      id: p.cardId, serial: p.serial, at: p.at?.toMillis() ?? Date.now(),
      hometown: p.hometown || undefined, foil: p.foil || undefined, variant: p.variant, local: townOf(pool, p.localTown)?.label,
      pullId: p.id, listing: p.listing, fav: p.fav || undefined,
    })).sort((a, b) => a.at - b.at)
    // A brand-new player has no pack_state yet: the server starts them with a full stock
    const s: GameState = {
      packs: pack.packs ?? MAX_PACKS, nextRefill: pack.nextRefill ?? null, opened: pack.opened ?? 0,
      owned, mints: {}, hometown: townOf(pool, home),
      // Where the player is isn't known until they open a local pack; this only labels the section
      here: location === 'denied' ? null : { id: 'here', label: townOf(pool, lastTown)?.label ?? 'you', lat: 0, lon: 0 },
      localDay: pack.localDay ?? null, lastLocalAt: pack.lastLocalAt ?? null, found, premium: pack.premium ?? 0,
    }
    return refill(s)
  }, [pool, pack, pulls, home, location, lastTown, found])

  return {
    username,
    setUsername: async (name: string) => { await call('setUsername', { name }) },
    user, state, location, market: MARKET,
    stamps: pack ? pack.stamps ?? STARTING_STAMPS : null,
    held: pack?.held ?? 0,
    daily: pack ? pack.daily ?? null : null,
    achievements: pack ? { stats: pack.stats?.v === 1 ? pack.stats : null, earned: pack.ach ?? {} } : null,
    claimQuest: async (id: string) => (await call<{ stamps: number }>('claimQuest', { id })).stamps,
    opened: pack?.opened ?? 0,
    signIn: async () => { await signInWithPopup(getAuth(firebase()), new GoogleAuthProvider()) },
    signOut: () => signOut(getAuth(firebase())),
    open: async (kind, spec = { type: 'normal' }) => {
      if (!pool) return []
      const fns = getFunctions(firebase(), 'us-central1')
      try {
        if (kind === 'local') {
          const at = await position()
          const res = await httpsCallable<object, { town: string; pulls: ServerPull[] }>(fns, 'openLocalPack')({ ...at, offsetMin: -new Date().getTimezoneOffset() })
          setLastTown(res.data.town)
          return res.data.pulls.map((p) => toPulled(pool, p)).filter((p): p is Pulled => !!p)
        }
        if (kind === 'bought') {
          const at = spec.type === 'local' ? await position() : {}
          const res = await httpsCallable<object, { town?: string; pulls: ServerPull[] }>(fns, 'buyPack')({ ...spec, ...at })
          if (res.data.town) setLastTown(res.data.town)
          return res.data.pulls.map((p) => toPulled(pool, p)).filter((p): p is Pulled => !!p)
        }
        const res = await httpsCallable<object, { pulls: ServerPull[] }>(fns, kind === 'premium' ? 'openPremium' : 'openPack')({})
        return res.data.pulls.map((p) => toPulled(pool, p)).filter((p): p is Pulled => !!p)
      } catch (e) {
        throw new Error(e instanceof Error && !(e as FunctionsError).code ? e.message : message(e))
      }
    },
    setHometown: async () => {
      try {
        const at = await position()
        const res = await httpsCallable<object, { town: string }>(getFunctions(firebase(), 'us-central1'), 'setHometown')(at)
        return (pool && townOf(pool, res.data.town)?.label) ?? 'your town'
      } catch (e) {
        throw new Error(e instanceof Error && !(e as FunctionsError).code ? e.message : (e as FunctionsError).message)
      }
    },
    resetForTesting: async (which) => {
      await httpsCallable(getFunctions(firebase(), 'us-central1'), 'resetPacksForTesting')({ which })
    },
  }
}
