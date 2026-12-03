import { useEffect, useState } from 'react'
import { CardFace, type Stamp } from './Card'
import { TIERS, countryName, loadDetail, type CardDetail, type IndexCard, type Pool } from './data'
import type { Copy } from './Collection'
import { SellBox } from './Market'

const FACTS: [string, string, (v: number) => string][] = [
  ['population', 'Population', (v) => Math.round(v).toLocaleString('en-US')],
  ['elevation_m', 'Elevation', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['height_m', 'Height', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['prominence_m', 'Prominence', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['area_km2', 'Area', (v) => `${v.toLocaleString('en-US')} km²`],
  ['length_km', 'Length', (v) => `${v.toLocaleString('en-US')} km`],
  ['temp_c', 'Avg temp', (v) => `${v.toFixed(1)} °C`],
]

// Wide screens get the full-screen view (developer, 2026-11-28): the card in the middle as large as the screen allows,
// the info beside it. It needs room for a column of text on each side of the card, hence the width and shape check.
const WIDE = '(min-width: 1200px) and (min-aspect-ratio: 4/3)'
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  useEffect(() => {
    const m = window.matchMedia(WIDE), f = () => setWide(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return wide
}

type Props = {
  pool: Pool; card: IndexCard; serial: number | null; foil?: boolean; breakout?: boolean; stamp?: Stamp; copies?: number; onClose: () => void
  /** The real game: the player's copies of this card, so they can sell one (market, 2026-12-03) */ each?: Copy[]
}

export function CardModal({ pool, card, serial, foil, breakout, stamp, copies, onClose, each }: Props) {
  const [detail, setDetail] = useState<CardDetail | undefined>()
  useEffect(() => {
    let live = true
    loadDetail(pool, card.id).then((d) => live && setDetail(d))
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => { live = false; window.removeEventListener('keydown', esc) }
  }, [pool, card.id, onClose])
  const wide = useWide()
  const info = <>
    <Info pool={pool} card={card} foil={foil} breakout={breakout} stamp={stamp} copies={copies} detail={detail} big={wide} />
    {each?.length ? <SellBox cardId={card.id} copies={each} /> : null}
  </>

  if (wide) {
    return (
      <div className={`cm-full ${breakout && TIERS.indexOf(card.tier) >= 2 ? 'cm-bo' : ''} fixed inset-0 z-50 flex items-center justify-center bg-ground/90 backdrop-blur-md`} onClick={onClose}
        role="dialog" aria-modal="true" aria-label={card.label}>
        <div className="cm-card rise aspect-[5/7]" onClick={(e) => e.stopPropagation()}>
          <CardFace pool={pool} card={card} serial={serial} foil={foil} breakout={breakout} stamp={stamp} size="lg" />
        </div>
        <div className="cm-info rise" onClick={(e) => e.stopPropagation()}>{info}</div>
        <button onClick={onClose} aria-label="Close"
          className="absolute right-5 top-5 grid h-11 w-11 place-items-center rounded-full border border-line bg-panel/80 text-muted hover:text-ink">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
        <p className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 text-xs text-muted">Click anywhere or press Esc to close</p>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ground/80 p-0 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={card.label}
        className="rise flex max-h-[100dvh] w-full max-w-3xl flex-col lg:max-w-5xl overflow-hidden rounded-t-2xl border border-line bg-panel sm:max-h-[92vh] sm:rounded-2xl max-sm:h-[100dvh] max-sm:rounded-none max-sm:border-0 max-sm:bg-[#140a0e]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto p-5 max-sm:px-3 max-sm:pt-[max(.75rem,env(safe-area-inset-top))] max-sm:pb-4 sm:flex-row lg:gap-8 lg:p-8">
          <div className="mx-auto aspect-[5/7] w-[min(94vw,(100dvh-110px)*5/7)] shrink-0 sm:w-64 lg:w-[min(26rem,calc((92vh-200px)*5/7))]">
            <CardFace pool={pool} card={card} serial={serial} foil={foil} breakout={breakout} stamp={stamp} size="lg" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 lg:gap-6 lg:py-2">{info}</div>
        </div>
        <div className="shrink-0 border-t border-line bg-panel p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:border-0 sm:p-5 sm:pt-0 lg:px-8 lg:pb-8">
          <button onClick={onClose} className="w-full rounded-xl border border-line py-2.5 font-semibold text-muted hover:text-ink">Close</button>
        </div>
      </div>
    </div>
  )
}

/** Name, country, variants, the Wikipedia line, facts and credits. `big` for the full-screen view. */
function Info({ pool, card, foil, breakout, stamp, copies, detail, big }: Omit<Props, 'serial' | 'onClose'> & { detail?: CardDetail; big: boolean }) {
  const facts = detail ? FACTS.filter(([k]) => detail.facts?.[k] != null) : []
  const img = detail?.image
  return (
    <>
      <div>
        <h2 className={`font-display font-semibold text-balance ${big ? 'text-5xl leading-tight' : 'text-2xl lg:text-4xl'}`}>{card.label}</h2>
        <p className={`text-muted ${big ? 'mt-2 text-xl' : 'text-sm lg:mt-1 lg:text-lg'}`}>
          {countryName(pool, card.region)}{copies && copies > 1 ? ` · you own ${copies} copies` : ''}
        </p>
        {foil || breakout || stamp ? (
          <p className={`mt-1 font-semibold ${big ? 'text-lg' : 'text-sm lg:text-base'}`}>
            {breakout ? <span className="mr-3 text-[#f6dc95]">Breakout</span> : null}
            {foil ? <span className="mr-3 bg-[linear-gradient(115deg,#ff7ac6,#ffd36e,#6effd8,#7aa8ff)] bg-clip-text text-transparent">Foil</span> : null}
            {stamp ? <span className={stamp.kind === 'local' ? 'text-local' : 'text-teal'}>
              {stamp.kind === 'local' ? `Local pull in ${stamp.place}` : `Hometown card (${stamp.place})`}, {new Date(stamp.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span> : null}
          </p>
        ) : null}
      </div>
      {detail?.flavour?.text ? (
        <p className={`leading-relaxed ${big ? 'text-2xl' : 'lg:text-xl'}`}>
          {detail.flavour.text}
          {detail.flavour.translated ? <span className="ml-2 text-xs uppercase tracking-wider text-muted">translated</span> : null}
        </p>
      ) : null}
      {facts.length ? (
        <dl className={`grid gap-x-4 gap-y-3 ${big ? 'grid-cols-2' : 'grid-cols-2 gap-y-2 sm:grid-cols-3'}`}>
          {facts.map(([k, label, fmt]) => (
            <div key={k}>
              <dt className={`uppercase tracking-wider text-muted ${big ? 'text-sm' : 'text-[11px] lg:text-xs'}`}>{label}</dt>
              <dd className={`font-semibold tabular-nums ${big ? 'text-3xl' : 'lg:text-2xl'}`}>{fmt(detail!.facts[k] as number)}</dd>
            </div>
          ))}
          <div>
            <dt className={`uppercase tracking-wider text-muted ${big ? 'text-sm' : 'text-[11px] lg:text-xs'}`}>Fame</dt>
            <dd className={`font-semibold tabular-nums ${big ? 'text-3xl' : 'lg:text-2xl'}`}>{detail!.fame.toLocaleString('en-US')}</dd>
          </div>
        </dl>
      ) : null}
      {detail ? (
        <div className={`flex flex-col gap-1 text-muted ${big ? 'mt-4 text-sm' : 'mt-auto text-xs lg:text-sm'}`}>
          {img?.kind === 'photo' ? (
            <span>
              Photo: {img.author || 'unknown'}{img.licence ? `, ${img.licence}` : ''}
              {img.page ? <> · <a className="text-accent underline" href={img.page} target="_blank" rel="noreferrer">Wikimedia Commons</a></> : null}
            </span>
          ) : <span>Mini-map drawn from Natural Earth</span>}
          {detail.flavour?.url ? (
            <span>Text: <a className="text-accent underline" href={detail.flavour.url} target="_blank" rel="noreferrer">Wikipedia</a>, CC BY-SA 4.0</span>
          ) : null}
        </div>
      ) : <p className="text-sm text-muted">Loading details…</p>}
    </>
  )
}
