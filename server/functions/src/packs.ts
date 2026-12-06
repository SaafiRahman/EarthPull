// Pack opening on the server (Roadmap Phase 2): everything that decides what a player pulled runs here, never in
// the browser. The rules match the web demo (web/src/game.ts); see pool.ts for caps, numbering, odds and foil.
//
// Firestore layout
//   pack_state/{uid}       { packs, nextRefill (ms), opened, localDay?, lastLocalAt?, stamps?, listings? }
//                          timed packs: one per REFILL_MS, at most MAX_PACKS; plus one local pack a day;
//                          stamps: the player's Stamps (missing = STARTING_STAMPS); listings: open market listings
//   serials/{key}_{n}      { cardId, foil, serial, uid, at }      one document per numbered copy (the source of truth)
//   mintCounts/{key}       { minted, cap }                        running total of numbered copies (public)
//                          key = cardId for plain copies, cardId~foil for foils (a separate run)
//   oneOfOne/{cardId}      { uid, at }                            the one Obsidian copy of a place (server only)
//   limited/{cardId}~{v}   { minted, cap }                        Gold, Glitched, Starlight runs of a place (server only)
//   pulls/{autoId}         { uid, packId, kind, cardId, tier, serial, foil, variant?, breakout? (old), hometown?, localTown?, at,
//                            listing?, prevOwners?, boughtAt?, boughtFor? }   kind: normal | local | bought;
//                          uid is the current owner (a market sale moves it, see market.ts)
//   users/{uid}            { hometownCard? }                      the town picked for the first (hometown) pack
//   found/{uid}~{cardId}   { uid, cardId, at }                    places this player has ever had (new-card Stamps; the
//                          Atlas shows sold ones as discovered, so the player may read their own)
//
// Minting: see mint(). A capped card that is fully claimed re-rolls its slot (no tier is capped now). Commons have no serial.
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore'
import { bump, dailyOf, packProgress } from './quests.js'
import { addPlace, addPull, award, emptyStats, statsOf } from './achievements.js'
import { CAPS, LIMITED, NUMBERED, ODDS, PREMIUM_ODDS, TIERS, canBeFoil, rollVariant, variantRank, type Pool, type PoolCard, type Tier, type Variant } from './pool.js'

export const PACK_SIZE = 5
export const MAX_PACKS = 3
export const REFILL_MS = 60 * 60 * 1000 // one free pack an hour, up to MAX_PACKS (developer, 2026-12-03: was 2 h)
export const HOMETOWN_KM = 50
// Stamps (Decisions 2026-12-03): earned only, never bought with money. New players start with STARTING_STAMPS, and a
// bought pack costs PACK_PRICE. Opening a pack used to pay 20 Stamps too; dropped 2026-12-05 (developer: "that
// technically just reduces the price of the pack"), so STAMPS_PER_PACK is 0. Since then a pack earns back through its
// cards: quick selling all five plus the new-card Stamps pays for the next pack about 65% of the time (pool.ts,
// QUICK_PRICE), and pays more than it costs on average while the places are new to the player.
export const STARTING_STAMPS = 100
export const STAMPS_PER_PACK = 0
export const PACK_PRICE = 100
// New cards (developer, 2026-12-03): a place entering your collection for the first time ever pays extra, more for rarer
// ones. "Ever": found/{uid}~{cardId} remembers it, so selling a card and pulling it again doesn't pay twice. An all-new
// pack pays about 55 on average.
export const NEW_CARD_STAMPS: Record<Tier, number> = { Common: 5, Rare: 15, Epic: 40, Legendary: 100, Mythic: 250 }

// The pack shop (developer, 2026-12-03): a normal pack, an area or country pack (every card from there, normal odds), or
// an extra local pack (near where you are, on top of the free daily one; costs a bit more). The web's shop lists the
// same packs (web/src/shop.ts).
export type PackSpec = { type: 'normal' } | { type: 'area'; id: string } | { type: 'country'; id: string } | { type: 'local' } | { type: 'premium' }
export const PRICES = { normal: 100, area: 100, country: 100, local: 150, premium: 300 } as const
/** Areas by country code or region code. Big countries have country packs, so areas are the groupings across them.
 *  Caribbean: the French and Dutch islands by their own codes (GP, MQ, BQ, SX), not FR and NL, which since Europe
 *  (2026-12-05) also mean France and the Netherlands. */
export const AREAS: Record<string, { name: string; codes: string[] }> = {
  'central-america': { name: 'Central America', codes: ['BZ', 'GT', 'SV', 'HN', 'NI', 'CR', 'PA'] },
  caribbean: { name: 'The Caribbean', codes: ['CU', 'DO', 'HT', 'JM', 'BS', 'US-PR', 'VI', 'VG', 'TT', 'BB', 'LC', 'VC', 'GD', 'DM', 'AG', 'KN', 'AI', 'MS', 'KY', 'TC', 'AW', 'CW', 'BQ', 'SX', 'GP', 'MQ', 'BL', 'MF'] },
  arctic: { name: 'The Arctic', codes: ['GL', 'US-AK', 'CA-YT', 'CA-NT', 'CA-NU'] },
  europe: { name: 'Europe', codes: ['AD', 'AL', 'AT', 'AX', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FO', 'FR', 'GB', 'GG', 'GI', 'GR', 'HR', 'HU', 'IE', 'IM', 'IS', 'IT', 'JE', 'LI', 'LT', 'LU', 'LV', 'MC', 'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'RS', 'RU', 'SE', 'SI', 'SJ', 'SK', 'SM', 'UA', 'VA', 'XK'] },
  'british-isles': { name: 'The British Isles', codes: ['GB', 'IE', 'IM', 'JE', 'GG'] },
  nordics: { name: 'The Nordics', codes: ['NO', 'SE', 'FI', 'DK', 'IS', 'FO', 'AX', 'SJ'] },
}
// The shop's featured packs rotate (developer, 2026-12-03: "not all of them available at once"): SHOWN of these each
// day, the window moving one step at midnight UTC, so each is for sale 3 days in 6. The web's shop.ts has the same list.
export const ROTATION: { type: 'area' | 'country'; id: string }[] = [
  { type: 'country', id: 'US' }, { type: 'area', id: 'europe' }, { type: 'area', id: 'caribbean' },
  { type: 'country', id: 'FR' }, { type: 'country', id: 'CA' }, { type: 'area', id: 'british-isles' },
  { type: 'area', id: 'central-america' }, { type: 'country', id: 'DE' }, { type: 'country', id: 'MX' },
  { type: 'country', id: 'IT' }, { type: 'area', id: 'arctic' }, { type: 'area', id: 'nordics' },
]
export const SHOWN = 3
const DAY_MS = 24 * 60 * 60 * 1000
export function rotation(now: number): { type: 'area' | 'country'; id: string }[] {
  const d = Math.floor(now / DAY_MS)
  return Array.from({ length: SHOWN }, (_, i) => ROTATION[(d + i) % ROTATION.length])
}
/** For sale now, or ten minutes ago (a tap just before midnight still goes through). */
export const inRotation = (spec: { type: string; id: string }, now: number) =>
  [now, now - 10 * 60 * 1000].some((t) => rotation(t).some((r) => r.type === spec.type && r.id === spec.id))
// By the card's own country (Guadeloupe's cards are GP although their region is FR-GP), or its region code
const countryOf = (c: PoolCard) => c.country ?? c.region.split('-')[0]
const inCodes = (codes: string[]) => (c: PoolCard) => codes.includes(c.region) || codes.includes(countryOf(c))

export class BadPack extends Error {
  constructor() { super('That pack is not for sale') }
}

/** The cards an area or country pack can hold, by tier. */
export function shopPools(pool: Pool, spec: { type: 'area' | 'country'; id: string }): Record<Tier, PoolCard[]> {
  const codes = spec.type === 'area' ? AREAS[spec.id]?.codes : /^[A-Z]{2}$/.test(spec.id) ? [spec.id] : undefined
  if (!codes) throw new BadPack()
  const cards = pool.cards.filter(inCodes(codes))
  const out = {} as Record<Tier, PoolCard[]>
  for (const t of TIERS) out[t] = cards.filter((c) => c.tier === t)
  return out
}
// Local pack (Decisions 2026-11-26, 2026-12-05): cards within 100 km, widening to 150 km, then the province or state
export const LOCAL_RADII_KM = [100, 150] // developer, 2026-12-05: the first ring was 50 km
// A free local pack every LOCAL_EVERY_MS after the last one (developer, 2026-12-03: was one a day by the player's clock,
// at least 12 h apart). A plain wait from the last one, so the time zone doesn't matter.
export const LOCAL_EVERY_MS = 6 * 60 * 60 * 1000
const MAX_REROLLS = 50

export class NoPacks extends Error {
  constructor(public nextRefill: number | null) { super('No packs left') }
}
export class NotEnoughStamps extends Error {
  constructor(public stamps: number, public price: number) { super('Not enough Stamps') }
}
export class LocalUsed extends Error {
  constructor(public nextLocal: number) { super('Local pack not ready yet') }
}

export interface PackState {
  packs: number; nextRefill: number | null; opened: number; localDay?: string; lastLocalAt?: number; stamps?: number; listings?: number
  held?: number // Stamps set aside for the player's open card requests (requests.ts), not in `stamps`
  premium?: number // free premium pack vouchers, one for clearing a day's quests (quests.ts claimQuest)
}
export const stampsOf = (s: Partial<PackState> | undefined) => s?.stamps ?? STARTING_STAMPS
export interface Pull {
  cardId: string; tier: Tier; serial: number | null; cap: number | null; foil: boolean
  variant?: Variant // any variant but foil (foil keeps its own flag and run); see pool.ts
  breakout?: boolean // retired 2026-12-03, only on old pulls
  hometown?: boolean; localTown?: string
  fresh?: number // first time this player ever has this place: the Stamps it paid (NEW_CARD_STAMPS)
  pullId?: string // its pulls/ document, returned so the player can sell it straight from the opening
}

/** Claim the one Obsidian copy of a place for `uid`. False if someone already has it. */
export async function claimOneOfOne(db: Firestore, cardId: string, uid: string): Promise<boolean> {
  try {
    await db.doc(`oneOfOne/${cardId}`).create({ uid, at: FieldValue.serverTimestamp() })
    return true
  } catch (e) {
    if ((e as { code?: number }).code === 6) return false // ALREADY_EXISTS
    throw e
  }
}

/** Claim a copy of a limited run (Gold, Glitched, Starlight) of a place: the lowest number given back by a quick sell
 *  (`free`, developer 2026-12-05: a quick sold numbered card "goes back into the pool and someone else can pull it"),
 *  else the next new one. Its number, or null if the run is full. */
export async function claimLimited(db: Firestore, cardId: string, v: Variant): Promise<number | null> {
  const cap = LIMITED[v]
  if (!cap) throw new Error(`${v} is not limited`)
  const ref = db.doc(`limited/${cardId}~${v}`)
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    const minted = (d?.minted as number | undefined) ?? 0
    const free = [...((d?.free as number[] | undefined) ?? [])].sort((a, b) => a - b)
    if (free.length) { tx.set(ref, { minted, cap, free: free.slice(1) }); return free[0] }
    if (minted >= cap) return null
    tx.set(ref, { minted: minted + 1, cap, free: [] })
    return minted + 1
  })
}

export function refill(s: PackState, now: number): PackState {
  if (s.packs >= MAX_PACKS) return { ...s, nextRefill: null }
  let { packs, nextRefill } = s
  if (nextRefill == null) nextRefill = now + REFILL_MS
  while (packs < MAX_PACKS && nextRefill <= now) { packs += 1; nextRefill += REFILL_MS }
  return { ...s, packs, nextRefill: packs >= MAX_PACKS ? null : nextRefill }
}

export function rollTier(rand: () => number, odds: Record<Tier, number> = ODDS): Tier {
  let x = rand()
  for (const t of [...TIERS].reverse()) {
    if (x < odds[t]) return t
    x -= odds[t]
  }
  return 'Common'
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

export const emptyState = (): PackState => ({ packs: MAX_PACKS, nextRefill: null, opened: 0, stamps: STARTING_STAMPS })

/** Take one timed pack from the player's stock (with refills), in a transaction. Returns how many they had opened before. */
async function takePack(db: Firestore, uid: string, now: number): Promise<number> {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const snap = await tx.get(ref)
    const s = refill((snap.data() as PackState | undefined) ?? emptyState(), now)
    if (s.packs < 1) throw new NoPacks(s.nextRefill)
    const packs = s.packs - 1
    tx.set(ref, {
      packs, opened: s.opened + 1, nextRefill: s.nextRefill ?? (packs < MAX_PACKS ? now + REFILL_MS : null),
      stamps: stampsOf(s) + STAMPS_PER_PACK,
    }, { merge: true })
    return s.opened
  })
}

/** Pay for a pack with Stamps, in a transaction (it pays its own STAMPS_PER_PACK back, like any pack). Returns how
 *  many packs they had opened before. */
async function takeBought(db: Firestore, uid: string, price = PACK_PRICE): Promise<number> {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const snap = await tx.get(ref)
    const s = (snap.data() as PackState | undefined) ?? emptyState()
    const stamps = stampsOf(s)
    if (stamps < price) throw new NotEnoughStamps(stamps, price)
    tx.set(ref, { ...(snap.exists ? {} : emptyState()), opened: s.opened + 1, stamps: stamps - price + STAMPS_PER_PACK }, { merge: true })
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
    const day = dayKey(now, offsetMin) // still recorded: older clients read localDay
    const next = (s.lastLocalAt ?? 0) + LOCAL_EVERY_MS
    if (now < next) throw new LocalUsed(next)
    // A player whose very first pack is a local one also gets their timed-pack stock set up here
    tx.set(ref, { ...(snap.exists ? {} : emptyState()), localDay: day, lastLocalAt: now, stamps: stampsOf(s) + STAMPS_PER_PACK }, { merge: true })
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
  // A number given back by a quick sell goes to the next player who pulls this place, lowest first (2026-12-05)
  const first = (await counter.get()).data()
  if ((first?.free as number[] | undefined)?.length) {
    const back = await reclaim(db, counter, key, card.id, foil, opts.uid ?? '')
    if (back != null) return back
  }
  let n = ((first?.minted as number | undefined) ?? 0) + 1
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

/** Take the lowest freed number of a run, in one transaction with its new serials/ document. Only runs that have freed
 *  numbers come here (rare), so the transaction on the counter doesn't slow ordinary minting. Null if none is left. */
async function reclaim(db: Firestore, counter: DocumentReference, key: string, cardId: string, foil: boolean, uid: string): Promise<number | null> {
  return db.runTransaction(async (tx) => {
    const free = [...(((await tx.get(counter)).data()?.free as number[] | undefined) ?? [])].sort((a, b) => a - b)
    if (!free.length) return null
    const n = free[0]
    tx.set(db.doc(`serials/${key}_${n}`), { cardId, foil, serial: n, uid, at: FieldValue.serverTimestamp() })
    tx.update(counter, { free: FieldValue.arrayRemove(n) })
    return n
  })
}

/** Cards a local pack can hold, by tier: the nearest ring that has any of that tier, else the province or state,
 *  else the country, else anywhere (so a pack from a tiny island still fills). */
export function localPools(pool: Pool, town: PoolCard): Record<Tier, PoolCard[]> {
  const rings = LOCAL_RADII_KM.map(() => [] as PoolCard[])
  const region: PoolCard[] = [], country: PoolCard[] = []
  const cc = countryOf(town)
  for (const c of pool.cards) {
    const d = distanceKm(town.lat, town.lon, c.lat, c.lon)
    LOCAL_RADII_KM.forEach((r, i) => { if (d <= r) rings[i].push(c) })
    if (c.region === town.region) region.push(c)
    if (countryOf(c) === cc) country.push(c)
  }
  const out = {} as Record<Tier, PoolCard[]>
  for (const t of TIERS) out[t] = [...rings, region, country].map((cs) => cs.filter((c) => c.tier === t)).find((cs) => cs.length) ?? []
  return out
}

/** Roll the cards for one pack and claim their serials. Shared by normal and local packs. */
async function fill(db: Firestore, pool: Pool, uid: string, rand: () => number, o: {
  byTier: Record<Tier, PoolCard[]>; hometown?: PoolCard; localTown?: string; odds?: Record<Tier, number>
}): Promise<Pull[]> {
  const taken = new Set<string>()
  const pulls: Pull[] = []
  const pick = (xs: PoolCard[]) => xs[Math.floor(rand() * xs.length)]

  const claim = async (card: PoolCard | undefined, hometown = false): Promise<boolean> => {
    if (!card || taken.has(card.id)) return false
    let v = rollVariant(card.tier, rand)
    if (v === 'foil' && !canBeFoil(card.tier)) v = null
    const foil = v === 'foil'
    let serial: number | null = null
    let cap: number | null = foil ? null : CAPS[card.tier]
    // A limited run numbers its own copies (No. 7 of 50); a full run leaves the card plain
    if (v && v !== 'obsidian' && LIMITED[v]) {
      const n = await claimLimited(db, card.id, v)
      if (n == null) v = null
      else { serial = n; cap = LIMITED[v]! }
    }
    if (serial == null && NUMBERED[card.tier] && v !== 'obsidian') {
      serial = await mint(db, card, { uid, foil })
      if (serial == null) return false // a capped card that is minted out: re-roll this slot
    }
    // Obsidian: the one copy of this place, if nobody has it yet; otherwise a plain card (numbered as usual)
    if (v === 'obsidian' && !(await claimOneOfOne(db, card.id, uid))) {
      v = null
      if (NUMBERED[card.tier]) { serial = await mint(db, card, { uid }); if (serial == null) return false }
    }
    taken.add(card.id)
    const variant = v && v !== 'foil' ? v : undefined
    pulls.push({
      cardId: card.id, tier: card.tier, serial, cap: variant === 'obsidian' ? 1 : cap, foil, ...(variant ? { variant } : {}),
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
    let i = rerolls < MAX_REROLLS ? TIERS.indexOf(rollTier(rand, o.odds)) : 0
    while (i > 0 && !o.byTier[TIERS[i]].length) i-- // nothing of this rarity nearby: one rarity down
    // nothing at all this low (a small area with no Commons): the lowest rarity it has, before anywhere's Commons
    const own = o.byTier[TIERS[i]].length ? o.byTier[TIERS[i]] : TIERS.map((t) => o.byTier[t]).find((cs) => cs.length)
    await claim(pick(own ?? pool.byTier.Common))
    if (rerolls > MAX_REROLLS * 4) throw new Error('Pool too small to fill a pack')
  }

  const rank = (p: Pull) => TIERS.indexOf(p.tier) * 10 + variantRank(p.foil ? 'foil' : p.variant) // worst first, best last
  pulls.sort((a, b) => rank(a) - rank(b))
  return pulls
}

export type PackKind = 'normal' | 'local' | 'bought' | 'premium' // premium: opened with a free premium voucher
async function save(db: Firestore, pool: Pool, uid: string, kind: PackKind, pulls: Pull[]): Promise<void> {
  await payNew(db, pool, uid, pulls, kind)
  const batch = db.batch()
  const packId = db.collection('pulls').doc().id
  for (const p of pulls) { const ref = db.collection('pulls').doc(); batch.create(ref, { uid, packId, kind, ...p, at: FieldValue.serverTimestamp() }); p.pullId = ref.id }
  await batch.commit()
}

/** Mark the pulls that are new to this player (never had the place before) with `fresh` and pay their Stamps, in one
 *  transaction with the found/ records so two packs opened at once can't both pay for the same place. Players from
 *  before found/ existed: a place they still own counts as found. */
async function payNew(db: Firestore, pool: Pool, uid: string, pulls: Pull[], kind: PackKind): Promise<void> {
  const ids = [...new Set(pulls.map((p) => p.cardId))]
  if (!ids.length) return
  const owned = new Set((await db.collection('pulls').where('uid', '==', uid).where('cardId', 'in', ids).get()).docs.map((d) => d.data().cardId as string))
  await db.runTransaction(async (tx) => {
    const refs = ids.map((id) => db.doc(`found/${uid}~${id}`))
    const [state, user, ...found] = await Promise.all([tx.get(db.doc(`pack_state/${uid}`)), tx.get(db.doc(`users/${uid}`)), ...refs.map((r) => tx.get(r))])
    const fresh = new Set(ids.filter((id, i) => !found[i].exists && !owned.has(id)))
    let bonus = 0
    for (const p of pulls) { delete p.fresh; if (fresh.has(p.cardId)) { p.fresh = NEW_CARD_STAMPS[p.tier]; bonus += p.fresh; fresh.delete(p.cardId) } }
    refs.forEach((r, i) => { if (!found[i].exists) tx.set(r, { uid, cardId: ids[i], at: FieldValue.serverTimestamp() }) })
    // Daily quests count the pack too (quests.ts); the whole daily field is rewritten so yesterday's counts don't linger
    const s = state.data() as PackState | undefined
    const next: Record<string, unknown> = { stamps: stampsOf(s) + bonus, daily: bump(dailyOf(s, Date.now()), packProgress(kind, pulls)) }
    // Achievements (achievements.ts): the totals, and any step newly reached is paid now. A player's first pack starts
    // their totals; an older player's totals are rebuilt by syncAchievements first.
    const st = statsOf(s) ?? ((s?.opened ?? 0) <= 1 ? emptyStats() : null)
    if (st) {
      const homeId = user.data()?.hometownCard as string | undefined
      const homeCard = homeId ? pool.byId.get(homeId) : undefined
      for (const id of ids.filter((id, i) => !found[i].exists && !owned.has(id))) { const c = pool.byId.get(id); if (c) addPlace(st, c, homeCard) }
      for (const p of pulls) addPull(st, p)
      Object.assign(next, award(st, s, next.stamps as number).fields)
    }
    tx.set(state.ref, next, { mergeFields: Object.keys(next) })
  })
}

/** Open one of the player's timed packs, or with `bought`, a pack paid for with Stamps: a normal, area or country pack
 *  (the shop's local pack is openLocalPack with `bought`). */
export async function openPack(db: Firestore, pool: Pool, uid: string,
  opts: { rand?: () => number; now?: number; bought?: boolean; spec?: { type: 'area' | 'country'; id: string } } = {}): Promise<Pull[]> {
  const rand = opts.rand ?? Math.random
  if (opts.spec && !inRotation(opts.spec, opts.now ?? Date.now())) throw new BadPack() // checked before anything is paid
  const byTier = opts.spec ? shopPools(pool, opts.spec) : pool.byTier
  const openedBefore = opts.bought ? await takeBought(db, uid, opts.spec ? PRICES[opts.spec.type] : PRICES.normal) : await takePack(db, uid, opts.now ?? Date.now())
  let hometown: PoolCard | undefined
  if (openedBefore === 0) {
    const home = (await db.doc(`users/${uid}`).get()).data()?.hometownCard as string | undefined
    hometown = home ? pool.byId.get(home) : undefined
  }
  const pulls = await fill(db, pool, uid, rand, { byTier, hometown })
  await save(db, pool, uid, opts.bought ? 'bought' : 'normal', pulls)
  return pulls
}

export class NoPremium extends Error {
  constructor() { super('No free premium pack') }
}
/** Use a free premium voucher, in a transaction (pays STAMPS_PER_PACK back like any pack). Returns packs opened before. */
async function takePremium(db: Firestore, uid: string): Promise<number> {
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const s = (await tx.get(ref)).data() as PackState | undefined
    if (!s || (s.premium ?? 0) < 1) throw new NoPremium()
    tx.set(ref, { premium: s.premium! - 1, opened: s.opened + 1, stamps: stampsOf(s) + STAMPS_PER_PACK }, { merge: true })
    return s.opened
  })
}
/** The premium pack (developer, 2026-12-03): five places from anywhere at PREMIUM_ODDS. Bought for PRICES.premium, or
 *  free with a voucher from clearing the day's quests. */
export async function openPremiumPack(db: Firestore, pool: Pool, uid: string, opts: { rand?: () => number; bought?: boolean } = {}): Promise<Pull[]> {
  if (opts.bought) await takeBought(db, uid, PRICES.premium)
  else await takePremium(db, uid)
  const pulls = await fill(db, pool, uid, opts.rand ?? Math.random, { byTier: pool.byTier, odds: PREMIUM_ODDS })
  await save(db, pool, uid, opts.bought ? 'bought' : 'premium', pulls)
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
  opts: { rand?: () => number; now?: number; offsetMin?: number; bought?: boolean } = {}): Promise<{ town: string; pulls: Pull[] }> {
  const town = nearestTown(pool, at.lat, at.lon)
  if (!town) throw new NoTownNearby()
  // bought: an extra local pack from the shop, paid in Stamps instead of using up today's free one
  if (opts.bought) await takeBought(db, uid, PRICES.local)
  else await takeLocal(db, uid, opts.now ?? Date.now(), opts.offsetMin ?? 0)
  const pulls = await fill(db, pool, uid, opts.rand ?? Math.random, { byTier: localPools(pool, town), localTown: town.id })
  await save(db, pool, uid, opts.bought ? 'bought' : 'local', pulls)
  return { town: town.id, pulls }
}

/** Testing only (staging and the emulator; index.ts refuses everywhere else): give the player a full stock of timed
 *  packs, or make today's local pack available again. Developer, 2026-11-28: needed to test pack opening on staging. */
export async function resetForTesting(db: Firestore, uid: string, which: 'normal' | 'local'): Promise<void> {
  const ref = db.doc(`pack_state/${uid}`)
  if (which === 'normal') await ref.set({ packs: MAX_PACKS, nextRefill: null }, { merge: true })
  else await ref.set({ localDay: FieldValue.delete(), lastLocalAt: FieldValue.delete() }, { merge: true })
}
