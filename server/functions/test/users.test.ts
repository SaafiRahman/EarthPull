// Usernames (developer, 2026-12-03), against the Firestore emulator (npm test starts it).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, listCard } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { NameError, clearName, nameProblem, offensiveNames, setUsername } from '../src/users.js'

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
  it('an offensive name already saved is found and taken away everywhere it shows (2026-12-05)', async () => {
    // saved before the filter existed: written straight to the database, the way an old name sits there
    const bad = ['s', 'h', 'i', 't'].join('') + '_lord', lower = bad.toLowerCase()
    await db.doc('users/rude').set({ username: bad, usernameLower: lower })
    await db.doc(`usernames/${lower}`).set({ uid: 'rude' })
    await db.doc('leaders/rude').set({ name: bad })
    await db.doc('listings/l1').set({ sellerUid: 'rude', sellerName: bad, status: 'open' })
    await db.doc('requests/r1').set({ uid: 'rude', name: bad })
    await db.doc('trades/t1').set({ from: 'pat', to: 'rude', uids: ['pat', 'rude'], fromName: 'PatTrades', toName: bad })
    await db.doc('friendships/pat_rude').set({ uids: ['pat', 'rude'], names: { pat: 'PatTrades', rude: bad } })
    await db.doc('notifications/n1').set({ uid: 'pat', kind: 'trade', name: bad })
    await db.doc('notifications/n2').set({ uid: 'pat', kind: 'sold', buyer: bad })
    await setUsername(db, 'pat', 'PatTrades')

    assert.deepEqual(await offensiveNames(db), [{ uid: 'rude', name: bad }])
    assert.ok(await clearName(db, 'rude') >= 9)
    const user = (await db.doc('users/rude').get()).data()
    assert.equal(user?.username, undefined, 'the player picks a new name next time')
    assert.equal((await db.doc(`usernames/${lower}`).get()).exists, false, 'the name is free again (and refused to anyone)')
    assert.equal((await db.doc('leaders/rude').get()).exists, false)
    assert.equal((await db.doc('listings/l1').get()).data()?.sellerName, null)
    assert.equal((await db.doc('requests/r1').get()).data()?.name, null)
    assert.deepEqual([(await db.doc('trades/t1').get()).data()?.fromName, (await db.doc('trades/t1').get()).data()?.toName], ['PatTrades', null])
    assert.deepEqual((await db.doc('friendships/pat_rude').get()).data()?.names, { pat: 'PatTrades', rude: null })
    assert.equal((await db.doc('notifications/n1').get()).data()?.name, null)
    assert.equal((await db.doc('notifications/n2').get()).data()?.buyer, null)
    assert.equal((await db.doc('users/pat').get()).data()?.username, 'PatTrades', 'other players untouched')
    assert.deepEqual(await offensiveNames(db), [])
  })
})
