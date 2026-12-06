// Bug reports and messages (developer, 2026-12-05), against the Firestore emulator (npm test starts it).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MarketError } from '../src/market.js'
import { MAX_PER_HOUR, TEXT_MAX, sendReport } from '../src/reports.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const refused = (code: MarketError['code']) => (e: unknown) => e instanceof MarketError && e.code === code

describe('Reports', () => {
  beforeEach(clearDb)

  it('saves a report with the username, trimmed and clipped', async () => {
    await db.doc('users/ann').set({ username: 'ann' })
    const id = await sendReport(db, 'ann', { kind: 'bug', text: '  The pack froze on the third card.  ', page: '#map', ua: 'x'.repeat(900), screen: '1920x1080', reply: 'ann on discord' })
    const r = (await db.doc(`reports/${id}`).get()).data()!
    assert.equal(r.text, 'The pack froze on the third card.')
    assert.equal(r.name, 'ann'); assert.equal(r.kind, 'bug'); assert.equal(r.status, 'new'); assert.equal(r.reply, 'ann on discord')
    assert.equal(r.ua.length, 400)
  })

  it('refuses an unknown kind, too little and too much', async () => {
    await assert.rejects(sendReport(db, 'ann', { kind: 'spam', text: 'hello there friend' }), refused('invalid-argument'))
    await assert.rejects(sendReport(db, 'ann', { kind: 'bug', text: 'broken' }), refused('invalid-argument'))
    await assert.rejects(sendReport(db, 'ann', { kind: 'bug', text: 'x'.repeat(TEXT_MAX + 1) }), refused('invalid-argument'))
  })

  it(`at most ${MAX_PER_HOUR} an hour, then again after the hour`, async () => {
    const now = Date.parse('2026-12-05T12:00:00Z')
    for (let i = 0; i < MAX_PER_HOUR; i++) await sendReport(db, 'bob', { kind: 'contact', text: `message number ${i} here` }, now + i)
    await assert.rejects(sendReport(db, 'bob', { kind: 'contact', text: 'one more message' }, now + 60_000), refused('resource-exhausted'))
    await sendReport(db, 'bob', { kind: 'contact', text: 'the next hour now' }, now + 3_600_000)
    assert.equal((await db.collection('reports').where('uid', '==', 'bob').get()).size, MAX_PER_HOUR + 1)
  })
})
