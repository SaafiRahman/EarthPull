// The card view (full redesign, 2026-12-03; design canvas "Card view"): a page beside the side rail. The card as large
// as the screen allows on the left, then its tags, name, region, facts, your copies and links, and on the real game the
// Market box (prices and selling). Phones: one column, the card first. Esc or the close button goes back.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CardFace, kindLabel, type Stamp } from './Card'
import { VARIANT_LABEL, countryName, quickPrice, loadDetail, regionName, type CardDetail, type IndexCard, type Pool, type Variant } from './data'
import type { Copy, OwnedCard } from './Collection'
import { SellBox } from './Market'
import { useMarket } from './marketData'
import { TIER_HEX } from './Survey'
import './pages.css'

const FACTS: [string, string, (v: number) => string][] = [
  ['population', 'Population', (v) => Math.round(v).toLocaleString('en-US')],
  ['elevation_m', 'Elevation', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['height_m', 'Height', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['prominence_m', 'Prominence', (v) => `${Math.round(v).toLocaleString('en-US')} m`],
  ['area_km2', 'Area', (v) => `${v.toLocaleString('en-US')} km²`],
  ['length_km', 'Length', (v) => `${v.toLocaleString('en-US')} km`],
  ['temp_c', 'Avg temp', (v) => `${v.toFixed(1)} °C`],
]
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

type Props = {
  pool: Pool; card: IndexCard; serial: number | null; foil?: boolean; variant?: Variant; stamp?: Stamp; copies?: number; onClose: () => void
  /** The real game: the player's copies of this card, so they can sell one (market, 2026-12-03) */ each?: Copy[]
  /** After a quick sell from the card view (the opening uses it to send the card to the Stamps counter) */ onSold?: (pullIds: string[], got: number) => void
  /** "Show on map": close and fly the globe there */ onMap?: () => void
  /** Every version you own of this place (plain, foil, each variant, local pulls), to swap between and pick which to
   *  sell (developer, 2026-12-05); `start` is the one opened */ versions?: OwnedCard[]; start?: string; stampFor?: (o: OwnedCard) => Stamp | undefined
}

/** A version's name: its finish, and Local or Hometown when it is one */
function versionLabel(o: OwnedCard): string {
  const finish = o.variant ? VARIANT_LABEL[o.variant] : o.foil ? 'Foil' : 'Plain'
  return o.local ? `${finish} · Local` : o.hometown ? `${finish} · Hometown` : finish
}

export function CardModal(props: Props) {
  const { pool, card, onClose, onMap, onSold, versions, stampFor } = props
  // The version on show: the one opened, until another is picked
  const [vk, setVk] = useState(props.start)
  const v = versions?.find((o) => o.key === vk)
  const { serial, foil, variant, copies, each } = v ? { serial: v.serial, foil: v.foil, variant: v.variant, copies: v.copies, each: v.each } : props
  const stamp = v ? stampFor?.(v) : props.stamp
  const many = versions && versions.length > 1
  const m = useMarket()
  const picker = many ? (
    <div className="cv-vers" role="group" aria-label="Your versions">
      <span className="cv-vers-h">Your versions</span>
      <div>
        {versions.map((o) => (
          <button key={o.key} className={`cv-ver press ${o.key === (v?.key ?? props.start) ? 'on' : ''}`} aria-pressed={o.key === (v?.key ?? props.start)} onClick={() => setVk(o.key)}>
            <i className={`od-sw od-sw-${o.variant ?? (o.foil ? 'foil' : 'plain')}`} aria-hidden />
            {versionLabel(o)}
            {o.copies > 1 ? <small>×{o.copies}</small> : o.serial != null ? <small>No. {o.serial.toLocaleString('en-US')}</small> : null}
          </button>
        ))}
      </div>
    </div>
  ) : null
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
  const region = regionName(pool, card.region), country = countryName(pool, card.region)
  const tier = TIER_HEX[card.tier]

  // In a portal on <body>: inside the Atlas (its own stacking context) the side rail covered the view's close button
  // (developer, 2026-12-03: "there's no X button")
  return createPortal(
    <div className="cv" role="dialog" aria-modal="true" aria-label={card.label}>
      <div className="cv-in">
        <div className="cv-card rise">
          <CardFace pool={pool} card={card} serial={serial} foil={foil} variant={variant} stamp={stamp} size="lg" />
        </div>

        <div className="cv-info rise">
          <div className="cv-tags">
            <span className="cv-tag" style={{ background: tier, borderColor: tier, color: card.tier === 'Rare' || card.tier === 'Epic' ? '#fff' : '#1c1d20' }}>{card.tier}</span>
            <span className="cv-tag">{kindLabel(card)}</span>
            {variant ? <span className="cv-tag cv-tag-special">{VARIANT_LABEL[variant]}</span> : null}
            {foil ? <span className="cv-tag cv-tag-foil">Foil</span> : null}
          </div>
          <h2>{card.label}</h2>
          <p className="cv-where">{region}{country && country !== region ? `, ${country}` : ''}</p>

          <dl className="cv-facts">
            {facts.map(([k, label, fmt]) => <div key={k}><dt>{label}</dt><dd>{fmt(detail!.facts[k] as number)}</dd></div>)}
            {serial != null ? <div><dt>Serial</dt><dd>No. {serial.toLocaleString('en-US')}</dd></div> : null}
            {stamp ? <div><dt>{`Local pull, ${stamp.place}`}</dt><dd>{date(stamp.date)}</dd></div> : null}
            {detail ? <div><dt>Fame</dt><dd>{detail.fame.toLocaleString('en-US')}</dd></div> : null}
          </dl>

          {detail?.flavour?.text ? (
            <p className="cv-flavour">{detail.flavour.text}{detail.flavour.translated ? <small> · translated</small> : null}</p>
          ) : !detail ? <p className="cv-flavour cv-muted">Loading details…</p> : null}

          {copies && copies > 1 ? <p className="cv-copies"><b>Your copies</b> {copies} of this {many ? 'version' : 'place'}</p> : null}

          <div className="cv-links">
            {onMap ? <button className="at-btn press" onClick={onMap}>Show on map</button> : null}
            {detail?.flavour?.url ? <a className="at-btn cv-link" href={detail.flavour.url} target="_blank" rel="noreferrer">Wikipedia</a> : null}
          </div>

          {detail ? (
            <p className="cv-credits">
              {img?.kind === 'photo' ? <>Photo: {img.author || 'unknown'}{img.licence ? `, ${img.licence}` : ''}{img.page ? <> · <a href={img.page} target="_blank" rel="noreferrer">Wikimedia Commons</a></> : null}</> : 'Mini-map drawn from Natural Earth'}
              {detail.flavour?.url ? <> · Text: Wikipedia, CC BY-SA 4.0</> : null}
            </p>
          ) : null}
        </div>

        {m && each?.length ? <div className="cv-side rise"><SellBox key={v?.key ?? props.start} cardId={card.id} copies={each} quick={quickPrice(card.tier, foil, variant)} onSold={onSold} versions={picker} /></div>
          : !m && versions?.length ? (
            // The browser demo has no other players, so nothing sells; the box still shows where selling lives (developer,
            // 2026-12-05: "there's no way to list things directly on the market from this menu")
            <div className="cv-side rise">
              <section className="sell" aria-label="Sell">
                <div className="sell-top"><h3 className="sell-h">Market</h3></div>
                {picker}
                <input disabled placeholder="Price" className="sell-in" aria-label="Price in Stamps" />
                <button disabled className="sell-go">List for sale</button>
                <p className="text-sm text-muted">This is the demo, so there are no other players to sell to. In the real game you list the version picked above here, or quick sell it for Stamps.</p>
              </section>
            </div>
          ) : null}
      </div>
      <button className="cv-close press" onClick={onClose} aria-label="Close">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
  , document.body)
}
