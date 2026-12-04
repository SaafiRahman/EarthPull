// The pack shop (developer, 2026-12-03): packs bought with Stamps. The server (functions/src/packs.ts: PRICES, AREAS,
// MIN_COUNTRY_CARDS) has the same list and is the one that counts; keep the two in step.
import { countryName, type Pool } from './data'

export type PackSpec = { type: 'normal' } | { type: 'area'; id: string } | { type: 'country'; id: string } | { type: 'local' } | { type: 'premium' }
export const PRICES = { normal: 100, area: 100, country: 100, local: 150, premium: 300 } as const
export const AREAS: { id: string; name: string; blurb: string; codes: string[] }[] = [
  { id: 'central-america', name: 'Central America', blurb: 'Belize to Panama', codes: ['BZ', 'GT', 'SV', 'HN', 'NI', 'CR', 'PA'] },
  { id: 'caribbean', name: 'The Caribbean', blurb: 'Cuba to Curaçao', codes: ['CU', 'DO', 'HT', 'JM', 'BS', 'US-PR', 'VI', 'VG', 'TT', 'BB', 'LC', 'VC', 'GD', 'DM', 'AG', 'KN', 'AI', 'MS', 'KY', 'TC', 'AW', 'CW', 'NL', 'FR', 'BL', 'MF'] },
  { id: 'arctic', name: 'The Arctic', blurb: 'Greenland, Alaska and the Far North', codes: ['GL', 'US-AK', 'CA-YT', 'CA-NT', 'CA-NU'] },
]
// Featured packs rotate (developer, 2026-12-03): SHOWN a day, moving one step at midnight UTC. Same list as the server.
export const ROTATION: ({ type: 'area' | 'country'; id: string })[] = [
  { type: 'country', id: 'US' }, { type: 'area', id: 'caribbean' }, { type: 'country', id: 'CA' },
  { type: 'area', id: 'central-america' }, { type: 'country', id: 'MX' }, { type: 'area', id: 'arctic' },
]
export const SHOWN = 3
export const DAY_MS = 24 * 60 * 60 * 1000
export function rotation(now: number): { type: 'area' | 'country'; id: string }[] {
  const d = Math.floor(now / DAY_MS)
  return Array.from({ length: SHOWN }, (_, i) => ROTATION[(d + i) % ROTATION.length])
}
/** The pack photo (PACK_ARTS in Pack.tsx) for each featured pack. No Caribbean or Arctic photo yet: those borrow one. */
export const PACK_ART: Record<string, number> = { US: 2, CA: 4, MX: 1, 'central-america': 1, caribbean: 0, arctic: 3 }
const COUNTRY_BLURB: Record<string, string> = { US: 'the United States', CA: 'Canada', MX: 'Mexico' }
/** A featured pack's name and line. */
export function featured(pool: Pool, r: { type: 'area' | 'country'; id: string }): { name: string; blurb: string } {
  if (r.type === 'area') { const a = AREAS.find((x) => x.id === r.id)!; return { name: a.name, blurb: `Five places from ${a.blurb}.` } }
  return { name: countryName(pool, `${r.id}-`), blurb: `Five places from ${COUNTRY_BLURB[r.id] ?? countryName(pool, `${r.id}-`)}.` }
}
