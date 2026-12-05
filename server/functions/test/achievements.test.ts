// Achievements (developer, 2026-12-04), against the Firestore emulator (npm test starts it): totals kept by packs,
// market and quests; each step paid once, automatically; older players rebuilt from their history.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { ACHIEVEMENTS, emptyStats, newlyEarned, paidFor, stepId, syncAchievements } from '../src/achievements.js'
import { MIN_PACKS_TO_SELL, buyListing, listCard } from '../src/market.js'
import { openPack, STAMPS_PER_PACK, STARTING_STAMPS } from '../src/packs.js'
import { loadPool, makePool, type PoolCard } from '../src/pool.js'
import { claimQuest, dayOf, questsFor } from '../src/quests.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()
async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const state = async (uid: string) => (await db.doc(`pack_state/${uid}`).get()).data()!
const card = (id: string, tier: PoolCard['tier'], region = 'US-WA', lat = 47, lon = -122): PoolCard => ({ id, tier, region, lat, lon })

describe('Achievements', () => {
  beforeEach(clearDb)

  it('about 40 steps, unique ids, targets rising, every step pays', () => {
    const ids = ACHIEVEMENTS.flatMap((a) => a.steps.map((_, i) => stepId(a.key, i, a.steps.length)))
    assert.ok(ids.length >= 40 && ids.length <= 50, `${ids.length} steps`)
    assert.equal(new Set(ids).size, ids.length)
    for (const a of ACHIEVEMENTS) {
      assert.ok(a.steps.length === 1 || a.steps.length === 3, a.key)
      a.steps.forEach(([need, pay], i) => { assert.ok(pay > 0); if (i) assert.ok(need > a.steps[i - 1][0], a.key) })
    }
  })

  it('newlyEarned pays each step reached once, never one already recorded', () => {
    const st = { ...emptyStats(), places: 1500, sold: 1 }
    const first = newlyEarned(st, 0, {})
    assert.deepEqual(first.ids.sort(), ['places-1', 'places-2', 'sold-1'])
    assert.equal(first.stamps, 25 + 100 + 25)
    assert.deepEqual(newlyEarned(st, 0, { 'places-1': 1, 'places-2': 1, 'sold-1': 1 }), { ids: [], stamps: 0 })
  })

  it("a new player's packs keep the totals and pay a step the moment it's reached", async () => {
    // A tiny pool: one Legendary and Commons in three countries, so the first pack reaches "a Legendary" for sure
    const tiny = makePool([card('l1', 'Legendary'), card('c1', 'Common'), card('c2', 'Common', 'CA-BC'), card('c3', 'Common', 'MX-JAL'), card('c4', 'Common', 'US-PR'), card('c5', 'Common', 'US-OR'),
      ...Array.from({ length: 12 }, (_, i) => card(`x${i}`, i % 2 ? 'Rare' : 'Common'))])
    const legendaryFirst = () => { let i = 0; return () => { i++; return i === 1 ? 0.0001 : 0.3 + ((i * 0.137) % 0.69) } }
    await openPack(db, tiny, 'new', { rand: legendaryFirst() })
    const s = await state('new')
    assert.equal(s.stats.v, 1)
    assert.equal(s.stats.places, (await db.collection('found').where('uid', '==', 'new').get()).size)
    assert.ok(s.stats.byTier.Legendary >= 1, 'the rigged roll gives the Legendary')
    assert.ok(s.ach['legendary-1'])
    // Paid: the starting Stamps, its new places, and every step reached (the Legendary's 50 among them)
    const pulls = (await db.collection('pulls').where('uid', '==', 'new').get()).docs.map((d) => d.data())
    const fresh = pulls.reduce((a, p) => a + (p.fresh ?? 0), 0)
    assert.ok(paidFor(s.ach) >= 50)
    assert.equal(s.stamps, STARTING_STAMPS + STAMPS_PER_PACK + fresh + paidFor(s.ach))
    assert.ok(s.stats.states.every((x: string) => ['WA', 'OR'].includes(x)))
  })

  it('selling and buying on the market count for both players, and the bought place is found', async () => {
    for (const uid of ['sam', 'bob']) { await openPack(db, pool, uid); await db.doc(`pack_state/${uid}`).set({ opened: MIN_PACKS_TO_SELL, stamps: 5000 }, { merge: true }) }
    const pull = (await db.collection('pulls').where('uid', '==', 'sam').limit(1).get()).docs[0]
    const id = await listCard(db, 'sam', pull.id, 10)
    const paidBefore = { sam: paidFor((await state('sam')).ach), bob: paidFor((await state('bob')).ach) }
    const bobBefore = (await state('bob')).stats.places
    const bobOwned = !(await db.collection('pulls').where('uid', '==', 'bob').where('cardId', '==', pull.data().cardId).get()).empty
    await buyListing(db, 'bob', id, pool)
    const [sam, bob] = [await state('sam'), await state('bob')]
    const net = (d: FirebaseFirestore.DocumentData) => (d.stamps as number) - paidFor(d.ach)
    assert.equal(sam.stats.sold, 1)
    assert.equal(bob.stats.bought, 1)
    assert.ok(sam.ach['sold-1'] && bob.ach['bought-1'])
    assert.equal(bob.stats.places, bobBefore + (bobOwned ? 0 : 1))
    if (!bobOwned) assert.ok((await db.doc(`found/bob~${pull.data().cardId}`).get()).exists)
    // The sale itself, with every step reached paid on top (sold-1 and bought-1 among them)
    assert.equal(net(sam), 5000 + 10 - 1 - paidBefore.sam)
    assert.equal(net(bob), 5000 - 10 - paidBefore.bob)
  })

  it('quest claims count', async () => {
    const today = questsFor(dayOf(Date.now()))
    await openPack(db, pool, 'q')
    const s = await state('q')
    const d = { ...s.daily, claimed: [] as string[] }
    for (const q of today) d[q.stat] = q.need
    await db.doc('pack_state/q').set({ daily: d }, { merge: true })
    for (const q of today) await claimQuest(db, 'q', q.id)
    const after = await state('q')
    assert.equal(after.stats.quests, today.length)
    assert.equal(after.stats.sweeps, 1)
    assert.ok(after.ach.sweep)
  })

  it('an older player without totals is skipped by packs, then rebuilt once from history, paid once', async () => {
    // Fake history: 3 places found, an owned Mythic pull (No. 1), and a sold listing
    const m = pool.byTier.Mythic[0], c = pool.byTier.Common.slice(0, 3)
    await db.doc('pack_state/old').set({ opened: 40, stamps: 500, packs: 1, nextRefill: null })
    for (const x of c) await db.doc(`found/old~${x.id}`).set({ uid: 'old', cardId: x.id })
    await db.collection('pulls').add({ uid: 'old', cardId: m.id, tier: 'Mythic', serial: 1, foil: false, cap: null })
    await db.collection('listings').add({ sellerUid: 'old', status: 'sold', cardId: c[0].id })
    await openPack(db, pool, 'old')
    assert.equal((await state('old')).stats, undefined) // not kept until rebuilt
    const earned = await syncAchievements(db, pool, 'old')
    const s = await state('old')
    assert.equal(s.stats.v, 1)
    assert.ok(s.stats.places >= 4) // the 3 found, the Mythic, and the pack just opened
    assert.equal(s.stats.byTier.Mythic, 1)
    assert.ok(s.stats.serialOne >= 1) // the fake Mythic No. 1 (and an empty test database numbers new pulls from 1 too)
    assert.equal(s.stats.sold, 1)
    for (const id of ['mythic', 'numberOne', 'legendary-1', 'sold-1', 'packs-1']) assert.ok(earned.includes(id), id)
    const paid = s.stamps
    assert.deepEqual(await syncAchievements(db, pool, 'old'), []) // only once
    assert.equal((await state('old')).stamps, paid)
  })
})
