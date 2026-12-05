// The Atlas's Every card glossary: the side panel for a place you haven't found (or sold), laid out as the "side panel"
// mock the developer picked (2026-12-05): the card big, greyed like in the grid; what the market says about it (copies
// for sale and the cheapest, the last sale, open requests); Request this (the request form, Requests.tsx), Buy the
// cheapest, Show on map. The browser demo has no market, so it only shows the card.
import { useEffect, useState, type CSSProperties } from 'react'
import { CardFace } from './Card'
import type { OwnedCard } from './Collection'
import { regionName, type Pool } from './data'
import type { GameState } from './game'
import { Cost, TwoStep } from './Market'
import { useCardDemand, useCardPrices, useMarket, type MarketCtx } from './marketData'
import { PostForm } from './Requests'
import { TIER_HEX } from './Survey'
import './trades.css'

export function Glossary({ pool, o, state, onClose, onMap }: { pool: Pool; o: OwnedCard; state: GameState; onClose: () => void; onMap: () => void }) {
  const m = useMarket()
  const [asking, setAsking] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && !asking && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose, asking])
  const c = o.card
  return (
    <aside className="gl-pane rise" aria-label={`${c.label}, not in your collection`} style={{ '--t': TIER_HEX[c.tier] } as CSSProperties}>
      <button className="gl-x press" onClick={onClose} aria-label="Close">×</button>
      <div className="gl-card"><CardFace pool={pool} card={c} serial={null} size="md" /></div>
      <h2>{c.label}</h2>
      <p className="gl-what"><em>{c.tier}</em> · {regionName(pool, c.region)} · {o.gone ? 'you sold yours' : 'not found yet'}</p>
      {m ? <Market cardId={c.id} m={m} onAsk={() => setAsking(true)} onDone={setMsg} /> : <p className="mk-small gl-demo">Sign in to request it or buy it from other players.</p>}
      {msg ? <p className="mk-note gl-msg" role="status">{msg}</p> : null}
      <button className="mk-ghost press gl-wide" onClick={onMap}>Show on map</button>
      {asking && m ? <PostForm pool={pool} m={m} owned={state.owned} start={{ cardId: c.id }} onClose={(s) => { setAsking(false); if (s) setMsg(`${s} It's on the Market's Requests tab.`) }} /> : null}
    </aside>
  )
}

function Market({ cardId, m, onAsk, onDone }: { cardId: string; m: MarketCtx; onAsk: () => void; onDone: (s: string) => void }) {
  const prices = useCardPrices(cardId)
  const demand = useCardDemand(cardId)
  const low = prices?.lowest
  const mine = low?.sellerUid === m.uid
  return (
    <>
      <div className="gl-facts">
        {!prices || !demand ? <span>Loading the market…</span> : (
          <>
            <span>{demand.forSale ? <><b>{demand.forSale}{demand.forSale >= 50 ? '+' : ''} for sale</b>, cheapest <Cost n={low!.price} /></> : 'Nobody is selling it right now'}
              {prices.sales[0] ? <> · last sold for <Cost n={prices.sales[0].price} /></> : null}</span>
            <span>{demand.requests ? `${demand.requests} open ${demand.requests === 1 ? 'request' : 'requests'} for it` : 'No open requests for it'}</span>
          </>
        )}
      </div>
      <button className="mk-cta press gl-wide" onClick={onAsk}>Request this</button>
      {low && !mine ? (
        <TwoStep className="mk-ghost press gl-wide" label={<>Buy the cheapest · <Cost n={low.price} /></>} confirm={m.stamps < low.price ? 'Not enough Stamps' : 'Tap again to buy'}
          disabled={m.stamps < low.price}
          onGo={async () => { try { await m.calls.buy(low.id); onDone('Bought. It’s in your Atlas now.') } catch (e) { onDone((e as Error).message) } }} />
      ) : null}
    </>
  )
}
