// The card pool on the server: the same compact index the web demo uses (web/scripts/build-index.mjs), loaded once
// per function instance. It ships inside the functions folder (pool/index.json, copied at build time); POOL_FILE
// overrides it.
import { readFileSync } from 'node:fs'

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'] as const
export type Tier = (typeof TIERS)[number]

// Game rules (Decisions 2026-11-26, same as web/src/data.ts):
// - Only Mythics are limited: one copy each, never foil. Every other tier is unlimited.
// - Rare, Epic, Legendary and Mythic copies are numbered in pull order; foils are numbered as their own run.
//   Commons (plain or foil) are not numbered.
// - Any card but a Mythic can come out foil, 1 in 20.
export const CAPS: Record<Tier, number | null> = { Common: null, Rare: null, Epic: null, Legendary: null, Mythic: 1 }
export const NUMBERED: Record<Tier, boolean> = { Common: false, Rare: true, Epic: true, Legendary: true, Mythic: true }
export const ODDS: Record<Tier, number> = { Common: 0.7, Rare: 0.22, Epic: 0.065, Legendary: 0.014, Mythic: 0.001 }
export const FOIL_ODDS = 0.05
export const canBeFoil = (t: Tier) => t !== 'Mythic'

export interface PoolCard { id: string; tier: Tier; lat: number; lon: number; region: string }
export interface Pool { byId: Map<string, PoolCard>; byTier: Record<Tier, PoolCard[]>; cards: PoolCard[] }

// [id, label, tier, type, region, lat, lon, kind, image, facts, num]
type Row = [string, string, number, string, string, number, number, ...unknown[]]

export function makePool(cards: PoolCard[]): Pool {
  const byTier = Object.fromEntries(TIERS.map((t) => [t, [] as PoolCard[]])) as Record<Tier, PoolCard[]>
  for (const c of cards) byTier[c.tier].push(c)
  return { cards, byId: new Map(cards.map((c) => [c.id, c])), byTier }
}

export function poolFromIndex(json: { cards: Row[] }): Pool {
  return makePool(json.cards.map(([id, , t, , region, lat, lon]) => ({ id, tier: TIERS[t], lat, lon, region })))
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
