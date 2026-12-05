// Trading and friends (developer, 2026-12-04: "add trading and trade requests to the game"). The developer chose:
//   - find someone to trade with by username, from your friends list, or from one of their market listings
//   - an offer holds cards and Stamps on either side
//   - the same limits as selling: 10 packs opened (both players), at most 10 open requests sent, 20 trades a day
//   - the receiver accepts, declines or counters (a changed offer back); requests expire after 3 days
//   - cards in a request stay usable (sell, list, trade elsewhere); accepting checks everything again and the trade
//     fails safely, changing nothing, if a card or the Stamps are gone. A listed card can be traded: accepting takes
//     the listing down in the same transaction (so a buyer and a trade can't both get it)
//
// Firestore layout (on top of packs.ts and market.ts)
//   trades/{autoId}  { status: open | accepted | declined | cancelled | countered | expired | failed,
//                      from, to, uids: [from, to], fromName, toName,
//                      give: TradeCard[]  (from's cards),  get: TradeCard[]  (to's cards),
//                      giveStamps, getStamps, at, expiresAt (ms), endedAt?, counterOf?, counteredBy?, reason? }
//                    readable by the two players only (firestore.rules)
//   friendships/{a}_{b}  (uids sorted) { uids: [a, b], from, names: { [uid]: username }, status: pending | friends, at }
//   pack_state/{uid}.trades  { day: 'YYYY-MM-DD' (UTC), n }   trades completed today
//
// Accepting is one transaction, like a market sale: every card changes owner (and its serial), the Stamps move, the
// request closes. So a card can't end up with two people and nobody gives anything without getting their side.
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, MarketError } from './market.js'
import { emptyState, stampsOf, type PackState } from './packs.js'
import { LIMITED, tierNow, type Variant } from './pool.js'
import { notifyIn } from './notify.js'
import { heldOf, matches } from './requests.js'

export const TRADE_DAYS = 3
export const TRADE_MS = TRADE_DAYS * 86_400_000
export const MAX_OPEN_SENT = 10
export const MAX_TRADES_A_DAY = 20
export const MAX_CARDS_A_SIDE = 10
export const MAX_TRADE_STAMPS = 1_000_000
export const MAX_FRIENDS = 200

export interface TradeCard { pullId: string; cardId: string; tier: string; serial: number | null; foil: boolean; variant?: string }
export interface Offer { give: string[]; get: string[]; giveStamps: number; getStamps: number }

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10)
const tradesToday = (s: Partial<PackState> & { trades?: { day: string; n: number } } | undefined, now: number) =>
  s?.trades?.day === utcDay(now) ? s.trades.n : 0
const stateRef = (db: Firestore, uid: string) => db.doc(`pack_state/${uid}`)
const pullRef = (db: Firestore, id: string) => db.doc(`pulls/${id}`)

/** The player behind a username (case ignored), or a refusal. */
async function uidOf(db: Firestore, name: unknown): Promise<string> {
  const lower = String(name ?? '').trim().toLowerCase()
  const claim = lower && /^[a-z0-9_]{3,20}$/.test(lower) ? await db.doc(`usernames/${lower}`).get() : null
  const uid = claim?.data()?.uid as string | undefined
  if (!uid) throw new MarketError('not-found', 'No player has that username.')
  return uid
}

function cleanIds(raw: unknown, side: string): string[] {
  if (raw == null) return []
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || !x)) throw new MarketError('invalid-argument', 'Pick cards to trade.')
  const ids = [...new Set(raw as string[])]
  if (ids.length > MAX_CARDS_A_SIDE) throw new MarketError('invalid-argument', `At most ${MAX_CARDS_A_SIDE} cards ${side}.`)
  return ids
}
function cleanStamps(raw: unknown): number {
  const n = raw == null || raw === '' ? 0 : Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > MAX_TRADE_STAMPS) throw new MarketError('invalid-argument', `Stamps in a trade: a whole number from 0 to ${MAX_TRADE_STAMPS.toLocaleString('en-US')}.`)
  return n
}
export function cleanOffer(raw: { give?: unknown; get?: unknown; giveStamps?: unknown; getStamps?: unknown }): Offer {
  const o = { give: cleanIds(raw.give, 'from you'), get: cleanIds(raw.get, 'from them'), giveStamps: cleanStamps(raw.giveStamps), getStamps: cleanStamps(raw.getStamps) }
  // Stamps alone would just move Stamps between accounts (alt accounts feeding a main one)
  if (!o.give.length && !o.get.length) throw new MarketError('invalid-argument', 'A trade needs at least one card.')
  if (o.giveStamps && o.getStamps) throw new MarketError('invalid-argument', 'Put Stamps on one side only.')
  return o
}

const cardOf = (id: string, p: FirebaseFirestore.DocumentData): TradeCard =>
  ({ pullId: id, cardId: p.cardId, tier: tierNow(p.cardId, p.tier), serial: p.serial ?? null, foil: !!p.foil, ...(p.variant ? { variant: p.variant } : {}) })

/** Read cards inside a transaction and check `owner` still has every one. A card on the market may be traded: accepting
 *  takes its listing down in the same transaction (so "Propose a trade" works from a listing). */
async function ownedCards(tx: Transaction, db: Firestore, ids: string[], owner: string, mine: boolean): Promise<(TradeCard & { listing?: string })[]> {
  const snaps = await Promise.all(ids.map((id) => tx.get(pullRef(db, id))))
  return snaps.map((s) => {
    const p = s.data()
    if (!p || p.uid !== owner) throw new MarketError('failed-precondition', mine ? "One of your cards isn't in your collection any more." : "One of their cards isn't in their collection any more.")
    return { ...cardOf(s.id, p), ...(p.listing ? { listing: p.listing as string } : {}) }
  })
}

function canTrade(s: Partial<PackState> | undefined, you: boolean) {
  const opened = s?.opened ?? 0
  if (opened >= MIN_PACKS_TO_SELL) return
  const left = MIN_PACKS_TO_SELL - opened
  throw new MarketError('failed-precondition', you ? `Open ${left} more pack${left === 1 ? '' : 's'} to start trading.` : `They need to open ${left} more pack${left === 1 ? '' : 's'} before they can trade.`)
}

/** Open requests a player has sent, not yet expired (no counter document, so it can't drift). */
async function openSent(db: Firestore, uid: string, now: number): Promise<number> {
  const q = await db.collection('trades').where('from', '==', uid).where('status', '==', 'open').get()
  return q.docs.filter((d) => (d.data().expiresAt as number) > now).length
}

/** Write a new request inside a transaction. Every read is done by the caller. */
function writeRequest(tx: Transaction, db: Firestore, from: string, to: string, names: [string | null, string | null], give: TradeCard[], get: TradeCard[], o: Offer, now: number, counterOf?: string, requestId?: string) {
  const ref = db.collection('trades').doc()
  const plain = (cs: TradeCard[]) => cs.map(({ listing: _, ...c }: TradeCard & { listing?: string }) => c)
  give = plain(give); get = plain(get)
  tx.create(ref, {
    status: 'open', from, to, uids: [from, to], fromName: names[0], toName: names[1], give, get, giveStamps: o.giveStamps, getStamps: o.getStamps,
    at: FieldValue.serverTimestamp(), expiresAt: now + TRADE_MS, ...(counterOf ? { counterOf } : {}), ...(requestId ? { requestId } : {}),
  })
  notifyIn(tx, db, to, 'trade', { event: counterOf ? 'countered' : 'offer', tradeId: ref.id, name: names[0] })
  return ref.id
}

/** Send a trade request to the player called `toName`. Returns the request's id. */
export async function proposeTrade(db: Firestore, uid: string, toName: unknown, raw: Parameters<typeof cleanOffer>[0] & { requestId?: unknown }, now = Date.now()): Promise<string> {
  const o = cleanOffer(raw)
  const requestId = typeof raw.requestId === 'string' && raw.requestId ? raw.requestId : undefined
  const to = await uidOf(db, toName)
  if (to === uid) throw new MarketError('invalid-argument', "You can't trade with yourself.")
  if (await openSent(db, uid, now) >= MAX_OPEN_SENT) throw new MarketError('resource-exhausted', `You can have ${MAX_OPEN_SENT} trade requests waiting at once. Cancel one first.`)
  return db.runTransaction(async (tx) => {
    const [me, them, myUser, theirUser] = await Promise.all([tx.get(stateRef(db, uid)), tx.get(stateRef(db, to)), tx.get(db.doc(`users/${uid}`)), tx.get(db.doc(`users/${to}`))])
    const give = await ownedCards(tx, db, o.give, uid, true)
    const get = await ownedCards(tx, db, o.get, to, false)
    canTrade(me.data() as PackState | undefined, true)
    canTrade(them.data() as PackState | undefined, false)
    if (stampsOf(me.data() as PackState | undefined) < o.giveStamps) throw new MarketError('failed-precondition', "You don't have that many Stamps.")
    // A counter offer to a request (requests.ts, 2026-12-05): one matching card for their Stamps
    if (requestId) {
      const r = (await tx.get(db.doc(`requests/${requestId}`))).data()
      if (!r || r.status !== 'open' || (r.expiresAt as number) <= now || r.uid !== to) throw new MarketError('failed-precondition', 'That request is closed.')
      if (give.length !== 1 || get.length || o.giveStamps || give[0].cardId !== r.cardId || !matches(r.finish, give[0])) throw new MarketError('invalid-argument', 'Offer one copy of the card they asked for, for Stamps.')
    }
    return writeRequest(tx, db, uid, to, [myUser.data()?.username ?? null, theirUser.data()?.username ?? null], give, get, o, now, undefined, requestId)
  })
}

type TradeDoc = { status: string; from: string; to: string; fromName: string | null; toName: string | null; give: TradeCard[]; get: TradeCard[]; giveStamps: number; getStamps: number; expiresAt: number; requestId?: string }

async function openTrade(tx: Transaction, db: Firestore, id: string, now: number): Promise<{ ref: FirebaseFirestore.DocumentReference; t: TradeDoc }> {
  const ref = db.doc(`trades/${String(id ?? '')}`)
  const snap = id ? await tx.get(ref) : null
  const t = snap?.data() as TradeDoc | undefined
  if (!t) throw new MarketError('not-found', 'Trade request not found.')
  if (t.status !== 'open') throw new MarketError('failed-precondition', `That trade is already ${t.status === 'countered' ? 'answered with a counter offer' : t.status}.`)
  if (t.expiresAt <= now) throw new MarketError('failed-precondition', 'That trade request has expired.')
  return { ref, t }
}

/** Accept a request sent to you: everything moves at once, or nothing does. If a card or the Stamps are gone, the
 *  request is closed as failed (and the error says why). */
export async function acceptTrade(db: Firestore, uid: string, id: string, now = Date.now()): Promise<void> {
  try {
    await db.runTransaction(async (tx) => {
      const { ref, t } = await openTrade(tx, db, id, now)
      if (t.to !== uid) throw new MarketError('not-found', 'Trade request not found.')
      const [fromState, toState] = await Promise.all([tx.get(stateRef(db, t.from)), tx.get(stateRef(db, t.to))])
      // Their cards are checked as "theirs" from the accepter's side
      const gives = await ownedCards(tx, db, t.give.map((c) => c.pullId), t.from, false)
      const gets = await ownedCards(tx, db, t.get.map((c) => c.pullId), t.to, true)
      const listed = [...gives, ...gets].filter((c) => c.listing)
      const listings = await Promise.all(listed.map((c) => tx.get(db.doc(`listings/${c.listing}`))))
      // A counter offer to a request: if the request is still open, it closes now and its held Stamps go back to the
      // requester first, so they pay the agreed price from them (requests.ts)
      const reqSnap = t.requestId ? await tx.get(db.doc(`requests/${t.requestId}`)) : null
      const req = reqSnap?.data()
      const live = req && req.status === 'open' && (req.uid === t.from || req.uid === t.to) ? req : null
      const fs = fromState.data() as PackState | undefined, ts = toState.data() as PackState | undefined
      canTrade(ts, true); canTrade(fs, false)
      if (tradesToday(ts, now) >= MAX_TRADES_A_DAY) throw new MarketError('resource-exhausted', `You can trade ${MAX_TRADES_A_DAY} times a day. Try again tomorrow.`)
      if (tradesToday(fs, now) >= MAX_TRADES_A_DAY) throw new MarketError('resource-exhausted', 'They have traded as much as they can today. Try again tomorrow.')
      const back = (who: string) => (live && live.uid === who ? (live.price as number) : 0)
      const fromStamps = stampsOf(fs) + back(t.from), toStamps = stampsOf(ts) + back(t.to)
      if (fromStamps < t.giveStamps) throw new MarketError('failed-precondition', "They don't have the Stamps they offered any more.")
      if (toStamps < t.getStamps) throw new MarketError('failed-precondition', `You need ${(t.getStamps - toStamps).toLocaleString('en-US')} more Stamps.`)
      // Every read is done; now the writes
      const day = utcDay(now)
      const delta = t.getStamps - t.giveStamps // what `from` gains
      const delisted = (cs: { listing?: string }[]) => cs.filter((c) => c.listing).length
      const held = (who: string, s: PackState | undefined) => (back(who) ? { held: Math.max(0, heldOf(s) - back(who)) } : {})
      tx.set(fromState.ref, { ...(fromState.exists ? {} : emptyState()), stamps: fromStamps + delta, trades: { day, n: tradesToday(fs, now) + 1 }, listings: FieldValue.increment(-delisted(gives)), ...held(t.from, fs) }, { merge: true })
      tx.set(toState.ref, { ...(toState.exists ? {} : emptyState()), stamps: toStamps - delta, trades: { day, n: tradesToday(ts, now) + 1 }, listings: FieldValue.increment(-delisted(gets)), ...held(t.to, ts) }, { merge: true })
      if (live && reqSnap) tx.update(reqSnap.ref, { status: 'filled', via: 'trade', tradeId: ref.id, sellerUid: live.uid === t.to ? t.from : t.to, endedAt: FieldValue.serverTimestamp() })
      // Traded cards come off the market
      for (const l of listings) if (l.exists) tx.update(l.ref, { status: 'cancelled', endedAt: FieldValue.serverTimestamp(), reason: 'traded' })
      const move = (cards: TradeCard[], owner: string) => {
        for (const c of cards) {
          tx.update(pullRef(db, c.pullId), { uid: owner, prevOwners: FieldValue.increment(1), tradedAt: FieldValue.serverTimestamp(), fav: FieldValue.delete(), listing: FieldValue.delete() })
          // serials/ is the source of truth for who owns which numbered copy (limited runs number their own, outside it)
          if (c.serial != null && !(c.variant && LIMITED[c.variant as Variant])) tx.set(db.doc(`serials/${c.foil ? `${c.cardId}~foil` : c.cardId}_${c.serial}`), { uid: owner }, { merge: true })
          // The new owner has now had this place (Atlas "discovered", and no new-card Stamps for it later)
          tx.set(db.doc(`found/${owner}~${c.cardId}`), { uid: owner, cardId: c.cardId, at: FieldValue.serverTimestamp() }, { merge: true })
        }
      }
      move(t.give, t.to); move(t.get, t.from)
      tx.update(ref, { status: 'accepted', endedAt: FieldValue.serverTimestamp() })
      notifyIn(tx, db, t.from, 'trade', { event: 'accepted', tradeId: ref.id, name: t.toName })
    })
  } catch (e) {
    // A card that moved on, or Stamps that were spent: this request can never go through, so close it
    if (e instanceof MarketError && e.code === 'failed-precondition' && /any more|Stamps they offered/.test(e.message)) {
      await db.doc(`trades/${id}`).update({ status: 'failed', reason: e.message, endedAt: FieldValue.serverTimestamp() }).catch(() => {})
    }
    throw e
  }
}

/** Turn down a request sent to you, or (`mine`) take back one you sent. */
export async function closeTrade(db: Firestore, uid: string, id: string, how: 'decline' | 'cancel', now = Date.now()): Promise<void> {
  await db.runTransaction(async (tx) => {
    const { ref, t } = await openTrade(tx, db, id, now)
    if ((how === 'decline' ? t.to : t.from) !== uid) throw new MarketError('not-found', 'Trade request not found.')
    tx.update(ref, { status: how === 'decline' ? 'declined' : 'cancelled', endedAt: FieldValue.serverTimestamp() })
    if (how === 'decline') notifyIn(tx, db, t.from, 'trade', { event: 'declined', tradeId: ref.id, name: t.toName })
  })
}

/** Answer a request with a changed offer. `raw` is from the counterer's side (give: their cards). Returns the new id. */
export async function counterTrade(db: Firestore, uid: string, id: string, raw: Parameters<typeof cleanOffer>[0], now = Date.now()): Promise<string> {
  const o = cleanOffer(raw)
  if (await openSent(db, uid, now) >= MAX_OPEN_SENT) throw new MarketError('resource-exhausted', `You can have ${MAX_OPEN_SENT} trade requests waiting at once. Cancel one first.`)
  return db.runTransaction(async (tx) => {
    const { ref, t } = await openTrade(tx, db, id, now)
    if (t.to !== uid) throw new MarketError('not-found', 'Trade request not found.')
    const [me, them] = await Promise.all([tx.get(stateRef(db, uid)), tx.get(stateRef(db, t.from))])
    const give = await ownedCards(tx, db, o.give, uid, true)
    const get = await ownedCards(tx, db, o.get, t.from, false)
    canTrade(me.data() as PackState | undefined, true)
    // Countering on your own request: its set-aside Stamps count, since accepting gives them back first
    const r = t.requestId ? (await tx.get(db.doc(`requests/${t.requestId}`))).data() : undefined
    const held = r && r.status === 'open' && r.uid === uid ? (r.price as number) : 0
    if (stampsOf(me.data() as PackState | undefined) + held < o.giveStamps) throw new MarketError('failed-precondition', "You don't have that many Stamps.")
    const newId = writeRequest(tx, db, uid, t.from, [t.toName, t.fromName], give, get, o, now, ref.id, (t as TradeDoc).requestId)
    tx.update(ref, { status: 'countered', counteredBy: newId, endedAt: FieldValue.serverTimestamp() })
    return newId
  })
}

/** What another player has, to build an offer (listed cards marked `listed`: they can be traded too). */
export async function tradableCards(db: Firestore, uid: string, name: unknown): Promise<{ uid: string; name: string; cards: (TradeCard & { listed?: boolean })[] }> {
  const other = await uidOf(db, name)
  if (other === uid) throw new MarketError('invalid-argument', "That's you.")
  const [user, pulls] = await Promise.all([db.doc(`users/${other}`).get(), db.collection('pulls').where('uid', '==', other).get()])
  return { uid: other, name: user.data()?.username ?? String(name), cards: pulls.docs.map((d) => ({ ...cardOf(d.id, d.data()), ...(d.data().listing ? { listed: true } : {}) })) }
}

// ---- Friends ----

const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`)

/** Ask the player called `name` to be friends; if they already asked you, you're friends now. */
export async function addFriend(db: Firestore, uid: string, name: unknown): Promise<'sent' | 'friends'> {
  const other = await uidOf(db, name)
  if (other === uid) throw new MarketError('invalid-argument', "That's you.")
  const mine = await db.collection('friendships').where('uids', 'array-contains', uid).count().get()
  if (mine.data().count >= MAX_FRIENDS) throw new MarketError('resource-exhausted', `You can have ${MAX_FRIENDS} friends and requests.`)
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`friendships/${pairId(uid, other)}`)
    const [f, me, them] = await Promise.all([tx.get(ref), tx.get(db.doc(`users/${uid}`)), tx.get(db.doc(`users/${other}`))])
    const d = f.data()
    const names = { [uid]: me.data()?.username ?? null, [other]: them.data()?.username ?? null }
    if (d?.status === 'friends') throw new MarketError('already-exists', "You're already friends.")
    if (d?.status === 'pending' && d.from === uid) throw new MarketError('already-exists', 'Request already sent.')
    if (d?.status === 'pending') { // they asked first
      tx.update(ref, { status: 'friends', names, at: FieldValue.serverTimestamp() })
      notifyIn(tx, db, other, 'friend', { event: 'accepted', name: names[uid] })
      return 'friends'
    }
    tx.set(ref, { uids: [uid, other].sort(), from: uid, names, status: 'pending', at: FieldValue.serverTimestamp() })
    notifyIn(tx, db, other, 'friend', { event: 'request', name: names[uid] })
    return 'sent'
  })
}

/** Accept a friend request from `other`, or (accept false) decline it, cancel your own, or unfriend. */
export async function answerFriend(db: Firestore, uid: string, other: string, accept: boolean): Promise<void> {
  if (!other || typeof other !== 'string') throw new MarketError('invalid-argument', 'Pick a player.')
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`friendships/${pairId(uid, other)}`)
    const d = (await tx.get(ref)).data()
    if (!d) throw new MarketError('not-found', 'Not found.')
    if (!accept) { tx.delete(ref); return }
    if (d.status !== 'pending' || d.from === uid) throw new MarketError('failed-precondition', 'Nothing to accept.')
    tx.update(ref, { status: 'friends', at: FieldValue.serverTimestamp() })
    notifyIn(tx, db, other, 'friend', { event: 'accepted', name: d.names?.[uid] ?? null })
  })
}
