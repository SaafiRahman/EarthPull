// The pack shop (developer, 2026-12-03): packs bought with Stamps. The server (functions/src/packs.ts: PRICES, AREAS,
// MIN_COUNTRY_CARDS) has the same list and is the one that counts; keep the two in step.
import { countryName, type Pool } from './data'

export type PackSpec = { type: 'normal' } | { type: 'area'; id: string } | { type: 'country'; id: string } | { type: 'local' } | { type: 'premium' }
export const PRICES = { normal: 100, area: 100, country: 100, local: 150, premium: 300 } as const
export const AREAS: { id: string; name: string; blurb: string; codes: string[] }[] = [
  { id: 'central-america', name: 'Central America', blurb: 'Belize to Panama', codes: ['BZ', 'GT', 'SV', 'HN', 'NI', 'CR', 'PA'] },
  { id: 'caribbean', name: 'The Caribbean', blurb: 'Cuba to Curaçao', codes: ['CU', 'DO', 'HT', 'JM', 'BS', 'US-PR', 'VI', 'VG', 'TT', 'BB', 'LC', 'VC', 'GD', 'DM', 'AG', 'KN', 'AI', 'MS', 'KY', 'TC', 'AW', 'CW', 'BQ', 'SX', 'GP', 'MQ', 'BL', 'MF'] },
  { id: 'arctic', name: 'The Arctic', blurb: 'Greenland, Alaska and the Far North', codes: ['GL', 'US-AK', 'CA-YT', 'CA-NT', 'CA-NU'] },
  { id: 'europe', name: 'Europe', blurb: 'anywhere in Europe', codes: ['AD', 'AL', 'AT', 'AX', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FO', 'FR', 'GB', 'GG', 'GI', 'GR', 'HR', 'HU', 'IE', 'IM', 'IS', 'IT', 'JE', 'LI', 'LT', 'LU', 'LV', 'MC', 'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'RS', 'RU', 'SE', 'SI', 'SJ', 'SK', 'SM', 'UA', 'VA', 'XK'] },
  { id: 'british-isles', name: 'The British Isles', blurb: 'Britain, Ireland and the islands', codes: ['GB', 'IE', 'IM', 'JE', 'GG'] },
  { id: 'nordics', name: 'The Nordics', blurb: 'Norway to Finland, Iceland and Svalbard', codes: ['NO', 'SE', 'FI', 'DK', 'IS', 'FO', 'AX', 'SJ'] },
]
// Featured packs rotate (developer, 2026-12-03): SHOWN a day, moving one step at midnight UTC. Same list as the server.
export const ROTATION: ({ type: 'area' | 'country'; id: string })[] = [
  { type: 'country', id: 'US' }, { type: 'area', id: 'europe' }, { type: 'area', id: 'caribbean' },
  { type: 'country', id: 'FR' }, { type: 'country', id: 'CA' }, { type: 'area', id: 'british-isles' },
  { type: 'area', id: 'central-america' }, { type: 'country', id: 'DE' }, { type: 'country', id: 'MX' },
  { type: 'country', id: 'IT' }, { type: 'area', id: 'arctic' }, { type: 'area', id: 'nordics' },
]
export const SHOWN = 3
export const DAY_MS = 24 * 60 * 60 * 1000
export function rotation(now: number): { type: 'area' | 'country'; id: string }[] {
  const d = Math.floor(now / DAY_MS)
  return Array.from({ length: SHOWN }, (_, i) => ROTATION[(d + i) % ROTATION.length])
}
/** The pack photo (PACK_ARTS in Pack.tsx) for each featured pack. No Caribbean or Arctic photo yet: those borrow one. */
export const PACK_ART: Record<string, number> = {
  US: 2, CA: 4, MX: 1, 'central-america': 1, caribbean: 0, arctic: 3,
  FR: 5, DE: 6, IT: 7, 'british-isles': 8, nordics: 9, europe: 10,
}
const COUNTRY_BLURB: Record<string, string> = { US: 'the United States', CA: 'Canada', MX: 'Mexico', FR: 'France', DE: 'Germany', IT: 'Italy' }
/** A featured pack's name and line. */
export function featured(pool: Pool, r: { type: 'area' | 'country'; id: string }): { name: string; blurb: string } {
  if (r.type === 'area') { const a = AREAS.find((x) => x.id === r.id)!; return { name: a.name, blurb: `Five places from ${a.blurb}.` } }
  return { name: countryName(pool, `${r.id}-`), blurb: `Five places from ${COUNTRY_BLURB[r.id] ?? countryName(pool, `${r.id}-`)}.` }
}
