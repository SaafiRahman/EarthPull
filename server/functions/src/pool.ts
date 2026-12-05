// The card pool on the server: the same compact index the web demo uses (web/scripts/build-index.mjs), loaded once
// per function instance. It ships inside the functions folder (pool/index.json, copied at build time); POOL_FILE
// overrides it.
import { readFileSync } from 'node:fs'

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'] as const
export type Tier = (typeof TIERS)[number]

// Game rules (Decisions 2026-11-26 and 2026-12-02, same as web/src/data.ts):
// - No tier is limited: every card can keep dropping (Mythics were 1 of 1 until 2026-12-02). CAPS stays so a
//   limited card could come back later.
// - Rare, Epic, Legendary and Mythic copies are numbered in pull order; foils are numbered as their own run.
//   Commons (plain or foil) are not numbered.
// - Any card can come out foil, 1 in 20 (Mythics too since 2026-12-02).
// - Variants (full redesign, 2026-12-03): one roll per card, at most one variant, odds below. Foil keeps its own
//   numbered run; the others share the plain run. Obsidian is 1 of 1: one copy of each place ever (oneOfOne/{cardId}),
//   unnumbered. Breakout was retired 2026-12-03; old Breakout pulls keep their flag and show as plain cards.
// - Limited runs (developer, 2026-12-03): Gold 1 of 50, Glitched and Starlight 1 of 100, per place, numbered as their
//   own run (limited/{cardId}~{variant}). When a run is full the card comes out plain. Every variant can land on every
//   rarity (before: Gold Legendary and up, Etched and Full art Epic and up, Reverse foil Epic and down).
// - Quick sell (developer, 2026-12-03): any copy sells back for a small fixed price, QUICK_PRICE by rarity, x2 for a
//   variant, x1.5 for Foil and Reverse foil (QUICK_X). Since 2026-12-05 everything but Obsidian can be quick sold, and a
//   numbered copy's number goes back for the next player who pulls that place (packs.ts, mint and claimLimited).
export const CAPS: Record<Tier, number | null> = { Common: null, Rare: null, Epic: null, Legendary: null, Mythic: null }
export const NUMBERED: Record<Tier, boolean> = { Common: false, Rare: true, Epic: true, Legendary: true, Mythic: true }
// Mythic odds doubled 2026-12-05 (developer: Mythics don't need to be that rare now that Obsidian is the 1 of 1), from Common
export const ODDS: Record<Tier, number> = { Common: 0.699, Rare: 0.22, Epic: 0.065, Legendary: 0.014, Mythic: 0.002 }
// The premium pack (developer, 2026-12-03): dearer, about three times the chance of anything rare. Same table in web/src/data.ts.
export const PREMIUM_ODDS: Record<Tier, number> = { Common: 0.395, Rare: 0.4, Epic: 0.15, Legendary: 0.045, Mythic: 0.01 }
export const canBeFoil = (_t: Tier) => true
export type Variant = 'foil' | 'reverse' | 'etched' | 'starlight' | 'fullart' | 'glitch' | 'gold' | 'obsidian'
const ALL: Tier[] = [...TIERS]
/** Rarest first (also their rank in a pack). Same table as web/src/data.ts. */
export const VARIANTS: { v: Variant; odds: number; tiers: Tier[] }[] = [
  { v: 'obsidian', odds: 1 / 20000, tiers: ALL },
  { v: 'gold', odds: 1 / 10000, tiers: ALL },
  { v: 'glitch', odds: 1 / 2000, tiers: ALL },
  { v: 'starlight', odds: 1 / 400, tiers: ALL },
  { v: 'etched', odds: 1 / 200, tiers: ALL },
  { v: 'fullart', odds: 1 / 150, tiers: ALL },
  { v: 'foil', odds: 1 / 20, tiers: ALL },
  { v: 'reverse', odds: 1 / 8, tiers: ALL },
]
/** Copies of each place a limited variant can ever have. Obsidian's one copy is claimed in oneOfOne/{cardId}. */
export const LIMITED: Partial<Record<Variant, number>> = { obsidian: 1, gold: 50, glitch: 100, starlight: 100 }
// Common and Rare raised 2026-12-05 (developer: a standard pack should pay for the next one about 60-70% of the time when
// every card is quick sold, new-card Stamps included). Simulated over 1,000,000 packs, all places new: 65.5% pay back,
// 132 Stamps on average, median 117 (was 36%, 101, 79). Same table in web/src/data.ts.
export const QUICK_PRICE: Record<Tier, number> = { Common: 9, Rare: 20, Epic: 30, Legendary: 80, Mythic: 200 }
/** Quick sell multiplier by variant. Limited runs can be quick sold since 2026-12-05 (developer: "quick sell everything
 *  besides 1 of 1s"), priced by how rare they are; their number goes back to the place's run. Obsidian (1 of 1) can't. */
export const QUICK_X: Partial<Record<Variant, number>> = { reverse: 1.5, foil: 1.5, fullart: 2, etched: 2, starlight: 3, glitch: 5, gold: 10 }
/** What a copy quick sells for, or null if it can't be (an Obsidian 1 of 1). */
export function quickPrice(tier: Tier, foil?: boolean, variant?: Variant | null): number | null {
  if (variant === 'obsidian') return null
  const x = variant ? QUICK_X[variant] ?? 2 : foil ? 1.5 : 1
  return Math.round(QUICK_PRICE[tier] * x)
}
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

export interface PoolCard {
  id: string; tier: Tier; lat: number; lon: number; region: string
  country?: string // from the index's region table when it differs from the region's prefix (US-PR is Puerto Rico)
  reach?: number // towns: rough radius in km, from the town's area (or population), for "which town am I in"
}
export interface Pool { byId: Map<string, PoolCard>; byTier: Record<Tier, PoolCard[]>; cards: PoolCard[] }

// [id, label, tier, type, region, lat, lon, kind, image, facts, num]
type Row = [string, string, number, string, string, number, number, ...unknown[]]

export function makePool(cards: PoolCard[]): Pool {
  const byTier = Object.fromEntries(TIERS.map((t) => [t, [] as PoolCard[]])) as Record<Tier, PoolCard[]>
  for (const c of cards) byTier[c.tier].push(c)
  return { cards, byId: new Map(cards.map((c) => [c.id, c])), byTier }
}

/** A town's rough radius in km: from its area when known (a circle of that area), else from its population (a city
 *  of 150,000 is about 9 km across the middle), never under 1.5 km. Facts come as "p144576;e350;a212". */
export function townReach(facts: string): number {
  const f = Object.fromEntries(facts.split(';').filter(Boolean).map((x) => [x[0], Number(x.slice(1))]))
  // Capped at 20 km: some municipalities are huge on paper (Halifax's covers 5,490 km^2, a 42 km radius)
  if (f.a > 0) return Math.min(20, Math.max(1.5, Math.sqrt(f.a / Math.PI)))
  if (f.p > 0) return Math.max(1.5, 0.025 * Math.sqrt(f.p))
  return 1.5
}

export function poolFromIndex(json: { cards: Row[]; regions?: Record<string, { country?: string }> }): Pool {
  return makePool(json.cards.map(([id, , t, type, region, lat, lon, , , facts]) => ({
    id, tier: TIERS[t], lat, lon, region, ...(json.regions?.[region]?.country && json.regions[region].country !== region.split('-')[0] ? { country: json.regions[region].country } : {}), ...(type === 't' ? { reach: townReach(String(facts ?? '')) } : {}),
  })))
}

let cached: Pool | null = null
export function loadPool(): Pool {
  if (!cached) {
    // The copy made by scripts/copy-pool.mjs at build time (deployed with the functions); POOL_FILE overrides it
    const file = process.env.POOL_FILE ?? new URL('../../pool/index.json', import.meta.url)
    cached = poolFromIndex(JSON.parse(readFileSync(file, 'utf8')))
  }
  return cached
}

/** A card's rarity now. Copies keep the tier they were pulled at, but a card can be promoted (2026-12-05: every big
 *  province or state got a Mythic), so prices and listings go by the pool, and only fall back to the stored tier. */
export function tierNow(cardId: unknown, stored: unknown): Tier {
  let t: Tier | undefined
  try { t = typeof cardId === 'string' ? loadPool().byId.get(cardId)?.tier : undefined } catch { /* no pool file: the stored tier */ }
  return t ?? (stored as Tier)
}
