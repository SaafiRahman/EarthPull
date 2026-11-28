import { useEffect, useState } from 'react'
import { CardFace, type Stamp } from './Card'
import { countryName, loadDetail, type CardDetail, type IndexCard, type Pool } from './data'

const FACTS: [string, string, (v: number) => string][] = [
  ['population', 'Population', (v) => Math.round(v).toLocaleString('en-US')],
  ['elevation_m', 'Elevation', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['height_m', 'Height', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['prominence_m', 'Prominence', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['area_km2', 'Area', (v) => `${v.toLocaleString('en-US')} km²`],
  ['length_km', 'Length', (v) => `${v.toLocaleString('en-US')} km`],
  ['temp_c', 'Avg temp', (v) => `${v.toFixed(1)} °C`],
]

export function CardModal({ pool, card, serial, foil, stamp, copies, onClose }: {
  pool: Pool; card: IndexCard; serial: number | null; foil?: boolean; stamp?: Stamp; copies?: number; onClose: () => void
}) {
  const [detail, setDetail] = useState<CardDetail | undefined>()
  useEffect(() => {
    let live = true
    loadDetail(pool, card.id).then((d) => live && setDetail(d))
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => { live = false; window.removeEventListener('keydown', esc) }
  }, [pool, card.id, onClose])

  const facts = detail ? FACTS.filter(([k]) => detail.facts?.[k] != null) : []
  const img = detail?.image
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ground/80 p-0 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={card.label}
        className="rise flex max-h-[100dvh] w-full max-w-3xl flex-col lg:max-w-5xl overflow-hidden rounded-t-2xl border border-line bg-panel sm:max-h-[92vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto p-5 sm:flex-row lg:gap-8 lg:p-8">
          <div className="mx-auto aspect-[5/7] w-[min(78vw,(100dvh-170px)*5/7)] shrink-0 sm:w-64 lg:w-[min(26rem,calc((92vh-200px)*5/7))]">
            <CardFace pool={pool} card={card} serial={serial} foil={foil} stamp={stamp} size="lg" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 lg:gap-6 lg:py-2">
            <div>
              <h2 className="font-display text-2xl font-semibold text-balance lg:text-4xl">{card.label}</h2>
              <p className="text-sm text-muted lg:mt-1 lg:text-lg">
                {countryName(pool, card.region)}{copies && copies > 1 ? ` · you own ${copies} copies` : ''}
              </p>
              {foil || stamp ? (
                <p className="mt-1 text-sm font-semibold lg:text-base">
                  {foil ? <span className="mr-3 bg-[linear-gradient(115deg,#ff7ac6,#ffd36e,#6effd8,#7aa8ff)] bg-clip-text text-transparent">Foil</span> : null}
                  {stamp ? <span className={stamp.kind === 'local' ? 'text-local' : 'text-teal'}>
                    {stamp.kind === 'local' ? `Local pull in ${stamp.place}` : `Hometown card (${stamp.place})`}, {new Date(stamp.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span> : null}
                </p>
              ) : null}
            </div>
            {detail?.flavour?.text ? (
              <p className="leading-relaxed lg:text-xl">
                {detail.flavour.text}
                {detail.flavour.translated ? <span className="ml-2 text-xs uppercase tracking-wider text-muted">translated</span> : null}
              </p>
            ) : null}
            {facts.length ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {facts.map(([k, label, fmt]) => (
                  <div key={k}>
                    <dt className="text-[11px] uppercase tracking-wider text-muted lg:text-xs">{label}</dt>
                    <dd className="font-semibold tabular-nums lg:text-2xl">{fmt(detail!.facts[k] as number)}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-muted lg:text-xs">Fame</dt>
                  <dd className="font-semibold tabular-nums lg:text-2xl">{detail!.fame.toLocaleString('en-US')}</dd>
                </div>
              </dl>
            ) : null}
            {detail ? (
              <div className="mt-auto flex flex-col gap-1 text-xs text-muted lg:text-sm">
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
          </div>
        </div>
        <div className="shrink-0 border-t border-line bg-panel p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:border-0 sm:p-5 sm:pt-0 lg:px-8 lg:pb-8">
          <button onClick={onClose} className="w-full rounded-xl border border-line py-2.5 font-semibold text-muted hover:text-ink">Close</button>
        </div>
      </div>
    </div>
  )
}
