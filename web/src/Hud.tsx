// The main screen around the globe (full redesign, 2026-12-03; mock-ups: Screens page, "B2" and "Phone"):
// a side rail with every section (a tab bar along the bottom on phones), progress and Stamps top right, and the
// latest finds bottom right. The free pack and local pack panels on the left are in PackScreen. Styles in hud.css.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { LogoMark } from './CardBack'
import type { OwnedCard } from './Collection'
import { TIERS, imageUrl, type Tier } from './data'
import { EFFECTS, EFFECTS_LABEL, setEffects, useEffectsSetting } from './effects'
import { setGlobe, useGlobe } from './globeSetting'
import { TIER_HEX } from './Survey'
import { isMuted, onMuteChange, setMuted } from './sfx'
import { LegalRows } from './Legal'

export type Section = 'map' | 'atlas' | 'packs' | 'market' | 'achievements' | 'profile'

const ICONS: Record<Section, string> = {
  map: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18',
  atlas: 'M5 5h12v16H5zM9 2h12v16',
  packs: 'M6 3h12v18H6zM6 8h12',
  market: 'M4 10h16l-1.5-5h-13zM5 10v10h14V10M10 20v-5h4v5',
  achievements: 'M12 9a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM8.5 10.2 6 3h4l2 5M15.5 10.2 18 3h-4l-2 5M12 12.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z',
  profile: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21c1-4.5 4.5-6 8-6s7 1.5 8 6',
}
const LABEL: Record<Section, string> = { map: 'Map', atlas: 'Atlas', packs: 'Packs', market: 'Market', achievements: 'Awards', profile: 'Profile' }

export function Icon({ name, className = 'h-ico' }: { name: Section; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden><path d={ICONS[name]} /></svg>
}

/** Every section in one fixed place: a rail on the left, a tab bar along the bottom on phones. */
export function SideRail({ active, go, hide, extra, onSettings }: { active: Section; go: (s: Section) => void; hide?: Section[]; /** at the foot (the bell) */ extra?: ReactNode
  /** Settings sits at the rail's foot on desktop (developer, 2026-12-05: too many things in the top right); phones have it in the top bar */ onSettings?: () => void }) {
  const items = (Object.keys(LABEL) as Section[]).filter((s) => !hide?.includes(s))
  return (
    <nav className="h-rail" aria-label="Sections">
      <LogoMark className="h-rail-logo" />
      {items.map((s) => (
        <button key={s} className={`h-rail-item ${active === s ? 'is-on' : ''}`} aria-current={active === s ? 'page' : undefined} onClick={() => go(s)}>
          <Icon name={s} />{LABEL[s]}
        </button>
      ))}
      {extra || onSettings ? (
        <div className="h-rail-foot">
          {onSettings ? <button className="h-rail-item h-rail-set" onClick={onSettings} aria-haspopup="dialog"><GearIcon size={22} />Settings</button> : null}
          {extra}
        </div>
      ) : null}
    </nav>
  )
}

/** The Stamps balance: always visible, and it leads to the pack shop. */
/** A postage stamp: perforated paper edge, a blue field with the survey summit and contour lines. */
export function StampIcon({ className = '' }: { className?: string }) {
  const holes = [3, 8, 13, 18, 23].flatMap((v) => [[v, 0], [v, 30]]).concat([5, 10, 15, 20, 25].flatMap((v) => [[0, v], [26, v]]))
  return (
    <svg viewBox="0 0 26 30" className={`h-stamp-ico ${className}`} aria-hidden>
      <defs><mask id="stamp-perf"><rect width="26" height="30" fill="#fff" />{holes.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.6" fill="#000" />)}</mask></defs>
      <rect width="26" height="30" fill="#ececea" mask="url(#stamp-perf)" />
      <rect x="4" y="4" width="18" height="22" fill="#4f8ef7" />
      <path d="M6 22c3-5 5-7 7-7s4 2 7 7M8 25c2-3 3.5-4.5 5-4.5s3 1.5 5 4.5" fill="none" stroke="#cfe0ff" strokeWidth="1" />
      <path d="M10 15l3-6 3 6z" fill="#1c1d20" />
    </svg>
  )
}

export function StampsChip({ stamps, onClick }: { stamps: number; onClick: () => void }) {
  return (
    <button className="h-stamps press" onClick={onClick} title="Spend Stamps in the pack shop">
      <StampIcon />
      <b className="tabular-nums">{stamps.toLocaleString('en-US')}</b><span className="sr-only">Stamps</span>
    </button>
  )
}

/** How much of North America is found, as one bar split by rarity. */
export function Progress({ found, counts, total = 86371 }: { found: number; counts: Record<Tier, number>; total?: number }) {
  const sum = Math.max(1, TIERS.reduce((a, t) => a + counts[t], 0))
  let at = 0
  const stops = TIERS.map((t) => { const from = at; at += (counts[t] / sum) * 100; return `${TIER_HEX[t]} ${from}% ${at}%` }).join(',')
  return (
    <div className="h-progress">
      <div><b className="tabular-nums">{found.toLocaleString('en-US')}</b><span>of {total.toLocaleString('en-US')} places found</span></div>
      <i aria-hidden><i style={{ width: `${Math.max(2, Math.min(100, (found / total) * 100 * 40))}%`, background: `linear-gradient(90deg,${stops})` }} /></i>
    </div>
  )
}

/** The five newest places, as small cards; a click opens the card. */
export function LatestFinds({ owned, onOpen, onAtlas }: { owned: OwnedCard[]; onOpen: (o: OwnedCard) => void; onAtlas: () => void }) {
  const latest = [...owned].sort((a, b) => b.at - a.at).slice(0, 5)
  if (!latest.length) return null
  return (
    <section className="h-latest h-panel" aria-label="Latest finds">
      <div><b>Latest finds</b><button onClick={onAtlas}>Open the Atlas</button></div>
      <ul>
        {latest.map((o) => (
          <li key={o.key}>
            <button className="h-mini press" style={{ '--c': TIER_HEX[o.card.tier] } as CSSProperties} onClick={() => onOpen(o)} title={`${o.card.label} (${o.card.tier})`}>
              <i />{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : <span />}<b />
              <span className="sr-only">{o.card.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Sound and effects, the first part of the Profile page (stats and milestones come with it later). */
/** A gear: Settings (the first icon, 2026-12-05, read as a sun or brightness to the developer). */
export function GearIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M10.3 2.6h3.4l.5 2.6c.6.2 1.2.5 1.7.9l2.5-.9 1.7 2.9-2 1.7c.1.6.1 1.3 0 1.9l2 1.7-1.7 2.9-2.5-.9c-.5.4-1.1.7-1.7.9l-.5 2.6h-3.4l-.5-2.6c-.6-.2-1.2-.5-1.7-.9l-2.5.9-1.7-2.9 2-1.7a6 6 0 0 1 0-1.9l-2-1.7 1.7-2.9 2.5.9c.5-.4 1.1-.7 1.7-.9z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

/** The Settings drawer: game settings, the account, help and legal. Opened from the home page's top bar and from the
 *  Profile page (developer, 2026-12-05: "access the settings from the main home menu, not just your profile"). */
export function SettingsDrawer({ account, onClose }: { account: ReactNode; onClose: () => void }) {
  // It slides in from the right and back out (developer, 2026-12-05: "slide in instead of just appearing")
  const [leaving, setLeaving] = useState(false)
  const close = () => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) onClose(); else setLeaving(true) }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.lg')) close() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  })
  return (
    <div className={`pf-scrim is-side set-scrim ${leaving ? 'is-leaving' : ''}`} onClick={close}>
      <aside className="pf-set set-drawer" role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()}
        onAnimationEnd={(e) => { if (leaving && e.target === e.currentTarget) onClose() }}>
        <header><h2>Settings</h2><button className="h-close press" onClick={close} aria-label="Close">×</button></header>
        <div className="h-panel"><b>Game</b><SettingsRows /></div>
        <div className="h-panel"><b>Account</b>{account}</div>
        <div className="h-panel"><b>Help and legal</b><LegalRows /></div>
      </aside>
    </div>
  )
}

export function SettingsRows() {
  const fx = useEffectsSetting()
  const globe = useGlobe()
  const [muted, set] = useState(isMuted)
  useEffect(() => onMuteChange(set), [])
  return (
    <>
      <div className="h-row">
        <span>Sound<small>Pack tears, reveals and the globe</small></span>
        <button role="switch" aria-checked={!muted} aria-label="Sound" className={`h-switch ${muted ? '' : 'is-on'}`} onClick={() => setMuted(!muted)} />
      </div>
      <div className="h-row">
        <span>Globe<small>Off is lighter on older computers; turns off the pack tour too</small></span>
        <button role="switch" aria-checked={globe !== 'off'} aria-label="Globe" className={`h-switch ${globe !== 'off' ? 'is-on' : ''}`} onClick={() => setGlobe(globe === 'off' ? 'full' : 'off')} />
      </div>
      <div className="h-row">
        <span>Effects<small>The globe tour after each card</small></span>
        <div className="h-seg" role="radiogroup" aria-label="Effects">
          {EFFECTS.map((e) => <button key={e} role="radio" aria-checked={fx === e} className={fx === e ? 'is-on' : ''} onClick={() => setEffects(e)}>{EFFECTS_LABEL[e]}</button>)}
        </div>
      </div>
    </>
  )
}
