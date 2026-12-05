// Requests (developer, 2026-12-05: "someone can post a card that they want and at what price, and someone can like
// offer them or counter offer a price"). The developer chose:
//   - the requester's Stamps are set aside when they post, so selling to a request at its price happens at once
//   - a request names a place and which copy: any, plain, foil, or a variant (never an Obsidian 1 of 1)
//   - a counter offer is a trade request (trades.ts) carrying `requestId`: accepting it closes the request and gives the
//     set-aside Stamps back in the same transaction, then the trade's price is paid
//   - a Requests tab in the Market (web/src/Requests.tsx), laid out as the "board" mock
// The same guards as the market: the seller needs MIN_PACKS_TO_SELL packs opened, the seller pays the 5% fee.
//
// Firestore layout (on top of packs.ts and market.ts)
//   requests/{autoId}  { status: open | filled | cancelled | expired, uid, name, cardId, tier, finish, price,
//                        at, expiresAt (ms), endedAt?, sellerUid?, pullId?, fee?, via? ('sale' | 'trade') }
//                      readable by every signed-in player (firestore.rules)
//   pack_state/{uid}.held  Stamps set aside for the player's open requests (not in `stamps`)
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, MIN_PRICE, MAX_PRICE, MarketError, fee } from './market.js'
import { emptyState, stampsOf, type PackState } from './packs.js'
import { LIMITED, type Pool, type Variant } from './pool.js'
import { notifyIn } from './notify.js'
import { addPlace, award, statsOf } from './achievements.js'

export const REQUEST_DAYS = 7
export const REQUEST_MS = REQUEST_DAYS * 86_400_000
export const MAX_OPEN_REQUESTS = 20
export const FINISHES = ['any', 'plain', 'foil', 'reverse', 'etched', 'fullart', 'starlight', 'glitch', 'gold'] as const
export type Finish = (typeof FINISHES)[number]

export const heldOf = (s: Partial<PackState> & { held?: number } | undefined) => s?.held ?? 0

/** Whether a copy is what a request asks for. An Obsidian never fills a request. */
export function matches(finish: string, pull: { variant?: string | null; foil?: boolean }): boolean {
  const v = pull.variant ?? (pull.foil ? 'foil' : null)
  if (v === 'obsidian') return false
  return finish === 'any' || (finish === 'plain' ? !v : v === finish)
}

const stateRef = (db: Firestore, uid: string) => db.doc(`pack_state/${uid}`)
const reqRef = (db: Firestore, id: unknown) => db.doc(`requests/${typeof id === 'string' && id ? id : '-'}`)

/** Post a request. Returns its id. The price leaves the player's Stamps and is held until the request closes. */
export async function postRequest(db: Firestore, uid: string, raw: { cardId?: unknown; finish?: unknown; price?: unknown }, pool: Pool, now = Date.now()): Promise<string> {
  const card = typeof raw.cardId === 'string' ? pool.byId.get(raw.cardId) : undefined
  if (!card) throw new MarketError('invalid-argument', 'Pick a place.')
  const finish = String(raw.finish ?? 'any') as Finish
  if (!FINISHES.includes(finish)) throw new MarketError('invalid-argument', 'Pick which copy you want.')
  const price = raw.price
  if (typeof price !== 'number' || !Number.isInteger(price) || price < MIN_PRICE || price > MAX_PRICE) throw new MarketError('invalid-argument', `Offer between ${MIN_PRICE} and ${MAX_PRICE.toLocaleString('en-US')} Stamps.`)
  await expireRequests(db, now, uid)
  const open = await db.collection('requests').where('uid', '==', uid).where('status', '==', 'open').get()
  if (open.size >= MAX_OPEN_REQUESTS) throw new MarketError('resource-exhausted', `You can have ${MAX_OPEN_REQUESTS} requests open at once. Cancel one first.`)
  if (open.docs.some((d) => d.data().cardId === card.id && d.data().finish === finish)) throw new MarketError('already-exists', 'You already have a request for that.')
  const ref = db.collection('requests').doc()
  await db.runTransaction(async (tx) => {
    const [state, user] = await Promise.all([tx.get(stateRef(db, uid)), tx.get(db.doc(`users/${uid}`))])
    const s = state.data() as PackState | undefined
    const have = stampsOf(s)
    if (have < price) throw new MarketError('failed-precondition', `You need ${(price - have).toLocaleString('en-US')} more Stamps.`)
    tx.set(state.ref, { ...(state.exists ? {} : emptyState()), stamps: have - price, held: heldOf(s) + price }, { merge: true })
    tx.create(ref, {
      status: 'open', uid, name: (user.data()?.username as string | undefined) ?? null, cardId: card.id, tier: card.tier, finish, price,
      at: FieldValue.serverTimestamp(), expiresAt: now + REQUEST_MS,
    })
  })
  return ref.id
}

/** Close a request and give its held Stamps back to the requester. Every read is done by the caller. */
function release(tx: Transaction, db: Firestore, r: { uid: string; price: number }, s: Partial<PackState> | undefined, exists: boolean) {
  tx.set(stateRef(db, r.uid), { ...(exists ? {} : emptyState()), stamps: stampsOf(s as PackState | undefined) + r.price, held: Math.max(0, heldOf(s) - r.price) }, { merge: true })
}

/** Take back one of your requests: its Stamps come back. */
export async function cancelRequest(db: Firestore, uid: string, id: unknown): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(reqRef(db, id))
    const r = snap.data()
    if (!r || r.uid !== uid) throw new MarketError('not-found', 'Request not found.')
    if (r.status !== 'open') throw new MarketError('failed-precondition', r.status === 'filled' ? 'Someone already filled that request.' : 'That request is already closed.')
    const state = await tx.get(stateRef(db, uid))
    release(tx, db, r as { uid: string; price: number }, state.data() as PackState | undefined, state.exists)
    tx.update(snap.ref, { status: 'cancelled', endedAt: FieldValue.serverTimestamp() })
  })
}

/** Close requests past their time and give the Stamps back (all of them, or one player's). Returns how many. */
export async function expireRequests(db: Firestore, now = Date.now(), uid?: string): Promise<number> {
  let q = db.collection('requests').where('status', '==', 'open').where('expiresAt', '<=', now)
  if (uid) q = q.where('uid', '==', uid)
  const due = await q.limit(200).get()
  let n = 0
  for (const d of due.docs) {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(d.ref)
      const r = snap.data()
      if (!r || r.status !== 'open' || (r.expiresAt as number) > now) return
      const state = await tx.get(stateRef(db, r.uid))
      release(tx, db, r as { uid: string; price: number }, state.data() as PackState | undefined, state.exists)
      tx.update(snap.ref, { status: 'expired', endedAt: FieldValue.serverTimestamp() })
      n++
    })
  }
  return n
}

/** Sell one of your copies to a request at its price, at once. Returns what you got after the fee. */
export async function fillRequest(db: Firestore, uid: string, id: unknown, pullId: unknown, pool?: Pool, now = Date.now()): Promise<{ got: number }> {
  if (typeof pullId !== 'string' || !pullId) throw new MarketError('invalid-argument', 'Pick a card to sell.')
  const pre = (await reqRef(db, id).get()).data()
  if (!pre) throw new MarketError('not-found', 'Request not found.')
  // Whether the requester already has (or had) this place, for their Atlas and achievements, like a market purchase
  const ownsIt = !(await db.collection('pulls').where('uid', '==', pre.uid).where('cardId', '==', pre.cardId).limit(1).get()).empty
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(reqRef(db, id))
    const r = snap.data()
    if (!r) throw new MarketError('not-found', 'Request not found.')
    if (r.status !== 'open') throw new MarketError('failed-precondition', r.status === 'filled' ? 'Someone else filled that request first.' : 'That request is closed.')
    if ((r.expiresAt as number) <= now) throw new MarketError('failed-precondition', 'That request has expired.')
    if (r.uid === uid) throw new MarketError('failed-precondition', "That's your own request.")
    const foundRef = db.doc(`found/${r.uid}~${r.cardId}`)
    const [pull, seller, buyer, buyerUser, sellerUser, found] = await Promise.all([
      tx.get(db.doc(`pulls/${pullId}`)), tx.get(stateRef(db, uid)), tx.get(stateRef(db, r.uid)), tx.get(db.doc(`users/${r.uid}`)), tx.get(db.doc(`users/${uid}`)), tx.get(foundRef),
    ])
    const p = pull.data()
    if (!p || p.uid !== uid) throw new MarketError('not-found', "That card isn't in your collection.")
    if (p.cardId !== r.cardId || !matches(r.finish, p)) throw new MarketError('failed-precondition', "That copy isn't the one they asked for.")
    if (p.listing) throw new MarketError('failed-precondition', 'Take that card off the market first.')
    const ss = seller.data() as PackState | undefined
    if ((ss?.opened ?? 0) < MIN_PACKS_TO_SELL) throw new MarketError('failed-precondition', `Open ${MIN_PACKS_TO_SELL} packs before you sell to other players.`)
    const price = r.price as number, cut = fee(price)
    // The buyer: the held Stamps pay; the place is found if it's new to them
    const bs = buyer.data() as PackState | undefined, bst = statsOf(bs)
    const isNew = !found.exists && !ownsIt
    if (isNew) tx.set(foundRef, { uid: r.uid, cardId: r.cardId, at: FieldValue.serverTimestamp() })
    let buyerFields: Record<string, unknown> = {}
    if (bst) {
      bst.bought++
      const c = isNew ? pool?.byId.get(r.cardId) : undefined
      if (c) { const homeId = buyerUser.data()?.hometownCard as string | undefined; addPlace(bst, c, homeId ? pool?.byId.get(homeId) : undefined) }
      buyerFields = award(bst, bs, stampsOf(bs)).fields
    }
    tx.set(buyer.ref, { ...(buyer.exists ? {} : emptyState()), ...buyerFields, held: Math.max(0, heldOf(bs) - price) }, { merge: true })
    // The seller: the price minus the fee
    const sst = statsOf(ss)
    let sellerFields: Record<string, unknown> = { stamps: stampsOf(ss) + price - cut }
    if (sst) { sst.sold++; sellerFields = award(sst, ss, stampsOf(ss) + price - cut).fields }
    tx.set(seller.ref, { ...(seller.exists ? {} : emptyState()), ...sellerFields }, { merge: true })
    // The card, and the serial that says who owns it (limited runs number their own copies, outside serials/)
    tx.update(pull.ref, { uid: r.uid, prevOwners: FieldValue.increment(1), fav: FieldValue.delete(), boughtAt: FieldValue.serverTimestamp(), boughtFor: price })
    if (p.serial != null && !(p.variant && LIMITED[p.variant as Variant])) tx.set(db.doc(`serials/${p.foil ? `${p.cardId}~foil` : p.cardId}_${p.serial}`), { uid: r.uid }, { merge: true })
    tx.update(snap.ref, { status: 'filled', via: 'sale', sellerUid: uid, pullId, fee: cut, endedAt: FieldValue.serverTimestamp() })
    notifyIn(tx, db, r.uid, 'request', {
      event: 'filled', requestId: snap.id, cardId: r.cardId, tier: r.tier ?? null, foil: !!p.foil, ...(p.variant ? { variant: p.variant } : {}), serial: p.serial ?? null,
      price, name: (sellerUser.data()?.username as string | undefined) ?? null,
    })
    return { got: price - cut }
  })
}
