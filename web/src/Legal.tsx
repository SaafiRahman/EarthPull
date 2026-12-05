// Help and legal pages (developer, 2026-12-05: "mandatory like website stuff, like privacy policies, bug reports,
// contacting developers"). Picked: a privacy policy, terms of use, a report form (saved in Firestore, server
// reports.ts), credits and licences; linked from Settings and a small footer. Each page has its own address
// (#privacy, #terms, #credits, #report, #contact) so it can be linked from outside the game, and opens over whatever
// is on screen, signed in or not.
//
// The privacy policy describes what the game really does; check it against the code when collection changes:
// remote.ts (sign-in, location rounded to 0.01 degrees), server packs.ts (only the nearest town is kept), users.ts.
import { useEffect, useState, type ReactNode } from 'react'
import { LIVE, sendReport, signedIn } from './remote'
import { CONTACT_EMAIL, LEGAL_UPDATED, SITE } from './site'
import './legal.css'

export type LegalPage = 'privacy' | 'terms' | 'credits' | 'report' | 'contact'
const PAGES: LegalPage[] = ['privacy', 'terms', 'credits', 'report', 'contact']
const pageOf = (h: string): LegalPage | null => { const p = h.replace(/^#/, '') as LegalPage; return PAGES.includes(p) ? p : null }

export function openLegal(p: LegalPage) { location.hash = p }

/** The page asked for in the address, kept in step with it (back and forward work). */
function useLegalPage(): [LegalPage | null, () => void] {
  const [page, setPage] = useState(() => pageOf(location.hash))
  useEffect(() => {
    const on = () => setPage(pageOf(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const close = () => { history.replaceState(null, '', location.pathname + location.search); setPage(null) }
  return [page, close]
}

/** Rendered next to the app (main.tsx): the open page, over everything. */
export function LegalRoot() {
  const [page, close] = useLegalPage()
  useEffect(() => {
    if (!page) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!page) return null
  const title = { privacy: 'Privacy policy', terms: 'Terms of use', credits: 'Credits and licences', report: 'Report a bug', contact: 'Contact us' }[page]
  return (
    <div className="lg" role="dialog" aria-modal="true" aria-label={title}>
      <div className="lg-bar">
        <nav aria-label="Help and legal">
          {PAGES.map((p) => <a key={p} href={`#${p}`} aria-current={p === page ? 'page' : undefined}>{LABEL[p]}</a>)}
        </nav>
        <button className="lg-close" onClick={close} aria-label="Close">×</button>
      </div>
      <article className="lg-doc" key={page}>
        <h1>{title}</h1>
        {page === 'privacy' ? <Privacy /> : page === 'terms' ? <Terms /> : page === 'credits' ? <Credits /> : <Report kind0={page === 'contact' ? 'contact' : 'bug'} />}
      </article>
    </div>
  )
}

const LABEL: Record<LegalPage, string> = { privacy: 'Privacy', terms: 'Terms', credits: 'Credits', report: 'Report a bug', contact: 'Contact' }

/** The quiet line of links under the home page and the sign-in screen. */
export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <nav className={`lg-links ${className}`} aria-label="Help and legal">
      {PAGES.map((p) => <a key={p} href={`#${p}`}>{LABEL[p]}</a>)}
    </nav>
  )
}

/** The Settings drawer's Help and legal rows. */
export function LegalRows() {
  const row = (p: LegalPage, hint: string) => (
    <div className="h-row" key={p}><span>{LABEL[p]}<small>{hint}</small></span><a className="h-ghost press" href={`#${p}`}>Open</a></div>
  )
  return <>{row('report', 'Something broken? Tell us what happened')}{row('contact', 'Questions, ideas, account help')}{row('privacy', 'What we collect and why')}{row('terms', 'The rules of the game')}{row('credits', 'Where the photos, text and maps come from')}</>
}

const Mail = ({ children }: { children?: ReactNode }) => CONTACT_EMAIL
  ? <a href={`mailto:${CONTACT_EMAIL}`}>{children ?? CONTACT_EMAIL}</a>
  : <a href="#contact">{children ?? 'the contact form'}</a>

function Updated() { return <p className="lg-date">Last updated {LEGAL_UPDATED}</p> }

function Privacy() {
  return (
    <>
      <Updated />
      <p className="lg-lede">Pull the Planet is a free card game made by an independent developer. This page says what the game collects, why, who else handles it, and how to have it deleted. The short version: we collect what the game needs to work, we never sell it, and there are no ads or trackers.</p>

      <h2>What we collect</h2>
      <dl>
        <dt>Your Google account</dt>
        <dd>You sign in with Google. Google tells us your account id, name, email address and profile picture. We use the id to keep your collection yours. Nobody else in the game sees your Google name, email or picture.</dd>
        <dt>Your username</dt>
        <dd>The name you pick. Other players see it on your profile, the leaderboards, market listings, card requests and trades.</dd>
        <dt>Your hometown</dt>
        <dd>If you choose one, the town your first pack is drawn near. You can pick it from a list, or let your browser share your rough location once so the game finds the nearest town. We keep the town, not your position. Other players don't see it.</dd>
        <dt>Your rough location, for local packs</dt>
        <dd>Only when you open a local pack, and only if you allow location in your browser. Your browser rounds the position to about 1 km before sending it. The server finds the nearest town and keeps only that town and the time. The town is stamped on the cards from that pack. If you sell or trade one of those cards, the new owner can see its stamp, and a market listing of it carries the town.</dd>
        <dt>What you do in the game</dt>
        <dd>Your cards, packs, Stamps, achievements, quests, showcase, market listings and purchases, card requests, trades and friends. Other players see your public profile (showcase, totals, achievements) and the cards you list or offer.</dd>
        <dt>Messages you send us</dt>
        <dd>When you report a bug or contact us through the game: your message, a reply address if you give one, your username, the page you were on, your browser's name and version and your screen size. We use them to answer you and fix the game.</dd>
        <dt>Settings on this device</dt>
        <dd>Your settings (globe, effects, sound, map filter) are saved in your browser's local storage, not on our servers. Google sign-in also saves a token in your browser so you stay signed in. We don't use advertising or tracking cookies.</dd>
      </dl>

      <h2>What we don't do</h2>
      <ul>
        <li>No ads, no analytics, no tracking pixels.</li>
        <li>We never sell or rent your information, or share it for advertising.</li>
        <li>We don't keep your precise location, or any location history.</li>
      </ul>

      <h2>Who else handles it</h2>
      <p>The game runs on these services. They receive what's needed to deliver their part, including your IP address when your browser contacts them:</p>
      <ul>
        <li><b>Google Firebase</b>: sign-in, the database that holds your account and cards, the game's server functions, and hosting the site. Google may process this data outside your country.</li>
        <li><b>Google Fonts</b>: the game's fonts.</li>
        <li><b>Cloudflare</b>: serves the card photos and place files.</li>
        <li><b>OpenFreeMap</b>: the close-up map tiles on the globe.</li>
      </ul>

      <h2>How long we keep it, and deleting it</h2>
      <p>We keep your account and collection while you play. Messages you send us are kept for up to a year. To have your account deleted, write to <Mail /> (choose "Privacy or account" on the form). We delete your account, username, hometown and collection within 30 days. Cards you already sold or traded stay with their new owners.</p>

      <h2>Your rights</h2>
      <p>You can ask for a copy of your data, ask us to correct it, or ask us to delete it, at <Mail />. Depending on where you live (for example in the EU, the UK, Canada or California) you may have more rights under your local privacy law, and you can complain to your local data protection authority.</p>

      <h2>Children</h2>
      <p>Pull the Planet isn't meant for children under 13. If you're under the age your country requires to agree to this on your own, ask a parent or guardian first. If you think a child under 13 has an account, contact us and we'll delete it.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we'll update the date at the top, and tell players in the game for any big change.</p>

      <h2>Contact</h2>
      <p>Questions about this policy: <Mail />.</p>
    </>
  )
}

function Terms() {
  return (
    <>
      <Updated />
      <p className="lg-lede">By playing Pull the Planet at {SITE} you agree to these terms. They're written to be read; if something isn't clear, <Mail>ask us</Mail>.</p>

      <h2>Playing</h2>
      <ul>
        <li>The game is free. You need a Google account to play. You must be at least 13.</li>
        <li>One account per person. You're responsible for what happens on your account.</li>
        <li>The game is in early access. Things will change, and we may reset parts of it while it's being built.</li>
      </ul>

      <h2>Cards, packs and Stamps</h2>
      <ul>
        <li>Cards, packs and Stamps are part of the game. They have no real-money value, can't be bought with real money, and can't be exchanged for money or anything outside the game.</li>
        <li>Buying, selling or trading cards, Stamps or accounts for real money or outside the game isn't allowed.</li>
        <li>We may change the cards, their rarity, the pack odds, prices and rewards to keep the game fair and fun. The odds shown in the shop are the odds the game uses.</li>
      </ul>

      <h2>Fair play</h2>
      <p>Don't:</p>
      <ul>
        <li>cheat, use bots or scripts, or use a bug to gain cards or Stamps (report it instead; we're grateful);</li>
        <li>scam or mislead other players in trades, listings or requests;</li>
        <li>pick a username that is offensive, impersonates someone, or holds someone's personal information;</li>
        <li>try to break, overload or get into parts of the game that aren't yours.</li>
      </ul>
      <p>If you do, we may remove a username, listing or request, undo what was gained, or suspend or close the account.</p>

      <h2>The places on the cards</h2>
      <p>Card photos and descriptions come from Wikipedia, Wikimedia Commons, Wikidata and other open sources under their own licences (see <a href="#credits">Credits</a>). Facts like population and elevation are gathered automatically and may be wrong; tell us if you spot one. A card is a game piece about a place, not an endorsement by or of it. Check local rules and stay safe before visiting anywhere.</p>

      <h2>No warranty</h2>
      <p>The game is provided as it is, without promises that it will always be available or free of bugs. As far as the law allows, we aren't liable for any loss from using it, including lost cards or Stamps. Nothing here limits rights you have under consumer law where you live.</p>

      <h2>Ending</h2>
      <p>You can stop playing and ask us to delete your account at any time (see the <a href="#privacy">Privacy policy</a>). We may change or end the game; if we end it, we'll say so in the game first.</p>

      <h2>Changes</h2>
      <p>We may update these terms. The date at the top shows the latest version. Playing after a change means you accept it.</p>
    </>
  )
}

function Credits() {
  const src = (name: string, url: string, what: string, lic: ReactNode) => (
    <li key={name}><b><a href={url} target="_blank" rel="noreferrer">{name}</a></b>: {what}. <span className="lg-lic">{lic}</span></li>
  )
  return (
    <>
      <p className="lg-lede">Pull the Planet is built on open data shared by thousands of people. Thank you. Each card also credits its own photo and text when you open it.</p>
      <h2>Places, photos and text</h2>
      <ul>
        {src('Wikipedia', 'https://www.wikipedia.org', 'the short description on each card, and how often each place is read, which sets its rarity', <>Text under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>, linked from each card</>)}
        {src('Wikimedia Commons', 'https://commons.wikimedia.org', 'the card photos', 'Each under its own licence, credited with its author on the card')}
        {src('Wikidata', 'https://www.wikidata.org', 'which places exist, their kind, height, length, area and population', <>Data under <a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noreferrer">CC0</a></>)}
        {src('GeoNames', 'https://www.geonames.org', 'towns and cities, their position and population', <>Data under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></>)}
        {src('WorldClim 2.1', 'https://www.worldclim.org', 'the average temperature of each place', 'Fick, S.E. and R.J. Hijmans, 2017. WorldClim 2: new 1km spatial resolution climate surfaces for global land areas. International Journal of Climatology 37 (12): 4302-4315')}
        {src('Copernicus DEM, via Open-Meteo', 'https://open-meteo.com', 'the elevation of places Wikidata has none for', <>Contains modified Copernicus data. Open-Meteo data under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></>)}
      </ul>
      <h2>Maps</h2>
      <ul>
        {src('Natural Earth', 'https://www.naturalearthdata.com', 'the globe, its shaded relief, and the small map on each card', 'Public domain')}
        {src('OpenFreeMap', 'https://openfreemap.org', 'the close-up map tiles', <>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> (ODbL), tiles from OpenMapTiles</>)}
      </ul>
      <h2>Fonts</h2>
      <p>Public Sans, Figtree, Bricolage Grotesque, Fraunces, Source Serif 4, Courier Prime and Caveat, from <a href="https://fonts.google.com" target="_blank" rel="noreferrer">Google Fonts</a>, under the <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License</a>.</p>
      <h2>Software</h2>
      <p>React, Vite, Tailwind CSS, MapLibre GL JS, GSAP and Firebase, each under its own licence.</p>
      <p>Found a wrong photo, fact or credit? <a href="#report">Tell us</a> and we'll fix it.</p>
    </>
  )
}

type Kind = 'bug' | 'contact' | 'privacy'
const KINDS: [Kind, string][] = [['bug', 'Something is broken'], ['contact', 'Question or idea'], ['privacy', 'Privacy or account']]

function Report({ kind0 }: { kind0: Kind }) {
  const [kind, setKind] = useState<Kind>(kind0)
  const [text, setText] = useState('')
  const [reply, setReply] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  const [err, setErr] = useState('')
  const can = LIVE && signedIn()
  const page = document.body.dataset.section ?? 'unknown'
  const ua = navigator.userAgent
  const screen = `${window.innerWidth}x${window.innerHeight}`
  if (state === 'sent') return (
    <div className="lg-done" role="status">
      <b>Thanks, it's in.</b>
      <p>{reply ? "We'll reply to the address you gave." : 'We read every message.'} {kind === 'bug' ? 'If it happens again, send another; it helps us see the pattern.' : ''}</p>
      <button className="lg-btn" onClick={() => { setText(''); setReply(''); setState('idle') }}>Send another</button>
    </div>
  )
  return (
    <form className="lg-form" onSubmit={async (e) => {
      e.preventDefault(); setErr(''); setState('busy')
      try { await sendReport({ kind, text, reply: reply || undefined, page, ua, screen }); setState('sent') } catch (x) { setErr((x as Error).message); setState('idle') }
    }}>
      <p className="lg-lede">{kind === 'bug' ? 'Tell us what you were doing and what went wrong. A step-by-step is gold.' : kind === 'privacy' ? 'Ask for a copy of your data, a correction, or to delete your account.' : 'Questions, ideas, a card fact that looks wrong: all welcome.'}</p>
      <fieldset className="lg-kinds"><legend>What is it about?</legend>
        {KINDS.map(([k, l]) => <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />{l}</label>)}
      </fieldset>
      <label className="lg-field"><span>{kind === 'bug' ? 'What happened?' : 'Your message'}</span>
        <textarea required minLength={10} maxLength={4000} rows={7} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={kind === 'bug' ? 'I opened a local pack, tapped Reveal all, and the third card stayed face down…' : ''} /></label>
      <label className="lg-field"><span>Want a reply? <small>(optional)</small></span>
        <input type="email" maxLength={200} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="you@example.com" />
        <small>Only used to answer this message.{kind === 'privacy' ? ' For account requests we also know it\'s you from your sign-in.' : ''}</small></label>
      <details className="lg-sent"><summary>Also sent with it</summary>
        <p>Your username, the page you were on ({page}), your browser ({ua.slice(0, 80)}{ua.length > 80 ? '…' : ''}) and screen size ({screen}).</p></details>
      {err ? <p className="lg-err" role="alert">{err}</p> : null}
      {can ? <button className="lg-btn is-main" disabled={state === 'busy' || text.trim().length < 10}>{state === 'busy' ? 'Sending…' : 'Send'}</button>
        : <p className="lg-note">{LIVE ? 'Sign in to send this from the game.' : 'The demo can\'t send messages.'} {CONTACT_EMAIL ? <>Or email <Mail />.</> : null}</p>}
    </form>
  )
}
