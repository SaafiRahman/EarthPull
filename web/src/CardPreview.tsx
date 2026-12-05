import { CardBack, CardFace, type Stamp } from './Card'
import { PACK_ARTS, Pack } from './Pack'
import type { ReactNode } from 'react'
import { TIERS, VARIANTS, type IndexCard, type Pool, type Tier } from './data'
import { newState, saveState, type Owned } from './game'

// Dev view at /#cards: every tier plain and foil, the Local and Hometown stickers, cards without photos, and the
// small size used in the collection grid. For screenshots and design work.
const PICKS = ['wd:Q9202', 'wd:Q130018', 'wd:Q34261', 'wd:Q1073221', 'gn:4503682']
const SERIAL: Record<Tier, number | null> = { Common: null, Rare: 4812, Epic: 731, Legendary: 37, Mythic: 3 }
const FOIL_SERIAL: Record<Tier, number | null> = { Common: null, Rare: 241, Epic: 38, Legendary: 6, Mythic: 1 }
const DAY = new Date('2026-11-26T12:00:00').getTime()

function Row({ title, children, cols = 5 }: { title: string; children: ReactNode; cols?: number }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-sm font-semibold uppercase tracking-widest text-muted">{title}</h2>
      <div className="grid gap-5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{children}</div>
    </section>
  )
}

export function CardPreview({ pool }: { pool: Pool }) {
  const picked = PICKS.map((id) => pool.byId.get(id)).filter(Boolean) as IndexCard[]
  const byTier = (t: Tier) => picked.find((c) => c.tier === t) ?? pool.byTier[t].find((c) => c.image.includes('photo')) ?? pool.byTier[t][0]
  const tiers = TIERS.slice().reverse()
  const mapOnly = (t: Tier) => pool.byTier[t].find((c) => c.image.includes('minimap') && c.facts.length >= 3) ?? pool.byTier[t][0]
  const longName = pool.byTier.Rare.find((c) => c.label.length > 34 && c.image.includes('photo')) ?? pool.byTier.Rare[0]
  const local = (place: string): Stamp => ({ kind: 'local', place, date: DAY })
  const home: Stamp = { kind: 'local', place: 'Halifax', date: DAY }
  const common = byTier('Common'), rare = byTier('Rare'), epic = byTier('Epic')

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-8">
      <Row title="Plain">
        {tiers.map((t) => <div key={t} className="aspect-[5/7]"><CardFace pool={pool} card={byTier(t)} serial={SERIAL[t]} /></div>)}
      </Row>
      <Row title="Foil (about 1 in 20, every rarity; nothing is limited; Rare and up numbered in pull order)">
        {tiers.map((t) => <div key={t} className="aspect-[5/7]"><CardFace pool={pool} card={byTier(t)} serial={t === 'Common' ? null : FOIL_SERIAL[t]} foil /></div>)}
      </Row>
      <Row title="Variants (odds in data.ts VARIANTS)" cols={4}>
        {VARIANTS.map(({ v, label, tiers: ok }) => {
          const t = ok.includes('Legendary') ? (v === 'reverse' ? 'Rare' : 'Legendary') : ok[ok.length - 1]
          return <div key={v} className="flex flex-col gap-2"><div className="aspect-[5/7]"><CardFace pool={pool} card={byTier(t)} serial={SERIAL[t]} variant={v === 'foil' ? undefined : v} foil={v === 'foil'} /></div><p className="text-sm text-muted">{label}</p></div>
        })}
      </Row>
      <Row title="Obsidian, the 1 of 1, on every rarity (and at collection size)" cols={6}>
        {tiers.map((t) => <div key={t} className="aspect-[5/7]" data-obsidian={t}><CardFace pool={pool} card={byTier(t)} serial={null} variant="obsidian" /></div>)}
        <div className="aspect-[5/7] w-[120px]" data-obsidian="sm"><CardFace pool={pool} card={byTier('Epic')} serial={null} variant="obsidian" size="sm" /></div>
      </Row>
      <Row title="Stickers and cards without a photo">
        <div className="aspect-[5/7]"><CardFace pool={pool} card={common} serial={null} stamp={local('Halifax')} /></div>
        <div className="aspect-[5/7]"><CardFace pool={pool} card={epic} serial={12} stamp={local('Dartmouth')} foil /></div>
        <div className="aspect-[5/7]"><CardFace pool={pool} card={rare} serial={119} stamp={home} /></div>
        <div className="aspect-[5/7]"><CardFace pool={pool} card={mapOnly('Common')} serial={null} /></div>
        <div className="aspect-[5/7]"><CardFace pool={pool} card={mapOnly('Rare')} serial={811} /></div>
      </Row>
      <Row title="Long name" cols={5}>
        <div className="aspect-[5/7]"><CardFace pool={pool} card={longName} serial={45} /></div>
      </Row>
      <Row title="Collection size (170 px)" cols={6}>
        {[...tiers, 'Common' as Tier].map((t, i) => (
          <div key={i} className="aspect-[5/7] w-[170px]">
            <CardFace pool={pool} card={i === 5 ? mapOnly('Common') : byTier(t)} serial={SERIAL[t]} size="sm" foil={i === 1} stamp={i === 4 ? local('Halifax') : undefined} />
          </div>
        ))}
      </Row>
      <Row title="Booster packs (one famous place per pack)" cols={3}>
        {PACK_ARTS.map((art, i) => <div key={art.file} className="flex justify-center"><Pack art={i} onTorn={() => {}} /></div>)}
      </Row>
      <Row title="Card backs (with the rarity glow they show face-down in a pack)">
        {tiers.map((t) => <div key={t} className="aspect-[5/7]"><CardBack tier={t} /></div>)}
      </Row>
    </div>
  )
}

/** Dev view at /#variants (2026-12-03): replaces the demo collection with one card of every variant, a foil, a Local
 *  pull and a Hometown card, a few places in several versions (2026-12-05), then opens the game, so each can be looked at in the Atlas and the card view. The old
 *  demo collection is kept under `ptp-demo-v1-backup`. */
export function seedVariants(pool: Pool) {
  const photo = (t: Tier, skip = 0) => pool.byTier[t].filter((c) => c.image.includes('photo'))[skip] ?? pool.byTier[t][0]
  const home = { id: 'h', label: 'Kelowna', lat: 49.888, lon: -119.496 }
  const now = Date.now()
  const owned: Owned[] = VARIANTS.map(({ v, tiers: ok }, i) => {
    const t: Tier = ok.includes('Legendary') ? 'Legendary' : ok[ok.length - 1]
    return { id: photo(t, i).id, serial: SERIAL[t], at: now - i * 1000, ...(v === 'foil' ? { foil: true } : { variant: v }) }
  })
  owned.push({ id: photo('Rare', 20).id, serial: 512, at: now - 20000, local: 'Kelowna' })
  owned.push({ id: photo('Epic', 21).id, serial: 88, at: now - 21000, hometown: true })
  owned.push({ id: photo('Common', 22).id, serial: null, at: now - 22000 })
  // Places held in several versions, for the card view's Your versions picker (2026-12-05): a plain pair, a foil and a
  // variant of the first three cards above, plus a second Local copy
  owned.slice(0, 3).forEach((o, i) => {
    owned.push({ id: o.id, serial: 120 + i, at: now - 30000 - i }, { id: o.id, serial: 340 + i, at: now - 31000 - i })
    if (o.variant || !o.foil) owned.push({ id: o.id, serial: 12 + i, at: now - 32000 - i, foil: true })
    if (o.foil || o.variant !== 'gold') owned.push({ id: o.id, serial: 20 + i, at: now - 33000 - i, variant: i === 1 ? 'etched' : 'gold' })
  })
  const old = localStorage.getItem('ptp-demo-v1')
  if (old && !localStorage.getItem('ptp-demo-v1-backup')) localStorage.setItem('ptp-demo-v1-backup', old)
  saveState({ ...newState(), opened: 20, hometown: home, here: home, owned })
  location.replace('/')
}
