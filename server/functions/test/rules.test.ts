// Security rules: players can read their own state and pulls, everyone can read serial counts, nobody writes.
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, it } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'

let env: RulesTestEnvironment

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':')
  env = await initializeTestEnvironment({
    projectId: 'demo-ptp-rules',
    firestore: { rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'), host, port: Number(port) },
  })
})
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'pack_state/alice'), { packs: 3 })
    await setDoc(doc(db, 'pulls/p1'), { uid: 'alice', cardId: 'wd:Q9202', serial: 1 })
    await setDoc(doc(db, 'mintCounts/wd:Q9202'), { minted: 1, cap: 1 })
    await setDoc(doc(db, 'listings/l1'), { status: 'open', sellerUid: 'alice', price: 50 })
    await setDoc(doc(db, 'reports/l1_bob'), { reporterUid: 'bob' })
    await setDoc(doc(db, 'found/alice~wd:Q9202'), { uid: 'alice', cardId: 'wd:Q9202' })
    await setDoc(doc(db, 'notifications/n1'), { uid: 'alice', kind: 'sold', price: 50, read: false })
    await setDoc(doc(db, 'trades/t1'), { uids: ['alice', 'bob'], from: 'alice', to: 'bob', status: 'open' })
    await setDoc(doc(db, 'friendships/alice_bob'), { uids: ['alice', 'bob'], status: 'friends' })
    await setDoc(doc(db, 'leaders/alice'), { name: 'alice', stamps: 100, places: 5, rarity: 9 })
  })
})
after(async () => { await env.cleanup() })

describe('security rules', () => {
  it('a player reads their own pack state and pulls', async () => {
    const db = env.authenticatedContext('alice').firestore()
    await assertSucceeds(getDoc(doc(db, 'pack_state/alice')))
    await assertSucceeds(getDoc(doc(db, 'pulls/p1')))
  })
  it("a player can't read someone else's", async () => {
    const db = env.authenticatedContext('bob').firestore()
    await assertFails(getDoc(doc(db, 'pack_state/alice')))
    await assertFails(getDoc(doc(db, 'pulls/p1')))
  })
  it('reports are private: no player reads or writes them, their own included (reports.ts)', async () => {
    const db = env.authenticatedContext('alice').firestore()
    await assertFails(getDoc(doc(db, 'reports/r1')))
    await assertFails(setDoc(doc(db, 'reports/r2'), { uid: 'alice', text: 'hello' }))
    await assertFails(setDoc(doc(db, 'report_limits/alice'), { n: 0 }))
  })
  it('nobody can give themselves packs, serials or cards', async () => {
    const db = env.authenticatedContext('alice').firestore()
    await assertFails(setDoc(doc(db, 'pack_state/alice'), { packs: 99 }))
    await assertFails(setDoc(doc(db, 'mintCounts/wd:Q9202'), { minted: 0 }))
    await assertFails(setDoc(doc(db, 'pulls/forged'), { uid: 'alice', cardId: 'wd:Q9202', serial: 1 }))
    await assertFails(updateDoc(doc(db, 'pulls/p1'), { serial: 2 }))
  })
  it('the owner may star a card, and change nothing else on it', async () => {
    await assertSucceeds(updateDoc(doc(env.authenticatedContext('alice').firestore(), 'pulls/p1'), { fav: true }))
    await assertFails(updateDoc(doc(env.authenticatedContext('alice').firestore(), 'pulls/p1'), { fav: 'yes' }))
    await assertFails(updateDoc(doc(env.authenticatedContext('alice').firestore(), 'pulls/p1'), { fav: false, uid: 'bob' }))
    await assertFails(updateDoc(doc(env.authenticatedContext('bob').firestore(), 'pulls/p1'), { fav: true }))
    await assertFails(deleteDoc(doc(env.authenticatedContext('alice').firestore(), 'pulls/p1')))
  })
  it('serial counts are public', async () => {
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'mintCounts/wd:Q9202')))
  })
  it('signed-in players browse listings; nobody else, and nobody writes them', async () => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext('bob').firestore(), 'listings/l1')))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'listings/l1')))
    await assertFails(setDoc(doc(env.authenticatedContext('alice').firestore(), 'listings/l1'), { price: 1 }))
  })
  it('Stamps and reports are server-only', async () => {
    const db = env.authenticatedContext('alice').firestore()
    await assertFails(setDoc(doc(db, 'pack_state/alice'), { stamps: 1000000 }))
    await assertFails(getDoc(doc(env.authenticatedContext('bob').firestore(), 'reports/l1_bob')))
  })
  it('notifications: read your own and mark them read; nothing else', async () => {
    const alice = env.authenticatedContext('alice').firestore(), bob = env.authenticatedContext('bob').firestore()
    await assertSucceeds(getDoc(doc(alice, 'notifications/n1')))
    await assertFails(getDoc(doc(bob, 'notifications/n1')))
    await assertSucceeds(updateDoc(doc(alice, 'notifications/n1'), { read: true }))
    await assertFails(updateDoc(doc(alice, 'notifications/n1'), { price: 5000 }))
    await assertFails(updateDoc(doc(bob, 'notifications/n1'), { read: true }))
    await assertFails(setDoc(doc(alice, 'notifications/forged'), { uid: 'alice', kind: 'sold', read: false }))
    await assertFails(deleteDoc(doc(alice, 'notifications/n1')))
  })
  it('found places: read your own, write none', async () => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext('alice').firestore(), 'found/alice~wd:Q9202')))
    await assertFails(getDoc(doc(env.authenticatedContext('bob').firestore(), 'found/alice~wd:Q9202')))
    await assertFails(setDoc(doc(env.authenticatedContext('alice').firestore(), 'found/alice~x'), { uid: 'alice', cardId: 'x' }))
  })
  it('trade requests and friendships: only the two players read them, nobody writes', async () => {
    for (const who of ['alice', 'bob']) {
      const db = env.authenticatedContext(who).firestore()
      await assertSucceeds(getDoc(doc(db, 'trades/t1')))
      await assertSucceeds(getDoc(doc(db, 'friendships/alice_bob')))
      await assertFails(updateDoc(doc(db, 'trades/t1'), { status: 'accepted' }))
      await assertFails(setDoc(doc(db, 'friendships/alice_bob'), { uids: ['alice', 'bob'], status: 'friends' }))
    }
    const cat = env.authenticatedContext('cat').firestore()
    await assertFails(getDoc(doc(cat, 'trades/t1')))
    await assertFails(getDoc(doc(cat, 'friendships/alice_bob')))
    await assertFails(setDoc(doc(cat, 'trades/t2'), { uids: ['cat', 'bob'], status: 'open' }))
  })
  it('leaderboards: every signed-in player reads every sheet, nobody writes one', async () => {
    const bob = env.authenticatedContext('bob').firestore()
    await assertSucceeds(getDoc(doc(bob, 'leaders/alice')))
    await assertFails(setDoc(doc(bob, 'leaders/bob'), { name: 'bob', stamps: 999999, places: 0, rarity: 0 }))
    await assertFails(updateDoc(doc(env.authenticatedContext('alice').firestore(), 'leaders/alice'), { stamps: 999999 }))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'leaders/alice')))
  })
})
