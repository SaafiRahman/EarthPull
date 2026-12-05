// The first-time question (developer, 2026-12-05): the full globe or the light version. Shown once per browser, after
// sign-in and the username; the choice can be changed any time (the map's Globe button, or Profile). Styles in hud.css.
import { useMemo, useState } from 'react'
import { renderer, setGlobe, type Globe } from './globeSetting'

export function GlobeChoice() {
  const draws = useMemo(renderer, [])
  const slow = draws !== 'gpu'
  const [pick, setPick] = useState<Globe>(slow ? 'off' : 'full')
  const opts: { g: Globe; title: string; body: string }[] = [
    { g: 'full', title: 'Full globe', body: 'A 3D globe with your cards pinned on it, and a tour to each place as you open a pack. Best with a graphics card.' },
    { g: 'off', title: 'Light', body: 'A home page with your finds and stats instead of the globe. Packs, the Atlas and the market stay the same. Runs well on older laptops.' },
  ]
  return (
    <div className="h-modal-back gc-back" role="dialog" aria-modal aria-labelledby="gc-h">
      <div className="h-panel gc rise">
        <h2 id="gc-h">How should the game run?</h2>
        <p className="gc-sub">You can switch any time with the Globe button on the map.</p>
        <div className="gc-opts" role="radiogroup" aria-label="Globe">
          {opts.map((o) => (
            <button key={o.g} role="radio" aria-checked={pick === o.g} className={`gc-opt press ${pick === o.g ? 'is-on' : ''} gc-${o.g}`} onClick={() => setPick(o.g)}>
              <i className="gc-art" aria-hidden />
              <b>{o.title}{(o.g === 'off') === slow ? <small>Suggested</small> : null}</b>
              <span>{o.body}</span>
            </button>
          ))}
        </div>
        {draws === 'software' ? (
          <p className="gc-warn">Your browser is drawing 3D without your graphics card, so the globe will be slow. To fix it in Chrome: Settings, System, turn on "Use graphics acceleration when available", then restart Chrome.</p>
        ) : draws === 'none' ? (
          <p className="gc-warn">Your browser can't draw 3D here, so the globe won't show.</p>
        ) : null}
        <button className="gc-go press" onClick={() => setGlobe(pick)}>Continue</button>
      </div>
    </div>
  )
}

/** The map's Globe button: hide or show the globe. */
export function GlobeButton({ on, waiting }: { on: boolean; /** the globe is loading */ waiting?: boolean }) {
  return (
    <button className={`gb-btn h-panel press ${on ? '' : 'is-off'} ${waiting ? 'is-wait' : ''}`} onClick={() => setGlobe(on ? 'off' : 'full')} aria-pressed={!on}
      title={on ? 'Hide the globe (lighter on slower computers)' : 'Show the globe'}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
        {on ? null : <path d="M4 4l16 16" strokeLinecap="round" />}
      </svg>
      <span>{waiting ? 'Loading globe…' : on ? 'Hide globe' : 'Show globe'}</span>
    </button>
  )
}
