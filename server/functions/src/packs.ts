// Pack opening on the server (Roadmap Phase 2): everything that decides what a player pulled runs here, never in
// the browser. The rules match the web demo (web/src/game.ts); see pool.ts for caps, numbering, odds and foil.
//
// Firestore layout
//   pack_state/{uid}       { packs, nextRefill (ms), opened, localDay?, lastLocalAt? }
//                          timed packs: one per REFILL_MS, at most MAX_PACKS; plus one local pack a day
//   serials/{key}_{n}      { cardId, foil, serial, uid, at }      one document per numbered copy (the source of truth)
//   mintCounts/{key}       { minted, cap }                        running total of numbered copies (public)
//                          key = cardId for plain copies, cardId~foil for foils (a separate run)
//   pulls/{autoId}         { uid, packId, kind, cardId, tier, serial, foil, breakout?, hometown?, localTown?, at }
//   users/{uid}            { hometownCard? }                      the town picked for the first (hometown) pack
//
// Minting: see mint(). A capped card that is fully claimed re-rolls its slot (no tier is capped now). Commons have no serial.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { BREAKOUT_ODDS, CAPS, FOIL_ODDS, NUMBERED, ODDS, TIERS, canBeFoil, canBreakout, type Pool, type PoolCard, type Tier } from './pool.js'

export const PACK_SIZE = 5
export const MAX_PACKS = 3
export const REFILL_MS = 2 * 60 * 60 * 1000
export const HOMETOWN_KM = 50
// Local pack (Decisions 2026-11-26): cards within 50 km, widening to 150 km, then the province or state
export const LOCAL_RADII_KM = [50, 150]
// A new local pack each day in the player's time zone, and never two within this long (so changing the time zone
// can't buy a second pack)
export const LOCAL_MIN_GAP_MS = 12 * 60 * 60 * 1000
const MAX_REROLLS = 50

export class NoPacks extends Error {
  constructor(public nextRefill: number | null) { super('No packs left') }
}
export class LocalUsed extends Error {
  constructor(public nextLocal: number) { super('Local pack already opened today') }
}

export interface PackState { packs: number; nextRefill: number | null; opened: number; localDay?: string; lastLocalAt?: number }
export interface Pull {
  cardId: string; tier: Tier; serial: number | null; cap: number | null; foil: boolean
  breakout?: boolean; hometown?: boolean; localTown?: string
}

export function refill(s: PackState, now: number): PackState {
  if (s.packs >= MAX_PACKS) return { ...s, nextRefill: null }
  let { packs, nextRefill } = s
  if (nextRefill == null) nextRefill = now + REFILL_MS
  while (packs < MAX_PACKS && nextRefill <= now) { packs += 1; nextRefill += REFILL_MS }
  return { ...s, packs, nextRefill: packs >= MAX_PACKS ? null : nextRefill }
}

export function rollTier(rand: () => number): Tier {
  let x = rand()
  for (const t of [...TIERS].reverse()) {
    if (x < ODDS[t]) return t
    x -= ODDS[t]
  }
  return 'Common'
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

const emptyState = (): PackState => ({ packs: MAX_PACKS, nextRefill: null, opened: 0 })

/** Take one timed pack from the player's stock (with refills), in a transaction. Returns how many they had opened before. */
async function takePack(db: Firestore, uid: string, now: number): Promise<number> {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const snap = await tx.get(ref)
    const s = refill((snap.data() as PackState | undefined) ?? emptyState(), now)
    if (s.packs < 1) throw new NoPacks(s.nextRefill)
    const packs = s.packs - 1
    tx.set(ref, { packs, opened: s.opened + 1, nextRefill: s.nextRefill ?? (packs < MAX_PACKS ? now + REFILL_MS : null) }, { merge: true })
    return s.opened
  })
}

/** The player's calendar day (YYYY-MM-DD) for a UTC offset in minutes (as Date.getTimezoneOffset() gives, sign flipped). */
export function dayKey(now: number, offsetMin: number): string {
  return new Date(now + offsetMin * 60000).toISOString().slice(0, 10)
}

/** Use up today's local pack, in a transaction. Throws LocalUsed with when the next one is ready. */
async function takeLocal(db: Firestore, uid: string, now: number, offsetMin: number): Promise<void> {
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const snap = await tx.get(ref)
    const s = (snap.data() as PackState | undefined) ?? emptyState()
    const day = dayKey(now, offsetMin)
    const sinceLast = now - (s.lastLocalAt ?? 0)
    if (s.localDay === day || sinceLast < LOCAL_MIN_GAP_MS) {
      const midnight = Date.parse(`${day}T00:00:00Z`) - offsetMin * 60000 + 86400000
      throw new LocalUsed(Math.max(midnight, (s.lastLocalAt ?? 0) + LOCAL_MIN_GAP_MS))
    }
    // A player whose very first pack is a local one also gets their timed-pack stock set up here
    tx.set(ref, { ...(snap.exists ? {} : emptyState()), localDay: day, lastLocalAt: now }, { merge: true })
  })
}

const ALREADY_EXISTS = 6 // gRPC status for create() on a document that exists
const RECHECK_EVERY = 8 // conflicts before re-reading the counter to jump ahead

/** Claim the next copy of a numbered card (plain or foil run) for `uid`. Returns the serial, or null if the card is
 *  capped and fully claimed (no tier has a cap since 2026-12-02; Mythics were 1 of 1).
 *
 *  Each copy is its own document, serials/{key}_{n}, claimed with create(). Firestore lets exactly one create() of a
 *  document succeed, so a serial can never be handed out twice, and no claim ever waits on a lock. A claim that loses
 *  tries the next number. mintCounts/{key}.minted is a running total (bumped after each claim) that tells the next
 *  claim where to start; it can lag behind under load, which only costs a few extra tries.
 *
 *  Why not one transaction on a counter (the first design): with 500 players claiming the same card at once,
 *  transactions on the single counter document hit lock timeouts and deadlines instead of queueing (load test,
 *  2026-11-26). */
export async function mint(db: Firestore, card: PoolCard, opts: { uid?: string; foil?: boolean } = {}): Promise<number | null> {
  const foil = !!opts.foil
  if (!NUMBERED[card.tier]) throw new Error(`${card.tier} cards are not numbered`)
  if (foil && !canBeFoil(card.tier)) throw new Error(`${card.tier} cards have no foil`)
  const cap = foil ? null : CAPS[card.tier]
  const key = foil ? `${card.id}~foil` : card.id
  const counter = db.doc(`mintCounts/${key}`)
  const minted = async () => ((await counter.get()).data()?.minted as number | undefined) ?? 0
  let n = (await minted()) + 1
  for (let conflicts = 0; cap == null || n <= cap; ) {
    try {
      await db.doc(`serials/${key}_${n}`).create({ cardId: card.id, foil, serial: n, uid: opts.uid ?? '', at: FieldValue.serverTimestamp() })
    } catch (e) {
      if ((e as { code?: number }).code !== ALREADY_EXISTS) throw e
      // Someone got this number first: try the next, and now and then jump to where the counter says we are
      conflicts++
      n = conflicts % RECHECK_EVERY === 0 ? Math.max(n + 1, (await minted()) + 1) : n + 1
      if (conflicts > 100000) throw new Error(`could not claim a serial for ${key}`)
      continue
    }
    await counter.set({ minted: FieldValue.increment(1), cap }, { merge: true })
    return n
  }
  return null
}

/** Cards a local pack can hold, by tier: the nearest ring that has any of that tier, else the province or state,
 *  else the country, else anywhere (so a pack from a tiny island still fills). */
export function localPools(pool: Pool, town: PoolCard): Record<Tier, PoolCard[]> {
  const rings = LOCAL_RADII_KM.map(() => [] as PoolCard[])
  const region: PoolCard[] = [], country: PoolCard[] = []
  const cc = town.region.split('-')[0]
  for (const c of pool.cards) {
    const d = distanceKm(town.lat, town.lon, c.lat, c.lon)
    LOCAL_RADII_KM.forEach((r, i) => { if (d <= r) rings[i].push(c) })
    if (c.region === town.region) region.push(c)
    if (c.region.split('-')[0] === cc) country.push(c)
  }
  const out = {} as Record<Tier, PoolCard[]>
  for (const t of TIERS) out[t] = [...rings, region, country].map((cs) => cs.filter((c) => c.tier === t)).find((cs) => cs.length) ?? []
  return out
}

/** Roll the cards for one pack and claim their serials. Shared by normal and local packs. */
async function fill(db: Firestore, pool: Pool, uid: string, rand: () => number, o: {
  byTier: Record<Tier, PoolCard[]>; hometown?: PoolCard; localTown?: string
}): Promise<Pull[]> {
  const taken = new Set<string>()
  const pulls: Pull[] = []
  const pick = (xs: PoolCard[]) => xs[Math.floor(rand() * xs.length)]

  const claim = async (card: PoolCard | undefined, hometown = false): Promise<boolean> => {
    if (!card || taken.has(card.id)) return false
    const foil = canBeFoil(card.tier) && rand() < FOIL_ODDS
    let serial: number | null = null
    if (NUMBERED[card.tier]) {
      serial = await mint(db, card, { uid, foil })
      if (serial == null) return false // a capped card that is minted out: re-roll this slot
    }
    taken.add(card.id)
    // rolled after the serial, so a re-rolled slot (a minted-out card) doesn't spend it
    const breakout = canBreakout(card.tier) && rand() < BREAKOUT_ODDS
    pulls.push({
      cardId: card.id, tier: card.tier, serial, cap: foil ? null : CAPS[card.tier], foil, ...(breakout ? { breakout } : {}),
      ...(hometown ? { hometown } : {}), ...(o.localTown ? { localTown: o.localTown } : {}),
    })
    return true
  }

  // Hometown pack: the first normal pack holds one card within HOMETOWN_KM of the player's chosen town
  const h = o.hometown
  if (h) {
    const near = pool.cards.filter((c) => c.id !== h.id && distanceKm(h.lat, h.lon, c.lat, c.lon) <= HOMETOWN_KM)
    for (let i = 0; i < MAX_REROLLS && !pulls.length; i++) {
      const tier = rollTier(rand)
      const options = near.filter((c) => TIERS.indexOf(c.tier) <= TIERS.indexOf(tier))
      const best = options.filter((c) => c.tier === tier)
      await claim(best.length ? pick(best) : options.length ? pick(options) : h, true)
    }
  }

  for (let rerolls = 0; pulls.length < PACK_SIZE; rerolls++) {
    // After many re-rolls (minted-out cards, a tiny pool) fall back to a Common so a pack always fills
    let i = rerolls < MAX_REROLLS ? TIERS.indexOf(rollTier(rand)) : 0
    while (i > 0 && !o.byTier[TIERS[i]].length) i-- // nothing of this rarity nearby: one rarity down
    await claim(pick(o.byTier[TIERS[i]].length ? o.byTier[TIERS[i]] : pool.byTier.Common))
    if (rerolls > MAX_REROLLS * 4) throw new Error('Pool too small to fill a pack')
  }

  const rank = (p: Pull) => TIERS.indexOf(p.tier) * 4 + (p.breakout ? 2 : 0) + (p.foil ? 1 : 0) // worst first, best last
  pulls.sort((a, b) => rank(a) - rank(b))
  return pulls
}

async function save(db: Firestore, uid: string, kind: 'normal' | 'local', pulls: Pull[]): Promise<void> {
  const batch = db.batch()
  const packId = db.collection('pulls').doc().id
  for (const p of pulls) batch.create(db.collection('pulls').doc(), { uid, packId, kind, ...p, at: FieldValue.serverTimestamp() })
  await batch.commit()
}

/** Open one of the player's timed packs. */
export async function openPack(db: Firestore, pool: Pool, uid: string, opts: { rand?: () => number; now?: number } = {}): Promise<Pull[]> {
  const rand = opts.rand ?? Math.random
  const openedBefore = await takePack(db, uid, opts.now ?? Date.now())
  let hometown: PoolCard | undefined
  if (openedBefore === 0) {
    const home = (await db.doc(`users/${uid}`).get()).data()?.hometownCard as string | undefined
    hometown = home ? pool.byId.get(home) : undefined
  }
  const pulls = await fill(db, pool, uid, rand, { byTier: pool.byTier, hometown })
  await save(db, uid, 'normal', pulls)
  return pulls
}

// A player further than this from every town in the pool (at sea, or outside the launch region) gets no local pack
export const LOCAL_MAX_KM = 100

export class NoTownNearby extends Error {
  constructor() { super('No places near you yet') }
}

/** The town a point is in, or null if no town is within LOCAL_MAX_KM.
 *
 *  Not simply the nearest centre point: a city spreads far past its centre, so distance is measured against each
 *  town's size (PoolCard.reach). Someone in east Kelowna is 8 km from downtown Kelowna (radius ~8 km) but only 3 km
 *  from little Ellison (radius 1.5 km), and is in Kelowna (developer's report, 2026-11-28). */
export function nearestTown(pool: Pool, lat: number, lon: number): PoolCard | null {
  let best: PoolCard | null = null, bestScore = Infinity
  for (const c of pool.cards) {
    if (!c.id.startsWith('gn:')) continue
    const km = distanceKm(lat, lon, c.lat, c.lon)
    if (km > LOCAL_MAX_KM) continue
    const score = km / (c.reach ?? 1.5)
    if (score < bestScore) { best = c; bestScore = score }
  }
  return best
}

/** Open today's local pack where the player is (developer, 2026-11-28: only for players who allow location).
 *  The browser sends the rough position it was given; the server picks the nearest town and keeps only that town.
 *  The position itself is never stored. */
export async function openLocalPack(db: Firestore, pool: Pool, uid: string, at: { lat: number; lon: number },
  opts: { rand?: () => number; now?: number; offsetMin?: number } = {}): Promise<{ town: string; pulls: Pull[] }> {
  const town = nearestTown(pool, at.lat, at.lon)
  if (!town) throw new NoTownNearby()
  await takeLocal(db, uid, opts.now ?? Date.now(), opts.offsetMin ?? 0)
  const pulls = await fill(db, pool, uid, opts.rand ?? Math.random, { byTier: localPools(pool, town), localTown: town.id })
  await save(db, uid, 'local', pulls)
  return { town: town.id, pulls }
}

/** Testing only (staging and the emulator; index.ts refuses everywhere else): give the player a full stock of timed
 *  packs, or make today's local pack available again. Developer, 2026-11-28: needed to test pack opening on staging. */
export async function resetForTesting(db: Firestore, uid: string, which: 'normal' | 'local'): Promise<void> {
  const ref = db.doc(`pack_state/${uid}`)
  if (which === 'normal') await ref.set({ packs: MAX_PACKS, nextRefill: null }, { merge: true })
  else await ref.set({ localDay: FieldValue.delete(), lastLocalAt: FieldValue.delete() }, { merge: true })
}
