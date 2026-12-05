// Trading and friends (developer, 2026-12-04), against the Firestore emulator (npm test starts it). The headline test:
// one card offered in two trades accepted at the same moment goes to exactly one player, and no Stamps appear or vanish.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, MarketError, buyListing, listCard, quickSell } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { setUsername } from '../src/users.js'
import { MAX_OPEN_SENT, MAX_TRADES_A_DAY, TRADE_MS, acceptTrade, addFriend, answerFriend, closeTrade, counterTrade, proposeTrade, tradableCards } from '../src/trades.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const stamps = async (uid: string) => (await db.doc(`pack_state/${uid}`).get()).data()?.stamps as number
const owner = async (pullId: string) => (await db.doc(`pulls/${pullId}`).get()).data()?.uid as string
const status = async (id: string) => (await db.doc(`trades/${id}`).get()).data()?.status as string
const refused = (code: MarketError['code'], text?: RegExp) => (e: unknown) => e instanceof MarketError && e.code === code && (!text || text.test(e.message))

/** A player with a username, a pack's cards, enough packs opened to trade, and `money` Stamps. Returns their pull ids,
 *  numbered ones first. */
async function player(uid: string, money = 500): Promise<string[]> {
  await setUsername(db, uid, uid)
  await openPack(db, pool, uid)
  await db.doc(`pack_state/${uid}`).set({ opened: MIN_PACKS_TO_SELL, stamps: money }, { merge: true })
  const pulls = await db.collection('pulls').where('uid', '==', uid).get()
  return pulls.docs.sort((a, b) => Number(b.data().serial != null) - Number(a.data().serial != null)).map((d) => d.id)
}

describe('Trading', () => {
  beforeEach(clearDb)

  it('accepting swaps the cards and the Stamps, and moves numbered serials', async () => {
    const [a1, a2] = await player('ann'), [b1] = await player('bob')
    const id = await proposeTrade(db, 'ann', 'BOB', { give: [a1, a2], get: [b1], giveStamps: 40 }) // names ignore case
    assert.equal(await status(id), 'open')
    await acceptTrade(db, 'bob', id)
    assert.equal(await status(id), 'accepted')
    assert.equal(await owner(a1), 'bob'); assert.equal(await owner(a2), 'bob'); assert.equal(await owner(b1), 'ann')
    assert.equal(await stamps('ann'), 460); assert.equal(await stamps('bob'), 540)
    const p = (await db.doc(`pulls/${a1}`).get()).data()!
    assert.equal(p.prevOwners, 1)
    if (p.serial != null) {
      const s = await db.doc(`serials/${p.foil ? `${p.cardId}~foil` : p.cardId}_${p.serial}`).get()
      if (s.exists) assert.equal(s.data()!.uid, 'bob')
    }
    assert.ok((await db.doc(`found/bob~${p.cardId}`).get()).exists, 'the place counts as found for the new owner')
    const notes = (await db.collection('notifications').get()).docs.map((d) => `${d.data().uid}:${d.data().event}`)
    assert.ok(notes.includes('bob:offer') && notes.includes('ann:accepted'))
  })

  it('refuses bad requests', async () => {
    const [a1] = await player('ann'), [b1] = await player('bob')
    await assert.rejects(proposeTrade(db, 'ann', 'ann', { give: [a1] }), refused('invalid-argument', /yourself/))
    await assert.rejects(proposeTrade(db, 'ann', 'nobody_here', { give: [a1] }), refused('not-found'))
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { giveStamps: 50 }), refused('invalid-argument', /at least one card/))
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [a1], giveStamps: 5, getStamps: 5 }), refused('invalid-argument'))
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [b1] }), refused('failed-precondition', /your cards/)) // not hers
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [a1], giveStamps: 501 }), refused('failed-precondition', /Stamps/))
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [a1], giveStamps: 1.5 }), refused('invalid-argument'))
  })

  it('a listed card can be traded: accepting takes its listing down, so nobody can buy it after', async () => {
    const [a1] = await player('ann'), [b1] = await player('bob')
    const mine = await listCard(db, 'ann', a1, 50), theirs = await listCard(db, 'bob', b1, 70)
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1], get: [b1] }) // "Propose a trade" from bob's listing
    await acceptTrade(db, 'bob', id)
    assert.equal(await owner(a1), 'bob'); assert.equal(await owner(b1), 'ann')
    for (const l of [mine, theirs]) assert.equal((await db.doc(`listings/${l}`).get()).data()!.status, 'cancelled')
    assert.equal((await db.doc(`pulls/${a1}`).get()).data()!.listing, undefined)
    for (const u of ['ann', 'bob']) assert.equal((await db.doc(`pack_state/${u}`).get()).data()!.listings, 0)
    await player('cat')
    await assert.rejects(buyListing(db, 'cat', theirs), refused('failed-precondition'))
  })

  it('both players need 10 packs opened', async () => {
    const [a1] = await player('ann'), [b1] = await player('bob')
    await db.doc('pack_state/bob').set({ opened: 3 }, { merge: true })
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [a1] }), refused('failed-precondition', /They need to open 7/))
    await assert.rejects(proposeTrade(db, 'bob', 'ann', { give: [b1] }), refused('failed-precondition', /Open 7 more/))
  })

  it('only the receiver accepts or declines; only the sender cancels', async () => {
    const [a1] = await player('ann'), [b1] = await player('bob')
    await player('cat')
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1], get: [b1] })
    await assert.rejects(acceptTrade(db, 'ann', id), refused('not-found'))
    await assert.rejects(acceptTrade(db, 'cat', id), refused('not-found'))
    await assert.rejects(closeTrade(db, 'bob', id, 'cancel'), refused('not-found'))
    await closeTrade(db, 'bob', id, 'decline')
    assert.equal(await status(id), 'declined')
    await assert.rejects(acceptTrade(db, 'bob', id), refused('failed-precondition'))
    assert.equal(await owner(a1), 'ann')
    const id2 = await proposeTrade(db, 'ann', 'bob', { give: [a1] })
    await closeTrade(db, 'ann', id2, 'cancel')
    assert.equal(await status(id2), 'cancelled')
  })

  it('a card that is gone by the time of accepting fails the trade safely', async () => {
    const [a1, a2] = await player('ann'), [b1] = await player('bob')
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1, a2], get: [b1], getStamps: 30 })
    await quickSell(db, 'ann', [a2]) // she sells one of the offered cards meanwhile
    const before = [await stamps('ann'), await stamps('bob')]
    await assert.rejects(acceptTrade(db, 'bob', id), refused('failed-precondition', /any more/))
    assert.equal(await status(id), 'failed')
    assert.equal(await owner(a1), 'ann'); assert.equal(await owner(b1), 'bob')
    assert.deepEqual([await stamps('ann'), await stamps('bob')], before)
    // A card sold on the market after the request also stops it
    await player('cat')
    const id2 = await proposeTrade(db, 'ann', 'bob', { give: [a1], get: [b1] })
    await buyListing(db, 'cat', await listCard(db, 'bob', b1, 99))
    await assert.rejects(acceptTrade(db, 'bob', id2), refused('failed-precondition', /any more/))
    assert.equal(await status(id2), 'failed')
  })

  it("accepting needs the Stamps the trade asks for, and the offer's Stamps must still be there", async () => {
    const [a1] = await player('ann', 100), [b1] = await player('bob', 20)
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1], getStamps: 50 })
    await assert.rejects(acceptTrade(db, 'bob', id), refused('failed-precondition', /30 more Stamps/))
    assert.equal(await status(id), 'open', 'still open: bob can come back with the Stamps')
    const id2 = await proposeTrade(db, 'ann', 'bob', { give: [a1], get: [b1], giveStamps: 100 })
    await db.doc('pack_state/ann').set({ stamps: 10 }, { merge: true })
    await assert.rejects(acceptTrade(db, 'bob', id2), refused('failed-precondition', /Stamps they offered/))
    assert.equal(await status(id2), 'failed')
  })

  it('a counter offer closes the request and sends the changed one back', async () => {
    const [a1, a2] = await player('ann'), [b1, b2] = await player('bob')
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1], get: [b1, b2] })
    await assert.rejects(counterTrade(db, 'ann', id, { give: [a1] }), refused('not-found')) // only the receiver counters
    const back = await counterTrade(db, 'bob', id, { give: [b1], get: [a1, a2] })
    assert.equal(await status(id), 'countered')
    const t = (await db.doc(`trades/${back}`).get()).data()!
    assert.equal(t.from, 'bob'); assert.equal(t.to, 'ann'); assert.equal(t.counterOf, id)
    assert.deepEqual(t.give.map((c: { pullId: string }) => c.pullId), [b1])
    await assert.rejects(acceptTrade(db, 'bob', id), refused('failed-precondition', /counter/))
    await acceptTrade(db, 'ann', back)
    assert.equal(await owner(b1), 'ann'); assert.equal(await owner(a2), 'bob')
  })

  it('requests expire after 3 days', async () => {
    const [a1] = await player('ann'); await player('bob')
    const t0 = Date.now()
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1] }, t0)
    await assert.rejects(acceptTrade(db, 'bob', id, t0 + TRADE_MS + 1), refused('failed-precondition', /expired/))
    assert.equal(await owner(a1), 'ann')
  })

  it(`at most ${MAX_OPEN_SENT} open requests sent, and expired ones don't count`, async () => {
    const [a1] = await player('ann'); await player('bob')
    const t0 = Date.now()
    for (let i = 0; i < MAX_OPEN_SENT; i++) await proposeTrade(db, 'ann', 'bob', { give: [a1] }, t0)
    await assert.rejects(proposeTrade(db, 'ann', 'bob', { give: [a1] }, t0), refused('resource-exhausted'))
    await proposeTrade(db, 'ann', 'bob', { give: [a1] }, t0 + TRADE_MS + 1)
  })

  it(`at most ${MAX_TRADES_A_DAY} trades a day`, async () => {
    const [a1] = await player('ann'); await player('bob')
    await db.doc('pack_state/bob').set({ trades: { day: new Date().toISOString().slice(0, 10), n: MAX_TRADES_A_DAY } }, { merge: true })
    const id = await proposeTrade(db, 'ann', 'bob', { give: [a1] })
    await assert.rejects(acceptTrade(db, 'bob', id), refused('resource-exhausted'))
    await db.doc('pack_state/bob').set({ trades: { day: '2000-01-01', n: MAX_TRADES_A_DAY } }, { merge: true }) // yesterday's
    await acceptTrade(db, 'bob', id)
  })

  it('one card in two trades accepted at once goes to exactly one player', async () => {
    const [a1] = await player('ann', 0)
    const buyers = ['bob', 'cat', 'dan', 'eve', 'fay']
    for (const b of buyers) await player(b, 100)
    const ids = await Promise.all(buyers.map((b) => proposeTrade(db, 'ann', b, { give: [a1], getStamps: 100 })))
    const results = await Promise.allSettled(buyers.map((b, i) => acceptTrade(db, b, ids[i])))
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    const winner = buyers[results.findIndex((r) => r.status === 'fulfilled')]
    assert.equal(await owner(a1), winner)
    const total = (await Promise.all(['ann', ...buyers].map(stamps))).reduce((a, x) => a + x, 0)
    assert.equal(total, 500, 'no Stamps appear or vanish')
    assert.equal(await stamps('ann'), 100)
  })

  it("shows another player's cards, listed ones marked", async () => {
    await player('ann'); const [b1, b2] = await player('bob')
    await listCard(db, 'bob', b1, 50)
    const r = await tradableCards(db, 'ann', 'Bob')
    assert.equal(r.uid, 'bob')
    assert.equal(r.cards.find((c) => c.pullId === b1)?.listed, true)
    assert.equal(r.cards.find((c) => c.pullId === b2)?.listed, undefined)
  })
})

describe('Friends', () => {
  beforeEach(clearDb)

  it('request, accept, unfriend', async () => {
    await player('ann'); await player('bob')
    assert.equal(await addFriend(db, 'ann', 'bob'), 'sent')
    await assert.rejects(addFriend(db, 'ann', 'bob'), refused('already-exists'))
    await assert.rejects(answerFriend(db, 'ann', 'bob', true), refused('failed-precondition')) // can't accept your own
    await answerFriend(db, 'bob', 'ann', true)
    const f = (await db.doc('friendships/ann_bob').get()).data()!
    assert.equal(f.status, 'friends'); assert.deepEqual(f.uids, ['ann', 'bob'])
    await assert.rejects(addFriend(db, 'bob', 'ann'), refused('already-exists'))
    await answerFriend(db, 'bob', 'ann', false)
    assert.ok(!(await db.doc('friendships/ann_bob').get()).exists)
  })

  it('asking someone who already asked you makes you friends', async () => {
    await player('ann'); await player('bob')
    await addFriend(db, 'ann', 'bob')
    assert.equal(await addFriend(db, 'bob', 'ANN'), 'friends')
    assert.equal((await db.doc('friendships/ann_bob').get()).data()!.status, 'friends')
    await assert.rejects(addFriend(db, 'ann', 'ann'), refused('invalid-argument'))
  })
})
