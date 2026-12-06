// The market (Decisions 2026-12-03): players list cards for a fixed price in Stamps and other players buy them. There is
// no quick-sell; the only way to turn a card into Stamps is another player buying it (Economy and Trading).
//
// Firestore layout (on top of packs.ts)
//   listings/{autoId}      { status: open | sold | cancelled, pullId, cardId, tier, serial, foil, variant?, hometown,
//                            localTown, price, fee?, sellerUid, listedAt, endedAt?, buyerUid? }
//                          readable by every signed-in player; sold ones are the price history.
//                          sellerName: the seller's username when listed (usernames back, developer 2026-12-03)
//   reports/{listing}_{uid} { listingId, sellerUid, reporterUid, reason, at }   for the developer to review
//
// A listed card is locked: its pull carries `listing` until the listing sells or is cancelled, and nothing else can
// list it. A sale is one transaction (buyer pays, seller gets the price minus the fee, the card and its serial change
// owner, the listing closes), so a listing can sell only once and nobody pays for a card they don't get.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { emptyState, stampsOf, type PackState } from './packs.js'
import { LIMITED, quickPrice, tierNow, type Variant } from './pool.js'
import { notifyIn } from './notify.js'
import { bump, dailyOf } from './quests.js'
import { addPlace, award, statsOf } from './achievements.js'
import type { Pool } from './pool.js'

export const FEE_RATE = 0.05 // taken from the seller, out of the game (a Stamps sink)
export const MIN_PACKS_TO_SELL = 10 // stops fresh throwaway accounts feeding a main account
export const MIN_PRICE = 5
export const MAX_PRICE = 1_000_000
export const MAX_OPEN_LISTINGS = 50
export const fee = (price: number) => Math.ceil(price * FEE_RATE)

type Code = 'invalid-argument' | 'failed-precondition' | 'not-found' | 'permission-denied' | 'already-exists' | 'resource-exhausted'
/** A refusal the player should see; index.ts turns it into an HttpsError with the same code. */
export class MarketError extends Error {
  constructor(public code: Code, message: string) { super(message) }
}

// ---- Listings ----

const pullRef = (db: Firestore, id: string) => db.doc(`pulls/${id}`)
const stateRef = (db: Firestore, uid: string) => db.doc(`pack_state/${uid}`)

/** Put one of the player's cards up for sale. Returns the listing's id. */
export async function listCard(db: Firestore, uid: string, pullId: string, price: number): Promise<string> {
  if (!Number.isInteger(price) || price < MIN_PRICE || price > MAX_PRICE) {
    throw new MarketError('invalid-argument', `Set a whole-number price from ${MIN_PRICE} to ${MAX_PRICE.toLocaleString('en-US')} Stamps.`)
  }
  const listing = db.collection('listings').doc()
  await db.runTransaction(async (tx) => {
    const [pull, state, user] = await Promise.all([tx.get(pullRef(db, pullId)), tx.get(stateRef(db, uid)), tx.get(db.doc(`users/${uid}`))])
    const p = pull.data()
    if (!p || p.uid !== uid) throw new MarketError('not-found', "That card isn't in your collection.")
    if (p.listing) throw new MarketError('failed-precondition', 'That card is already listed.')
    const s = state.data() as PackState | undefined
    const opened = s?.opened ?? 0
    if (opened < MIN_PACKS_TO_SELL) {
      const left = MIN_PACKS_TO_SELL - opened
      throw new MarketError('failed-precondition', `Open ${left} more pack${left === 1 ? '' : 's'} to start selling.`)
    }
    if ((s?.listings ?? 0) >= MAX_OPEN_LISTINGS) throw new MarketError('resource-exhausted', `You can have ${MAX_OPEN_LISTINGS} cards listed at once.`)
    tx.create(listing, {
      status: 'open', pullId, cardId: p.cardId, tier: tierNow(p.cardId, p.tier), serial: p.serial ?? null, foil: !!p.foil, ...(p.variant ? { variant: p.variant } : {}),
      hometown: !!p.hometown, localTown: p.localTown ?? null, price, sellerUid: uid, sellerName: (user.data()?.username as string | undefined) ?? null, listedAt: FieldValue.serverTimestamp(),
    })
    tx.update(pull.ref, { listing: listing.id })
    tx.set(state.ref, { listings: FieldValue.increment(1), daily: bump(dailyOf(s, Date.now()), { sold: 1 }) }, { mergeFields: ['listings', 'daily'] })
  })
  return listing.id
}

/** Take the player's own listing down; the card is theirs to use again. */
export async function cancelListing(db: Firestore, uid: string, listingId: string): Promise<void> {
  await db.runTransaction(async (tx) => {
    const l = await tx.get(db.doc(`listings/${listingId}`))
    const d = l.data()
    if (!d || d.sellerUid !== uid) throw new MarketError('not-found', 'Listing not found.')
    if (d.status !== 'open') throw new MarketError('failed-precondition', d.status === 'sold' ? 'That card has already sold.' : 'That listing is already closed.')
    tx.update(l.ref, { status: 'cancelled', endedAt: FieldValue.serverTimestamp() })
    tx.update(pullRef(db, d.pullId), { listing: FieldValue.delete() })
    tx.set(stateRef(db, uid), { listings: FieldValue.increment(-1) }, { merge: true })
  })
}

/** Buy a listed card. Returns what the buyer paid. */
export async function buyListing(db: Firestore, uid: string, listingId: string, pool?: Pool): Promise<{ price: number; pullId: string; cardId: string }> {
  // For achievements: whether the buyer already has (or had) this place. Owned copies are checked outside the
  // transaction, like a pack's new places (packs.ts payNew); found/ inside it.
  const cardId = (await db.doc(`listings/${listingId}`).get()).data()?.cardId as string | undefined
  const ownsIt = cardId ? !(await db.collection('pulls').where('uid', '==', uid).where('cardId', '==', cardId).limit(1).get()).empty : true
  return db.runTransaction(async (tx) => {
    const l = await tx.get(db.doc(`listings/${listingId}`))
    const d = l.data()
    if (!d) throw new MarketError('not-found', 'Listing not found.')
    if (d.status !== 'open') throw new MarketError('failed-precondition', 'Someone else bought that card first.')
    if (d.sellerUid === uid) throw new MarketError('failed-precondition', "That's your own listing.")
    const foundRef = db.doc(`found/${uid}~${d.cardId}`)
    const [buyer, seller, pull, buyerUser, found] = await Promise.all([tx.get(stateRef(db, uid)), tx.get(stateRef(db, d.sellerUid)), tx.get(pullRef(db, d.pullId)), tx.get(db.doc(`users/${uid}`)), tx.get(foundRef)])
    const p = pull.data()
    if (!p || p.uid !== d.sellerUid || p.listing !== listingId) throw new MarketError('failed-precondition', 'That listing is no longer available.')
    const price = d.price as number
    const have = stampsOf(buyer.data() as PackState | undefined)
    if (have < price) throw new MarketError('failed-precondition', `You need ${(price - have).toLocaleString('en-US')} more Stamps.`)
    const cut = fee(price)
    // Achievements (achievements.ts): the buyer bought one (and found a place if it's new to them), the seller sold one
    const isNew = !found.exists && !ownsIt
    if (isNew) tx.set(foundRef, { uid, cardId: d.cardId, at: FieldValue.serverTimestamp() })
    const bs = buyer.data() as PackState | undefined, bst = statsOf(bs)
    let buyerFields: Record<string, unknown> = { stamps: have - price }
    if (bst) {
      bst.bought++
      const c = isNew ? pool?.byId.get(d.cardId) : undefined
      if (c) { const homeId = buyerUser.data()?.hometownCard as string | undefined; addPlace(bst, c, homeId ? pool?.byId.get(homeId) : undefined) }
      buyerFields = award(bst, bs, have - price).fields
    }
    tx.set(buyer.ref, { ...(buyer.exists ? {} : emptyState()), ...buyerFields }, { merge: true })
    const ss = seller.data() as PackState | undefined, sst = statsOf(ss)
    let sellerFields: Record<string, unknown> = { stamps: stampsOf(ss) + price - cut }
    if (sst) { sst.sold++; sellerFields = award(sst, ss, stampsOf(ss) + price - cut).fields }
    tx.set(seller.ref, { ...(seller.exists ? {} : emptyState()), ...sellerFields, listings: FieldValue.increment(-1) }, { merge: true })
    tx.update(pull.ref, { uid, listing: FieldValue.delete(), prevOwners: FieldValue.increment(1), boughtAt: FieldValue.serverTimestamp(), boughtFor: price })
    // The serial's owner moves too (serials/{key}_{n} is the source of truth for who owns which copy)
    // (limited runs number their own copies, outside serials/)
    if (p.serial != null && !(p.variant && LIMITED[p.variant as Variant])) tx.set(db.doc(`serials/${p.foil ? `${p.cardId}~foil` : p.cardId}_${p.serial}`), { uid }, { merge: true })
    tx.update(l.ref, { status: 'sold', buyerUid: uid, fee: cut, endedAt: FieldValue.serverTimestamp() })
    notifyIn(tx, db, d.sellerUid, 'sold', {
      cardId: d.cardId, tier: d.tier ?? null, foil: !!d.foil, ...(d.variant ? { variant: d.variant } : {}), serial: d.serial ?? null,
      price, got: price - cut, buyer: (buyerUser.data()?.username as string | undefined) ?? null,
    })
    return { price, pullId: d.pullId as string, cardId: d.cardId as string }
  })
}

export const REPORT_REASONS = ['price', 'other'] as const

/** Flag a listing for the developer to review (one report per player per listing). */
export async function reportListing(db: Firestore, uid: string, listingId: string, reason: string): Promise<void> {
  if (!(REPORT_REASONS as readonly string[]).includes(reason)) throw new MarketError('invalid-argument', 'Pick a reason.')
  const l = (await db.doc(`listings/${listingId}`).get()).data()
  if (!l) throw new MarketError('not-found', 'Listing not found.')
  try {
    await db.doc(`reports/${listingId}_${uid}`).create({
      listingId, sellerUid: l.sellerUid, reporterUid: uid, reason, at: FieldValue.serverTimestamp(),
    })
  } catch (e) {
    if ((e as { code?: number }).code !== 6) throw e // already reported by this player: fine
  }
}

// ---- Quick sell (developer, 2026-12-03) ----

export const MAX_QUICK_SELL = 100 // copies per call

/** Sell copies straight back to the game for their fixed quick price (pool.ts quickPrice). A numbered copy's number goes
 *  back to its run for someone else to pull; Obsidian 1 of 1s, listed and starred cards can't be quick sold. All or nothing. Returns the Stamps earned. */
export async function quickSell(db: Firestore, uid: string, pullIds: unknown): Promise<{ stamps: number; sold: number }> {
  if (!Array.isArray(pullIds) || !pullIds.length || pullIds.some((x) => typeof x !== 'string' || !x)) throw new MarketError('invalid-argument', 'Pick a card to sell.')
  const ids = [...new Set(pullIds as string[])]
  if (ids.length > MAX_QUICK_SELL) throw new MarketError('invalid-argument', `At most ${MAX_QUICK_SELL} cards at once.`)
  return db.runTransaction(async (tx) => {
    const [state, ...pulls] = await Promise.all([tx.get(stateRef(db, uid)), ...ids.map((id) => tx.get(pullRef(db, id)))])
    let total = 0
    for (const pull of pulls) {
      const p = pull.data()
      if (!p || p.uid !== uid) throw new MarketError('not-found', "That card isn't in your collection.")
      if (p.listing) throw new MarketError('failed-precondition', 'Take that card off the market first.')
      if (p.fav) throw new MarketError('failed-precondition', 'Unstar that card first.')
      const price = quickPrice(tierNow(p.cardId, p.tier), !!p.foil, (p.variant as Variant | undefined) ?? null)
      if (price == null) throw new MarketError('failed-precondition', "Obsidian 1 of 1s can't be quick sold.")
      total += price
    }
    const s = state.data() as PackState | undefined
    const next = { ...(state.exists ? {} : emptyState()), stamps: stampsOf(s) + total, daily: bump(dailyOf(s, Date.now()), { sold: pulls.length }) }
    tx.set(state.ref, next, { mergeFields: Object.keys(next) })
    for (const pull of pulls) {
      const p = pull.data()!
      tx.delete(pull.ref)
      // The number goes back to its run for the next player who pulls this place (developer, 2026-12-05). Limited runs
      // keep their own list; plain and foil runs free their serials/ document and list the number on the run's counter.
      if (p.serial == null) continue
      if (p.variant && LIMITED[p.variant as Variant]) {
        tx.set(db.doc(`limited/${p.cardId}~${p.variant}`), { free: FieldValue.arrayUnion(p.serial) }, { merge: true })
      } else {
        const key = p.foil ? `${p.cardId}~foil` : p.cardId
        tx.delete(db.doc(`serials/${key}_${p.serial}`))
        tx.set(db.doc(`mintCounts/${key}`), { free: FieldValue.arrayUnion(p.serial) }, { merge: true })
      }
    }
    return { stamps: total, sold: pulls.length }
  })
}
