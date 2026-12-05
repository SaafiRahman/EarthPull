// Showcases (developer, 2026-12-05), against the Firestore emulator (npm test starts it).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MarketError } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { setUsername } from '../src/users.js'
import { SHOWCASE_MAX, dropShowcased, setShowcase } from '../src/showcase.js'
import { refreshLeader } from '../src/leaders.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()
async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const refused = (code: MarketError['code']) => (e: unknown) => e instanceof MarketError && e.code === code
async function player(uid: string): Promise<string[]> {
  await setUsername(db, uid, uid)
  await openPack(db, pool, uid)
  return (await db.collection('pulls').where('uid', '==', uid).get()).docs.map((d) => d.id)
}
const shown = async (uid: string) => ((await db.doc(`showcases/${uid}`).get()).data()?.cards ?? []).map((c: { pullId: string }) => c.pullId)
const marked = async (id: string) => !!(await db.doc(`pulls/${id}`).get()).data()?.showcased

describe('Showcases', () => {
  beforeEach(clearDb)

  it('saves your picks in order and marks them; changing it unmarks the ones taken out', async () => {
    const mine = await player('ann')
    const cards = await setShowcase(db, 'ann', [mine[2], mine[0]])
    assert.deepEqual(cards.map((c) => c.pullId), [mine[2], mine[0]])
    assert.ok(cards[0].cardId && cards[0].tier)
    assert.ok(await marked(mine[0]) && await marked(mine[2]))
    await setShowcase(db, 'ann', [mine[1]])
    assert.deepEqual(await shown('ann'), [mine[1]])
    assert.ok(!(await marked(mine[0])) && await marked(mine[1]))
    await setShowcase(db, 'ann', [])
    assert.deepEqual(await shown('ann'), [])
  })

  it("refuses someone else's card, too many, and junk", async () => {
    const mine = await player('ann')
    const theirs = await player('bob')
    await assert.rejects(setShowcase(db, 'ann', [theirs[0]]), refused('not-found'))
    await assert.rejects(setShowcase(db, 'ann', Array.from({ length: SHOWCASE_MAX + 1 }, (_, i) => `x${i}`)), refused('invalid-argument'))
    await assert.rejects(setShowcase(db, 'ann', 'nope'), refused('invalid-argument'))
    assert.deepEqual(await shown('ann'), [])
    assert.ok(!(await marked(mine[0])))
  })

  it('a showcased card that changes hands leaves the showcase', async () => {
    const mine = await player('ann')
    await setShowcase(db, 'ann', [mine[0], mine[1]])
    await db.doc(`pulls/${mine[0]}`).update({ uid: 'bob' }) // what the trigger sees after a sale
    await dropShowcased(db, 'ann', mine[0], true)
    assert.deepEqual(await shown('ann'), [mine[1]])
    assert.ok(!(await marked(mine[0])))
    // A card taken out after it was sold: saving the rest still works
    await db.doc(`pulls/${mine[1]}`).delete()
    await setShowcase(db, 'ann', [mine[2]])
    assert.deepEqual(await shown('ann'), [mine[2]])
  })

  it("the public sheet carries the profile's numbers", async () => {
    await player('ann')
    await refreshLeader(db, 'ann')
    const l = (await db.doc('leaders/ann').get()).data()!
    assert.equal(l.name, 'ann'); assert.equal(l.opened, 1)
    assert.equal(typeof l.since, 'number'); assert.ok(l.countries >= 1)
    assert.equal(Object.values(l.byTier as Record<string, number>).reduce((a, b) => a + b, 0), l.places)
  })
})
