// Usernames (developer, 2026-12-03), against the Firestore emulator (npm test starts it).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, listCard } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { NameError, nameProblem, setUsername } from '../src/users.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const refused = (code: NameError['code']) => (e: unknown) => e instanceof NameError && e.code === code

describe('Usernames', () => {
  beforeEach(clearDb)

  it('checks length, characters and reserved names', () => {
    assert.ok(nameProblem('ab'))
    assert.equal(nameProblem('abc'), null)
    assert.ok(nameProblem('a'.repeat(21)))
    assert.ok(nameProblem('sam smith'))
    assert.ok(nameProblem('Admin'))
    assert.equal(nameProblem('Map_Fan_42'), null)
  })

  it('saves the name as typed and claims it', async () => {
    assert.equal(await setUsername(db, 'ann', '  Ann_Maps '), 'Ann_Maps')
    const u = (await db.doc('users/ann').get()).data()
    assert.equal(u?.username, 'Ann_Maps')
    assert.equal((await db.doc('usernames/ann_maps').get()).data()?.uid, 'ann')
  })

  it('a name is taken whatever its case', async () => {
    await setUsername(db, 'ann', 'Explorer')
    await assert.rejects(setUsername(db, 'bob', 'explorer'), refused('already-exists'))
    await assert.rejects(setUsername(db, 'bob', 'ab'), refused('invalid-argument'))
  })

  it('two players racing for one name: exactly one gets it', async () => {
    const results = await Promise.allSettled(['p1', 'p2', 'p3', 'p4', 'p5'].map((uid) => setUsername(db, uid, 'Racer')))
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  })

  it('changing your name frees the old one', async () => {
    await setUsername(db, 'ann', 'First')
    await setUsername(db, 'ann', 'Second')
    assert.equal((await db.doc('usernames/first').get()).exists, false)
    assert.equal(await setUsername(db, 'bob', 'First'), 'First')
  })

  it('listings carry the seller\'s name', async () => {
    await setUsername(db, 'sam', 'SamSells')
    await openPack(db, loadPool(), 'sam')
    await db.doc('pack_state/sam').set({ opened: MIN_PACKS_TO_SELL }, { merge: true })
    const pull = (await db.collection('pulls').where('uid', '==', 'sam').get()).docs[0]
    const id = await listCard(db, 'sam', pull.id, 50)
    assert.equal((await db.doc(`listings/${id}`).get()).data()?.sellerName, 'SamSells')
  })
})
