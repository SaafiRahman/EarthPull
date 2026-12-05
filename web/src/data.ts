// Card pool: a compact index (public/data/index.json, built by scripts/build-index.mjs) for rolling packs, search and
// the map, plus full card details loaded on demand from the pipeline's region files (/export/<CC>/<region>.json).

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'] as const
export type Tier = (typeof TIERS)[number]

// Nothing is limited (developer, 2026-12-02; Mythics were 1 of 1 before): Rare, Epic, Legendary and Mythic copies are
// numbered in pull order ("Legendary #37"); Commons are unnumbered. CAPS stays so a limited card could come back.
export const CAPS: Record<Tier, number | null> = { Common: null, Rare: null, Epic: null, Legendary: null, Mythic: null }
export const NUMBERED: Record<Tier, boolean> = { Common: false, Rare: true, Epic: true, Legendary: true, Mythic: true }
// Pull odds per card slot (Game Design, starting values)
export const ODDS: Record<Tier, number> = { Common: 0.699, Rare: 0.22, Epic: 0.065, Legendary: 0.014, Mythic: 0.002 }
/** The premium pack's odds (2026-12-03; the server's pool.ts PREMIUM_ODDS counts) */
export const PREMIUM_ODDS: Record<Tier, number> = { Common: 0.395, Rare: 0.4, Epic: 0.15, Legendary: 0.045, Mythic: 0.01 }
// Variants (full redesign, 2026-12-03; odds as proposed on the mock and OK'd by the developer). One roll per card: at most
// one variant. Foils are numbered as their own run; the other variants share the plain run. Obsidian is 1 of 1: only one
// Obsidian copy of each place can ever exist, so after the first it comes out plain. Breakout was retired 2026-12-03
// (old Breakout copies show as plain cards). Must match server/functions/src/pool.ts.
export type Variant = 'foil' | 'reverse' | 'etched' | 'starlight' | 'fullart' | 'glitch' | 'gold' | 'obsidian'
const ALL: Tier[] = [...TIERS] // every variant on every rarity since 2026-12-03 (developer)
/** Rarest first (also the order they rank in a pack). */
export const VARIANTS: { v: Variant; label: string; odds: number; tiers: Tier[] }[] = [
  { v: 'obsidian', label: 'Obsidian', odds: 1 / 20000, tiers: ALL },
  { v: 'gold', label: 'Gold', odds: 1 / 10000, tiers: ALL },
  { v: 'glitch', label: 'Glitched', odds: 1 / 2000, tiers: ALL },
  { v: 'starlight', label: 'Starlight', odds: 1 / 400, tiers: ALL },
  { v: 'etched', label: 'Etched', odds: 1 / 200, tiers: ALL },
  { v: 'fullart', label: 'Full art', odds: 1 / 150, tiers: ALL },
  { v: 'foil', label: 'Foil', odds: 1 / 20, tiers: ALL },
  { v: 'reverse', label: 'Reverse foil', odds: 1 / 8, tiers: ALL },
]
/** Limited runs (developer, 2026-12-03): copies of each place a variant can ever have; numbered in their own run. Same
 *  table as server/functions/src/pool.ts. */
export const LIMITED: Partial<Record<Variant, number>> = { obsidian: 1, gold: 50, glitch: 100, starlight: 100 }
/** Quick sell (developer, 2026-12-03): a copy sells back to the game for its rarity's price times its variant's
 *  QUICK_X. Everything but Obsidian since 2026-12-05. The server has the same tables and decides. */
// Common and Rare raised 2026-12-05 (developer: a standard pack should pay for the next one about 60-70% of the time when
// every card is quick sold, new-card Stamps included). Simulated over 1,000,000 packs, all places new: 65.5% pay back,
// 132 Stamps on average, median 117 (was 36%, 101, 79). Same table in web/src/data.ts.
export const QUICK_PRICE: Record<Tier, number> = { Common: 9, Rare: 20, Epic: 30, Legendary: 80, Mythic: 200 }
/** Quick sell multiplier by variant. Limited runs can be quick sold since 2026-12-05 (developer: "quick sell everything
 *  besides 1 of 1s"), priced by how rare they are; their number goes back to the place's run. Obsidian (1 of 1) can't. */
export const QUICK_X: Partial<Record<Variant, number>> = { reverse: 1.5, foil: 1.5, fullart: 2, etched: 2, starlight: 3, glitch: 5, gold: 10 }
export function quickPrice(tier: Tier, foil?: boolean, variant?: Variant | null): number | null {
  if (variant === 'obsidian') return null
  const x = variant ? QUICK_X[variant] ?? 2 : foil ? 1.5 : 1
  return Math.round(QUICK_PRICE[tier] * x)
}
export const VARIANT_LABEL = Object.fromEntries(VARIANTS.map((x) => [x.v, x.label])) as Record<Variant, string>
/** 0 for a plain card, higher for rarer variants (for sorting a pack worst first). */
export const variantRank = (v?: Variant | null) => (v ? VARIANTS.length - VARIANTS.findIndex((x) => x.v === v) : 0)
export function rollVariant(tier: Tier, rand: () => number): Variant | null {
  let x = rand()
  for (const { v, odds, tiers } of VARIANTS) {
    if (!tiers.includes(tier)) continue
    if (x < odds) return v
    x -= odds
  }
  return null
}
export const FOIL_ODDS = 1 / 20
export const FOIL_CAPS: Record<Tier, number | null> = { Common: null, Rare: null, Epic: null, Legendary: null, Mythic: null }

export type CardType = 'town' | 'nature' | 'built'
const TYPE_OF: Record<string, CardType> = { t: 'town', n: 'nature', b: 'built' }

export interface IndexCard {
  id: string
  label: string
  tier: Tier
  type: CardType
  region: string // ISO 3166-2 code, e.g. CA-QC
  lat: number
  lon: number
  kind: string
  image: string // path inside /export/, '' if none
  facts: Fact[] // up to three, most telling first
  num: number // collector number within the region (1 = most famous)
}

export type FactKey = 'population' | 'height_m' | 'elevation_m' | 'prominence_m' | 'length_km' | 'area_km2' | 'temp_c'
export interface Fact { key: FactKey; value: number }
const FACT_KEYS: Record<string, FactKey> = {
  p: 'population', h: 'height_m', e: 'elevation_m', r: 'prominence_m', l: 'length_km', a: 'area_km2', t: 'temp_c',
}
const parseFacts = (s: string): Fact[] =>
  s ? s.split(';').map((f) => ({ key: FACT_KEYS[f[0]], value: Number(f.slice(1)) })).filter((f) => f.key) : []

export interface Region { name: string; country: string; file: string; count?: number }

export interface Pool {
  cards: IndexCard[]
  byId: Map<string, IndexCard>
  byTier: Record<Tier, IndexCard[]>
  regions: Record<string, Region>
  countries: Record<string, string>
}

export interface CardDetail {
  id: string
  name: string
  label: string
  type: CardType
  kind: string
  region: string
  country: string
  lat: number
  lon: number
  rarity: Tier
  fame: number
  facts: Record<string, number | null>
  flavour?: { text: string; source: string; lang?: string; title?: string; url?: string; translated?: boolean }
  image?: { kind: 'photo' | 'minimap'; file: string; author?: string; licence?: string; licence_url?: string; page?: string }
}

type Row = [string, string, number, string, string, number, number, string, string, string?, number?]

// Where the card index, region files and photos live. Empty: this site (dev server). The live site sets
// VITE_ASSET_BASE to the Cloudflare R2 bucket (Decisions 2026-11-28: too big for Firebase Hosting's free transfer).
const ASSETS = (import.meta.env.VITE_ASSET_BASE ?? '').replace(/\/$/, '')
const INDEX_URL = ASSETS ? `${ASSETS}/data/index.json` : '/data/index.json'
const EXPORT_URL = `${ASSETS}/export/`

export async function loadPool(): Promise<Pool> {
  const res = await fetch(INDEX_URL)
  if (!res.ok) throw new Error('The card index did not load. Run `npm run dev` from web/ so it gets built.')
  const raw = (await res.json()) as { cards: Row[]; regions: Record<string, Region>; countries: Record<string, string> }
  const cards = raw.cards.map(([id, label, t, ty, region, lat, lon, kind, image, facts, num]): IndexCard => ({
    id, label, tier: TIERS[t], type: TYPE_OF[ty] ?? 'nature', region, lat, lon, kind, image,
    facts: parseFacts(facts ?? ''), num: num ?? 0,
  }))
  const byTier = Object.fromEntries(TIERS.map((t) => [t, [] as IndexCard[]])) as Record<Tier, IndexCard[]>
  for (const c of cards) byTier[c.tier].push(c)
  return { cards, byId: new Map(cards.map((c) => [c.id, c])), byTier, regions: raw.regions, countries: raw.countries }
}

const regionFiles = new Map<string, Promise<Map<string, CardDetail>>>()

export function loadDetail(pool: Pool, id: string): Promise<CardDetail | undefined> {
  const card = pool.byId.get(id)
  if (!card) return Promise.resolve(undefined)
  const file = pool.regions[card.region]?.file
  if (!file) return Promise.resolve(undefined)
  if (!regionFiles.has(file)) {
    regionFiles.set(file, fetch(`${EXPORT_URL}${file}`)
      .then((r) => r.json())
      .then((d: { cards: CardDetail[] }) => new Map(d.cards.map((c) => [c.id, c]))))
  }
  return regionFiles.get(file)!.then((m) => m.get(id))
}

export const imageUrl = (path: string) => (path ? `${EXPORT_URL}${path}` : '')

export function regionName(pool: Pool, code: string): string {
  return pool.regions[code]?.name ?? code
}

export function countryName(pool: Pool, code: string): string {
  const cc = pool.regions[code]?.country ?? code.slice(0, 2)
  return pool.countries[cc] ?? cc
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
