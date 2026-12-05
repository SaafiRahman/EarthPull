// Stamps and the market (Decisions 2026-12-03), against the Firestore emulator (npm test starts it). The headline test:
// twenty players buying the same listing at once, exactly one gets it and no Stamps appear or vanish.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { paidFor } from '../src/achievements.js'
import { MIN_PACKS_TO_SELL, MarketError, buyListing, cancelListing, fee, listCard, quickSell, reportListing } from '../src/market.js'
import { AREAS, BadPack, claimLimited, mint, ROTATION, rotation, NotEnoughStamps, PACK_PRICE, PRICES, STAMPS_PER_PACK, STARTING_STAMPS, openLocalPack, openPack } from '../src/packs.js'
import { LIMITED, VARIANTS, loadPool, quickPrice, type PoolCard } from '../src/pool.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
/** The Stamps balance, less what achievements paid (achievements.ts), so the sums below test packs and the market only */
const stamps = async (uid: string) => { const d = (await db.doc(`pack_state/${uid}`).get()).data(); return (d?.stamps == null ? d?.stamps : d.stamps - paidFor(d.ach)) as number }
/** Stamps the pulls paid for being new (NEW_CARD_STAMPS, 2026-12-03) */
const fresh = (ps: { fresh?: number }[]) => ps.reduce((a, p) => a + (p.fresh ?? 0), 0)
const refused = (code: MarketError['code']) => (e: unknown) => e instanceof MarketError && e.code === code

/** A seller who may sell (enough packs opened) and one numbered card of theirs. */
async function seller(uid = 'sam') {
  await openPack(db, pool, uid)
  await db.doc(`pack_state/${uid}`).set({ opened: MIN_PACKS_TO_SELL }, { merge: true })
  const pulls = await db.collection('pulls').where('uid', '==', uid).get()
  const numbered = pulls.docs.find((d) => d.data().serial != null) ?? pulls.docs[0]
  return numbered
}

describe('Stamps', () => {
  beforeEach(clearDb)

  it('a new player starts with 100, and an opened pack pays only its new cards', async () => {
    const a = await openPack(db, pool, 'ann')
    assert.equal(await stamps('ann'), STARTING_STAMPS + STAMPS_PER_PACK + fresh(a))
    const b = await openPack(db, pool, 'ann')
    assert.equal(await stamps('ann'), STARTING_STAMPS + 2 * STAMPS_PER_PACK + fresh(a) + fresh(b))
  })

  it('a bought pack costs 100, opens at once and is marked bought', async () => {
    const pulls = await openPack(db, pool, 'ann', { bought: true })
    assert.equal(pulls.length, 5)
    assert.equal(await stamps('ann'), STARTING_STAMPS - PACK_PRICE + STAMPS_PER_PACK + fresh(pulls))
    await db.doc('pack_state/ann').set({ stamps: 20 }, { merge: true })
    const docs = await db.collection('pulls').where('uid', '==', 'ann').get()
    assert.ok(docs.docs.every((d) => d.data().kind === 'bought'))
    // 20 left: not enough for another, and nothing is spent or opened
    await assert.rejects(openPack(db, pool, 'ann', { bought: true }), NotEnoughStamps)
    assert.equal((await db.doc('pack_state/ann').get()).data()?.stamps, 20) // the balance just set (no achievement since)
    assert.equal((await db.doc('pack_state/ann').get()).data()?.opened, 1)
  })

  it('buying a pack never makes Stamps', () => {
    for (const price of Object.values(PRICES)) assert.ok(STAMPS_PER_PACK < price)
  })

  // a day when all these packs are for sale (one rotation is ROTATION.length days)
  const DAY = 24 * 60 * 60 * 1000
  const dayWith = (...ids: string[]) => {
    for (let d = 0; d < ROTATION.length; d++) if (ids.every((id) => rotation(d * DAY).some((r) => r.id === id))) return d * DAY + 3600_000
    throw new Error(`${ids.join(' and ')} are never for sale on the same day`)
  }

  it('a country pack holds only that country, an area pack only that area', async () => {
    await db.doc('pack_state/ann').set({ stamps: 1000 }, { merge: true })
    const now = dayWith('MX', 'arctic')
    const mx = await openPack(db, pool, 'ann', { bought: true, now, spec: { type: 'country', id: 'MX' } })
    assert.ok(mx.every((p) => pool.byId.get(p.cardId)!.region.startsWith('MX')), mx.map((p) => p.cardId).join())
    const arctic = await openPack(db, pool, 'ann', { bought: true, now, spec: { type: 'area', id: 'arctic' } })
    const codes = AREAS.arctic.codes
    assert.ok(arctic.every((p) => { const r = pool.byId.get(p.cardId)!.region; return codes.includes(r) || codes.includes(r.split('-')[0]) }))
    assert.equal(await stamps('ann'), 1000 - PRICES.country - PRICES.area + 2 * STAMPS_PER_PACK + fresh(mx) + fresh(arctic))
  })

  it('three featured packs a day, each one fills packs on its days', async () => {
    await db.doc('pack_state/ann').set({ stamps: 100000 }, { merge: true })
    for (let d = 0; d < ROTATION.length; d++) {
      const today = rotation(d * DAY)
      assert.equal(new Set(today.map((r) => r.id)).size, 3)
      for (const spec of today) assert.equal((await openPack(db, pool, 'ann', { bought: true, now: d * DAY + 1000_000, spec })).length, 5)
    }
    assert.ok(Object.keys(AREAS).every((id) => ROTATION.some((r) => r.id === id)))
  })

  it("refuses packs that aren't for sale today, before taking any Stamps", async () => {
    const now = dayWith('US')
    const off = ROTATION.find((r) => !rotation(now).includes(r))!
    for (const spec of [off, { type: 'country' as const, id: 'CR' }, { type: 'country' as const, id: 'ZZ' }, { type: 'area' as const, id: 'mars' }]) {
      await assert.rejects(openPack(db, pool, 'ann', { bought: true, now, spec }), BadPack)
    }
    // just after midnight, yesterday's packs still sell for ten minutes
    const midnight = Math.ceil(now / DAY) * DAY
    const gone = rotation(midnight - 1).find((r) => !rotation(midnight).some((t) => t.id === r.id))!
    await db.doc('pack_state/bob').set({ stamps: 1000 }, { merge: true })
    await openPack(db, pool, 'bob', { bought: true, now: midnight + 60_000, spec: gone })
    await assert.rejects(openPack(db, pool, 'bob', { bought: true, now: midnight + 11 * 60_000, spec: gone }), BadPack)
    assert.equal((await db.doc('pack_state/ann').get()).exists, false)
  })

  it('an extra local pack costs more, and leaves the free daily one alone', async () => {
    const toronto = { lat: 43.65, lon: -79.38 }
    await assert.rejects(openLocalPack(db, pool, 'ann', toronto, { bought: true }), NotEnoughStamps) // a new player has 100
    await db.doc('pack_state/ann').set({ stamps: 200 }, { merge: true })
    const { pulls } = await openLocalPack(db, pool, 'ann', toronto, { bought: true })
    assert.equal(await stamps('ann'), 200 - PRICES.local + STAMPS_PER_PACK + fresh(pulls))
    await openLocalPack(db, pool, 'ann', toronto) // the free one is still there today
    assert.ok(PRICES.local > PRICES.normal)
  })
})

describe('listing', () => {
  beforeEach(clearDb)

  it(`needs ${MIN_PACKS_TO_SELL} packs opened (a player without a username lists with no name)`, async () => {
    await openPack(db, pool, 'new')
    const pull = (await db.collection('pulls').where('uid', '==', 'new').limit(1).get()).docs[0]
    await assert.rejects(listCard(db, 'new', pull.id, 50), (e) => e instanceof MarketError && /9 more packs/.test(e.message))
    await db.doc('pack_state/new').set({ opened: MIN_PACKS_TO_SELL }, { merge: true })
    const id = await listCard(db, 'new', pull.id, 50)
    assert.equal((await db.doc(`listings/${id}`).get()).data()?.sellerName, null)
  })

  it("can't list someone else's card, list a card twice, or use a silly price", async () => {
    const pull = await seller()
    await seller('bob')
    await assert.rejects(listCard(db, 'bob', pull.id, 50), refused('not-found'))
    await assert.rejects(listCard(db, 'sam', pull.id, 2), refused('invalid-argument'))
    await assert.rejects(listCard(db, 'sam', pull.id, 10.5), refused('invalid-argument'))
    await listCard(db, 'sam', pull.id, 50)
    await assert.rejects(listCard(db, 'sam', pull.id, 60), refused('failed-precondition'))
  })

  it('cancelling unlocks the card', async () => {
    const pull = await seller()
    const id = await listCard(db, 'sam', pull.id, 50)
    assert.equal((await pull.ref.get()).data()?.listing, id)
    await assert.rejects(cancelListing(db, 'bob', id), refused('not-found'))
    await cancelListing(db, 'sam', id)
    assert.equal((await pull.ref.get()).data()?.listing, undefined)
    assert.equal((await db.doc(`listings/${id}`).get()).data()?.status, 'cancelled')
    assert.equal((await db.doc('pack_state/sam').get()).data()?.listings, 0)
  })
})

describe('buying', () => {
  beforeEach(clearDb)

  it('moves the Stamps (minus the 5% fee), the card and its serial, and closes the listing', async () => {
    const pull = await seller()
    const p = pull.data()
    const before = await stamps('sam')
    const id = await listCard(db, 'sam', pull.id, 90)
    await buyListing(db, 'bob', id)
    assert.equal(await stamps('bob'), STARTING_STAMPS - 90)
    assert.equal(await stamps('sam'), before + 90 - fee(90))
    assert.equal(fee(90), 5) // 4.5, rounded up
    const after = (await pull.ref.get()).data()!
    assert.equal(after.uid, 'bob')
    assert.equal(after.listing, undefined)
    assert.equal(after.prevOwners, 1)
    if (p.serial != null) {
      const key = p.foil ? `${p.cardId}~foil` : p.cardId
      assert.equal((await db.doc(`serials/${key}_${p.serial}`).get()).data()?.uid, 'bob')
    }
    const l = (await db.doc(`listings/${id}`).get()).data()!
    assert.equal(l.status, 'sold')
    assert.equal(l.buyerUid, 'bob')
    // The seller hears about it (notifications, 2026-12-03); the buyer's name isn't set here, so null
    const notes = (await db.collection('notifications').where('uid', '==', 'sam').get()).docs.map((d) => d.data())
    assert.equal(notes.length, 1)
    assert.equal(notes[0].kind, 'sold')
    assert.equal(notes[0].price, 90)
    assert.equal(notes[0].got, 90 - fee(90))
    assert.equal(notes[0].read, false)
    assert.equal(notes[0].buyer, null)
    // and it can't be cancelled or bought again
    await assert.rejects(cancelListing(db, 'sam', id), refused('failed-precondition'))
    await assert.rejects(buyListing(db, 'cat', id), refused('failed-precondition'))
  })

  it("refuses your own listing and a price you can't pay", async () => {
    const pull = await seller()
    const id = await listCard(db, 'sam', pull.id, 500)
    await assert.rejects(buyListing(db, 'sam', id), refused('failed-precondition'))
    await assert.rejects(buyListing(db, 'bob', id), (e) => e instanceof MarketError && /400 more Stamps/.test(e.message))
    assert.equal((await pull.ref.get()).data()?.uid, 'sam')
  })

  it('twenty players buying one listing at once: exactly one gets it, and no Stamps appear or vanish', async () => {
    const pull = await seller()
    const id = await listCard(db, 'sam', pull.id, 80)
    const buyers = Array.from({ length: 20 }, (_, i) => `b${i}`)
    const totalBefore = (await stamps('sam')) + buyers.length * STARTING_STAMPS
    const results = await Promise.allSettled(buyers.map((b) => buyListing(db, b, id)))
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    const owner = (await pull.ref.get()).data()?.uid as string
    assert.ok(buyers.includes(owner))
    const balances = await Promise.all(buyers.map(async (b) => (await db.doc(`pack_state/${b}`).get()).data()?.stamps ?? STARTING_STAMPS))
    const totalAfter = (await stamps('sam')) + balances.reduce((a, x) => a + x, 0)
    assert.equal(totalAfter, totalBefore - fee(80)) // only the fee leaves the game
  })

  it('a report is stored once per player', async () => {
    const pull = await seller()
    const id = await listCard(db, 'sam', pull.id, 50)
    await assert.rejects(reportListing(db, 'bob', id, 'because'), refused('invalid-argument'))
    await reportListing(db, 'bob', id, 'price')
    await reportListing(db, 'bob', id, 'price')
    const r = await db.collection('reports').get()
    assert.equal(r.size, 1)
    assert.equal(r.docs[0].data().sellerUid, 'sam')
  })
})

// Quick sell and limited runs (developer, 2026-12-03)
describe('Quick sell', () => {
  beforeEach(clearDb)
  const pullOf = async (uid: string, data: Record<string, unknown>) => {
    const ref = db.collection('pulls').doc()
    await ref.set({ uid, cardId: 'x', tier: 'Common', serial: null, foil: false, ...data })
    return ref.id
  }

  it('prices: by rarity, x1.5 foil or reverse, x2 etched and full art, x3 / x5 / x10 limited runs, none for Obsidian', () => {
    assert.equal(quickPrice('Common'), 9)
    assert.equal(quickPrice('Mythic'), 200)
    assert.equal(quickPrice('Rare', true), 30)
    assert.equal(quickPrice('Epic', false, 'reverse'), 45)
    assert.equal(quickPrice('Legendary', false, 'etched'), 160)
    assert.equal(quickPrice('Common', false, 'starlight'), 27)
    assert.equal(quickPrice('Rare', false, 'glitch'), 100)
    assert.equal(quickPrice('Legendary', false, 'gold'), 800)
    assert.equal(quickPrice('Common', false, 'obsidian'), null)
  })

  it('pays the quick price and the copies are gone', async () => {
    const a = await pullOf('ann', { tier: 'Common' }), b = await pullOf('ann', { tier: 'Rare', serial: 3, foil: true })
    const r = await quickSell(db, 'ann', [a, b])
    const paid = quickPrice('Common')! + quickPrice('Rare', true)!
    assert.deepEqual(r, { stamps: paid, sold: 2 })
    assert.equal(await stamps('ann'), STARTING_STAMPS + paid)
    assert.equal((await db.doc(`pulls/${a}`).get()).exists, false)
    // The number goes back to its run: the serial is free and listed on the run's counter
    assert.equal((await db.doc('serials/x~foil_3').get()).exists, false)
    assert.deepEqual((await db.doc('mintCounts/x~foil').get()).data()?.free, [3])
  })

  it('a copy pulled before its card was promoted sells at the price of its rarity now (2026-12-05)', async () => {
    const vancouver = pool.cards.find((c) => c.region === 'CA-BC' && c.tier === 'Mythic')!
    const old = await pullOf('ann', { cardId: vancouver.id, tier: 'Legendary', serial: 7 })
    assert.equal((await quickSell(db, 'ann', [old])).stamps, quickPrice('Mythic'))
  })

  it("won't sell an Obsidian, listed cards or someone else's, and sells nothing if one is refused", async () => {
    const ok = await pullOf('ann', {}), obsidian = await pullOf('ann', { variant: 'obsidian' })
    const listed = await pullOf('ann', { listing: 'L1' }), bobs = await pullOf('bob', {})
    await assert.rejects(quickSell(db, 'ann', [ok, obsidian]), refused('failed-precondition'))
    await assert.rejects(quickSell(db, 'ann', [listed]), refused('failed-precondition'))
    await assert.rejects(quickSell(db, 'ann', [bobs]), refused('not-found'))
    const starred = await pullOf('ann', { fav: true })
    await assert.rejects(quickSell(db, 'ann', [starred]), refused('failed-precondition'))
    await assert.rejects(quickSell(db, 'ann', []), refused('invalid-argument'))
    assert.equal((await db.doc(`pulls/${ok}`).get()).exists, true)
    assert.equal(await stamps('ann'), undefined)
  })
  it('a quick sold number goes to the next player who pulls that place, lowest first; then numbering carries on', async () => {
    const x = { id: 'x', tier: 'Rare' } as PoolCard
    for (let i = 0; i < 5; i++) await mint(db, x, { uid: 'ann' })
    const two = await pullOf('ann', { tier: 'Rare', serial: 2 }), four = await pullOf('ann', { tier: 'Rare', serial: 4 })
    await quickSell(db, 'ann', [four, two])
    assert.equal(await mint(db, x, { uid: 'bob' }), 2)
    assert.equal((await db.doc('serials/x_2').get()).data()?.uid, 'bob')
    assert.equal(await mint(db, x, { uid: 'bob' }), 4)
    assert.equal(await mint(db, x, { uid: 'bob' }), 6)
    // The foil run is its own: freeing plain No. 2 again doesn't touch it
    assert.equal(await mint(db, x, { uid: 'bob', foil: true }), 1)
  })

  it('a quick sold limited copy goes back to its run, even a full one', async () => {
    await db.doc('limited/x~gold').set({ minted: LIMITED.gold!, cap: LIMITED.gold })
    assert.equal(await claimLimited(db, 'x', 'gold'), null)
    const g = await pullOf('ann', { tier: 'Epic', variant: 'gold', serial: 7 })
    const r = await quickSell(db, 'ann', [g])
    assert.equal(r.stamps, quickPrice('Epic', false, 'gold'))
    assert.equal(await claimLimited(db, 'x', 'gold'), 7)
    assert.equal(await claimLimited(db, 'x', 'gold'), null)
  })
})

describe('Limited runs', () => {
  beforeEach(clearDb)
  it('every variant can land on every rarity', () => {
    for (const { tiers } of VARIANTS) assert.equal(tiers.length, 5)
  })
  it('a run numbers its copies and stops at its cap', async () => {
    await db.doc('limited/c1~gold').set({ minted: LIMITED.gold! - 1, cap: LIMITED.gold })
    assert.equal(await claimLimited(db, 'c1', 'gold'), 50)
    assert.equal(await claimLimited(db, 'c1', 'gold'), null)
    assert.equal(await claimLimited(db, 'c1', 'starlight'), 1)
  })
  it('two players racing for the last copy: one gets it', async () => {
    await db.doc('limited/c2~glitch').set({ minted: 99, cap: 100 })
    const r = await Promise.all(['a', 'b', 'c', 'd'].map(() => claimLimited(db, 'c2', 'glitch')))
    assert.deepEqual(r.filter((x) => x != null), [100])
  })
})
