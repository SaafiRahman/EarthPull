// Card requests (developer, 2026-12-05), against the Firestore emulator (npm test starts it). The headline tests: the
// Stamps set aside always come back or pay exactly once, and two sellers filling one request at the same moment leaves
// exactly one sale.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, MarketError, fee, listCard } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { setUsername } from '../src/users.js'
import { paidFor } from '../src/achievements.js'
import { acceptTrade, counterTrade, proposeTrade } from '../src/trades.js'
import { MAX_OPEN_REQUESTS, REQUEST_MS, cancelRequest, expireRequests, fillRequest, matches, postRequest } from '../src/requests.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
/** A player's pack state, with Stamps less what achievements paid (achievements.ts), so the sums test requests only */
const state = async (uid: string) => { const d = (await db.doc(`pack_state/${uid}`).get()).data() ?? {}; return { ...d, stamps: (d.stamps as number) - paidFor(d.ach), held: d.held as number | undefined } }
const owner = async (pullId: string) => (await db.doc(`pulls/${pullId}`).get()).data()?.uid as string
const req = async (id: string) => (await db.doc(`requests/${id}`).get()).data() ?? {}
const refused = (code: MarketError['code'], text?: RegExp) => (e: unknown) => e instanceof MarketError && e.code === code && (!text || text.test(e.message))

/** A player with a username, a pack's cards, enough packs opened to sell, and `money` Stamps. */
async function player(uid: string, money = 500): Promise<string[]> {
  await setUsername(db, uid, uid)
  await openPack(db, pool, uid)
  const ach = (await db.doc(`pack_state/${uid}`).get()).data()?.ach
  await db.doc(`pack_state/${uid}`).set({ opened: MIN_PACKS_TO_SELL, stamps: money + paidFor(ach) }, { merge: true })
  return (await db.collection('pulls').where('uid', '==', uid).get()).docs.map((d) => d.id)
}
/** The card and finish of one of a player's pulls, as a request for it would name them. */
async function wantOf(pullId: string) {
  const p = (await db.doc(`pulls/${pullId}`).get()).data()!
  return { cardId: p.cardId as string, finish: p.variant ?? (p.foil ? 'foil' : 'plain') }
}

describe('Requests', () => {
  beforeEach(clearDb)

  it('matches copies by finish; an Obsidian never fills one', () => {
    assert.ok(matches('any', {}) && matches('any', { foil: true, variant: 'gold' }))
    assert.ok(matches('plain', {}) && !matches('plain', { foil: true }) && !matches('plain', { variant: 'etched' }))
    assert.ok(matches('foil', { foil: true }) && !matches('foil', {}))
    assert.ok(matches('gold', { variant: 'gold' }) && !matches('gold', { variant: 'glitch' }))
    assert.ok(!matches('any', { variant: 'obsidian' }))
  })

  it('posting sets the Stamps aside; cancelling gives them back', async () => {
    const [mine] = await player('seller')
    await player('asker', 300)
    const id = await postRequest(db, 'asker', { ...(await wantOf(mine)), price: 120 }, pool)
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [180, 120])
    const r = await req(id)
    assert.equal(r.status, 'open'); assert.equal(r.name, 'asker'); assert.equal(r.price, 120)
    await cancelRequest(db, 'asker', id)
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [300, 0])
    assert.equal((await req(id)).status, 'cancelled')
    await assert.rejects(cancelRequest(db, 'asker', id), refused('failed-precondition'))
  })

  it("refuses a request you can't pay for, a bad finish, a duplicate, and too many", async () => {
    await player('asker')
    await db.doc('pack_state/asker').set({ stamps: 50 }, { merge: true }) // exactly 50 to spend
    const cardId = pool.cards[0].id
    await assert.rejects(postRequest(db, 'asker', { cardId, finish: 'any', price: 60 }, pool), refused('failed-precondition', /10 more/))
    await assert.rejects(postRequest(db, 'asker', { cardId, finish: 'obsidian', price: 10 }, pool), refused('invalid-argument'))
    await assert.rejects(postRequest(db, 'asker', { cardId: 'nowhere', finish: 'any', price: 10 }, pool), refused('invalid-argument'))
    await postRequest(db, 'asker', { cardId, finish: 'any', price: 5 }, pool)
    await assert.rejects(postRequest(db, 'asker', { cardId, finish: 'any', price: 5 }, pool), refused('already-exists'))
    await db.doc('pack_state/asker').set({ stamps: 1000 }, { merge: true })
    for (let i = 1; i < MAX_OPEN_REQUESTS; i++) await postRequest(db, 'asker', { cardId: pool.cards[i].id, finish: 'any', price: 5 }, pool)
    await assert.rejects(postRequest(db, 'asker', { cardId: pool.cards[99].id, finish: 'any', price: 5 }, pool), refused('resource-exhausted'))
  })

  it('selling to a request moves the card and pays the seller from the set-aside Stamps, less the fee', async () => {
    const [mine] = await player('seller', 100)
    await player('asker', 300)
    const id = await postRequest(db, 'asker', { ...(await wantOf(mine)), price: 120 }, pool)
    const { got } = await fillRequest(db, 'seller', id, mine, pool)
    assert.equal(got, 120 - fee(120))
    assert.equal(await owner(mine), 'asker')
    assert.equal((await state('seller')).stamps, 100 + got)
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [180, 0])
    const r = await req(id)
    assert.equal(r.status, 'filled'); assert.equal(r.sellerUid, 'seller'); assert.equal(r.via, 'sale')
    const notes = await db.collection('notifications').where('uid', '==', 'asker').where('kind', '==', 'request').get()
    assert.equal(notes.size, 1)
    // It's closed now
    await assert.rejects(fillRequest(db, 'seller', id, mine, pool), refused('failed-precondition'))
  })

  it("refuses the wrong copy, a listed copy, your own request, and a seller who hasn't opened enough packs", async () => {
    const [mine, other] = await player('seller')
    await player('asker')
    const want = await wantOf(mine)
    const id = await postRequest(db, 'asker', { ...want, price: 50 }, pool)
    if ((await wantOf(other)).cardId !== want.cardId) await assert.rejects(fillRequest(db, 'seller', id, other, pool), refused('failed-precondition', /isn't the one/))
    await assert.rejects(fillRequest(db, 'asker', id, mine, pool), refused('failed-precondition', /own request/))
    await listCard(db, 'seller', mine, 999)
    await assert.rejects(fillRequest(db, 'seller', id, mine, pool), refused('failed-precondition', /off the market/))
    await db.doc('pack_state/seller').set({ opened: 1 }, { merge: true })
    await db.doc(`pulls/${mine}`).update({ listing: null })
    await assert.rejects(fillRequest(db, 'seller', id, mine, pool), refused('failed-precondition', /Open 10 packs/))
    // A plain request isn't filled by a foil
    const pid = await postRequest(db, 'asker', { cardId: want.cardId, finish: want.finish === 'plain' ? 'foil' : 'plain', price: 20 }, pool)
    await db.doc('pack_state/seller').set({ opened: MIN_PACKS_TO_SELL }, { merge: true })
    await assert.rejects(fillRequest(db, 'seller', pid, mine, pool), refused('failed-precondition', /isn't the one/))
  })

  it('two sellers filling one request at the same moment: one sale, no Stamps made or lost', async () => {
    const [a] = await player('ann', 0)
    const want = await wantOf(a)
    await player('bob', 0)
    // b gets a copy of the same card and finish
    const b = (await db.collection('pulls').where('uid', '==', 'bob').limit(1).get()).docs[0].id
    const p = (await db.doc(`pulls/${a}`).get()).data()!
    await db.doc(`pulls/${b}`).update({ cardId: p.cardId, foil: !!p.foil, variant: p.variant ?? null, listing: null })
    await player('asker', 200)
    const id = await postRequest(db, 'asker', { ...want, finish: 'any', price: 200 }, pool)
    const results = await Promise.allSettled([fillRequest(db, 'ann', id, a, pool), fillRequest(db, 'bob', id, b, pool)])
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    const total = (await state('ann')).stamps + (await state('bob')).stamps + (await state('asker')).stamps + ((await state('asker')).held ?? 0)
    assert.equal(total, 200 - fee(200))
    assert.equal([await owner(a), await owner(b)].filter((u) => u === 'asker').length, 1)
  })

  it('a request past its time closes and gives the Stamps back', async () => {
    await player('asker', 100)
    const now = Date.now()
    const id = await postRequest(db, 'asker', { cardId: pool.cards[0].id, finish: 'any', price: 40 }, pool, now)
    assert.equal(await expireRequests(db, now + REQUEST_MS - 1), 0)
    assert.equal(await expireRequests(db, now + REQUEST_MS), 1)
    assert.equal((await req(id)).status, 'expired')
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [100, 0])
  })

  it('a counter offer is a trade: accepting it closes the request and pays from the set-aside Stamps', async () => {
    const [mine] = await player('seller', 0)
    await player('asker', 300)
    const id = await postRequest(db, 'asker', { ...(await wantOf(mine)), price: 100 }, pool)
    // The seller asks 150 instead
    const t = await proposeTrade(db, 'seller', 'asker', { give: [mine], getStamps: 150, requestId: id })
    assert.equal((await db.doc(`trades/${t}`).get()).data()?.requestId, id)
    // It has to be the card they asked for, for Stamps only
    const [, other] = (await db.collection('pulls').where('uid', '==', 'seller').get()).docs.map((d) => d.id)
    if ((await wantOf(other)).cardId !== (await wantOf(mine)).cardId) await assert.rejects(proposeTrade(db, 'seller', 'asker', { give: [other], getStamps: 150, requestId: id }), refused('invalid-argument'))
    await acceptTrade(db, 'asker', t)
    assert.equal(await owner(mine), 'asker')
    // 300 - 100 held; the 100 comes back and 150 is paid: 150 left, nothing held
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [150, 0])
    assert.equal((await state('seller')).stamps, 150)
    const r = await req(id)
    assert.equal(r.status, 'filled'); assert.equal(r.via, 'trade')
  })

  it('a counter to the counter keeps the request; the seller accepting it also releases the held Stamps', async () => {
    const [mine] = await player('seller', 0)
    await player('asker', 300)
    const id = await postRequest(db, 'asker', { ...(await wantOf(mine)), price: 100 }, pool)
    const t = await proposeTrade(db, 'seller', 'asker', { give: [mine], getStamps: 200, requestId: id })
    // The asker meets in the middle: 150 (from their side, they get the card and give Stamps)
    const back = await counterTrade(db, 'asker', t, { get: [mine], giveStamps: 150 })
    assert.equal((await db.doc(`trades/${back}`).get()).data()?.requestId, id)
    await acceptTrade(db, 'seller', back)
    assert.deepEqual([(await state('asker')).stamps, (await state('asker')).held], [150, 0])
    assert.equal((await state('seller')).stamps, 150)
    assert.equal((await req(id)).status, 'filled')
  })
})
