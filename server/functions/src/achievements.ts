// Achievements (developer, 2026-12-04: "we need achievements"; Stamps paid automatically, an Achievements page, tiers,
// about 40). The server keeps a few running totals per player (pack_state/{uid}.stats) and, whenever they change (a
// pack, a market sale or purchase, a quest claim), pays every achievement step newly reached in the same transaction:
// pack_state.ach records { [id]: when }, pack_state.stamps goes up. Nothing can be claimed twice or faked from the
// browser (pack_state is server-only). The website has the same list (web/src/achievements.ts): keep the two in step.
//
// Players from before achievements: their totals are rebuilt once from their history (syncAchievements), and what
// they had already reached is paid then.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore'
import { LIMITED, TIERS, type Pool, type PoolCard, type Tier, type Variant } from './pool.js'
import { distanceKm, stampsOf, type PackState, type Pull } from './packs.js'

export const STATS_VERSION = 1
export interface Stats {
  v: number
  places: number // distinct places found (packs and market purchases), kept after selling
  byTier: Record<Tier, number> // distinct places found, per rarity
  countries: string[]
  states: string[] // US states (two letters)
  near: number // distinct places within NEAR_KM of the player's home town
  variants: number // foil and variant copies pulled
  local: number // local-pack copies pulled
  limited: number // limited-run copies pulled (Gold, Glitched, Starlight)
  obsidian: number // Obsidian 1 of 1s pulled
  serialOne: number // copies pulled as No. 1
  sold: number // cards sold to other players on the market
  bought: number // cards bought from other players
  quests: number // daily quests claimed
  sweeps: number // days with all three quests claimed
}
export const NEAR_KM = 50
const US_STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '))

export const emptyStats = (): Stats => ({
  v: STATS_VERSION, places: 0, byTier: { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 }, countries: [], states: [], near: 0,
  variants: 0, local: 0, limited: 0, obsidian: 0, serialOne: 0, sold: 0, bought: 0, quests: 0, sweeps: 0,
})

type Metric = (st: Stats, opened: number) => number
const atLeast = (st: Stats, t: Tier) => TIERS.slice(TIERS.indexOf(t)).reduce((a, x) => a + (st.byTier[x] ?? 0), 0)
/** Every achievement: `steps` are the targets, with the Stamps each pays. One step: a one-off; three: bronze, silver, gold. */
export const ACHIEVEMENTS: { key: string; metric: Metric; steps: [number, number][] }[] = [
  { key: 'places', metric: (s) => s.places, steps: [[100, 25], [1000, 100], [10000, 500]] },
  { key: 'countries', metric: (s) => s.countries.length, steps: [[5, 25], [15, 100], [30, 400]] },
  { key: 'states', metric: (s) => s.states.length, steps: [[10, 25], [30, 100], [50, 400]] },
  { key: 'rare', metric: (s) => atLeast(s, 'Rare'), steps: [[25, 25], [250, 100], [2500, 500]] },
  { key: 'epic', metric: (s) => atLeast(s, 'Epic'), steps: [[5, 25], [50, 100], [500, 500]] },
  { key: 'legendary', metric: (s) => atLeast(s, 'Legendary'), steps: [[1, 50], [10, 150], [100, 600]] },
  { key: 'variants', metric: (s) => s.variants, steps: [[5, 25], [25, 100], [100, 400]] },
  { key: 'packs', metric: (_, opened) => opened, steps: [[10, 25], [100, 100], [1000, 500]] },
  { key: 'local', metric: (s) => s.local, steps: [[5, 25], [25, 100], [100, 400]] },
  { key: 'sold', metric: (s) => s.sold, steps: [[1, 25], [10, 100], [50, 400]] },
  { key: 'bought', metric: (s) => s.bought, steps: [[1, 25], [10, 100], [50, 400]] },
  { key: 'quests', metric: (s) => s.quests, steps: [[10, 25], [50, 100], [250, 500]] },
  { key: 'mythic', metric: (s) => s.byTier.Mythic ?? 0, steps: [[1, 200]] },
  { key: 'obsidian', metric: (s) => s.obsidian, steps: [[1, 500]] },
  { key: 'limited', metric: (s) => s.limited, steps: [[1, 150]] },
  { key: 'rainbow', metric: (s) => TIERS.filter((t) => (s.byTier[t] ?? 0) > 0).length, steps: [[5, 100]] },
  { key: 'home', metric: (s) => s.near, steps: [[10, 50]] },
  { key: 'numberOne', metric: (s) => s.serialOne, steps: [[1, 100]] },
  { key: 'sweep', metric: (s) => s.sweeps, steps: [[1, 50]] },
]
/** An achievement step's id: the key, and for tiered ones the step (1 bronze, 2 silver, 3 gold). */
export const stepId = (key: string, i: number, n: number) => (n === 1 ? key : `${key}-${i + 1}`)

/** The Stamps the recorded steps paid (tests use it to keep their sums exact). */
export function paidFor(ach: Record<string, unknown> | undefined): number {
  let n = 0
  for (const a of ACHIEVEMENTS) a.steps.forEach(([, pay], i) => { if (ach?.[stepId(a.key, i, a.steps.length)]) n += pay })
  return n
}

/** The steps reached but not yet recorded in `ach`, and the Stamps they pay. */
export function newlyEarned(st: Stats, opened: number, ach: Record<string, unknown>): { ids: string[]; stamps: number } {
  const ids: string[] = []
  let stamps = 0
  for (const a of ACHIEVEMENTS) {
    const have = a.metric(st, opened)
    a.steps.forEach(([need, pay], i) => {
      const id = stepId(a.key, i, a.steps.length)
      if (have >= need && !ach[id]) { ids.push(id); stamps += pay }
    })
  }
  return { ids, stamps }
}

const countryOf = (c: PoolCard) => c.country ?? c.region.split('-')[0]
/** Count a place found for the first time. */
export function addPlace(st: Stats, card: PoolCard, home?: { lat: number; lon: number }) {
  st.places++
  st.byTier[card.tier] = (st.byTier[card.tier] ?? 0) + 1
  const cc = countryOf(card)
  if (!st.countries.includes(cc)) st.countries.push(cc)
  const s = card.region.startsWith('US-') ? card.region.slice(3) : ''
  if (US_STATES.has(s) && !st.states.includes(s)) st.states.push(s)
  if (home && distanceKm(home.lat, home.lon, card.lat, card.lon) <= NEAR_KM) st.near++
}
/** Count a copy pulled from a pack. */
export function addPull(st: Stats, p: Pull) {
  if (p.foil || p.variant) st.variants++
  if (p.localTown) st.local++
  if (p.variant && p.variant !== 'obsidian' && LIMITED[p.variant as Variant]) st.limited++
  if (p.variant === 'obsidian') st.obsidian++
  if (p.serial === 1) st.serialOne++
}

type StateData = (Partial<PackState> & { stats?: Stats; ach?: Record<string, number> }) | undefined
/** The player's totals if they are being kept, or null (an older player not rebuilt yet: syncAchievements does it). */
export function statsOf(s: StateData): Stats | null {
  const st = s?.stats
  return st && st.v === STATS_VERSION ? { ...emptyStats(), ...st, byTier: { ...emptyStats().byTier, ...st.byTier }, countries: [...st.countries], states: [...st.states] } : null
}

/**
 * The fields to write after the totals changed: the new totals, the steps newly reached, and the Stamps (on top of
 * `stamps`, what the caller is already setting). Returns the fields and what was earned.
 */
export function award(st: Stats, s: StateData, stamps: number): { fields: Record<string, unknown>; earned: string[]; paid: number } {
  const ach = { ...(s?.ach ?? {}) }
  const { ids, stamps: pay } = newlyEarned(st, s?.opened ?? 0, ach)
  const now = Date.now()
  for (const id of ids) ach[id] = now
  return { fields: { stats: st, ach, stamps: stamps + pay }, earned: ids, paid: pay }
}

/** In a transaction that already read the player's pack_state: update the totals with `change`, pay what's newly
 *  reached. Does nothing for a player whose totals aren't kept yet. `stamps`: the balance the caller is writing. */
export function bumpStats(tx: Transaction, ref: DocumentReference, s: StateData, stamps: number, change: (st: Stats) => void): boolean {
  const st = statsOf(s)
  if (!st) return false
  change(st)
  const { fields } = award(st, s, stamps)
  tx.set(ref, fields, { mergeFields: Object.keys(fields) })
  return true
}

/**
 * Build a player's totals from their history, once (players from before achievements, and anyone whose totals are
 * missing): places from found/ and the cards they still own, copies from their pulls, sales and purchases from the
 * market. Quests claimed before achievements aren't known and start at 0. Pays every step already reached.
 * Returns the ids earned.
 */
export async function syncAchievements(db: Firestore, pool: Pool, uid: string): Promise<string[]> {
  const ref = db.doc(`pack_state/${uid}`)
  if (statsOf((await ref.get()).data() as StateData)) return []
  const [found, pulls, sold, bought, user] = await Promise.all([
    db.collection('found').where('uid', '==', uid).get(),
    db.collection('pulls').where('uid', '==', uid).get(),
    db.collection('listings').where('sellerUid', '==', uid).where('status', '==', 'sold').count().get(),
    db.collection('listings').where('buyerUid', '==', uid).where('status', '==', 'sold').count().get(),
    db.doc(`users/${uid}`).get(),
  ])
  const homeId = user.data()?.hometownCard as string | undefined
  const home = homeId ? pool.byId.get(homeId) : undefined
  const st = emptyStats()
  const places = new Set<string>([...found.docs.map((d) => d.data().cardId as string), ...pulls.docs.map((d) => d.data().cardId as string)])
  for (const id of places) { const c = pool.byId.get(id); if (c) addPlace(st, c, home) }
  // Copies the player pulled themselves (not ones bought: those have prevOwners)
  for (const d of pulls.docs) { const p = d.data(); if (!p.prevOwners) addPull(st, p as Pull) }
  st.sold = sold.data().count
  st.bought = bought.data().count
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const s = snap.data() as StateData
    if (statsOf(s)) return []
    const { fields, earned } = award(st, s, stampsOf(s))
    tx.set(ref, fields, { mergeFields: Object.keys(fields) })
    return earned
  })
}

