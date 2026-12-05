import { useGSAP } from '@gsap/react'
import { StampIcon, StampsChip } from './Hud'
import { createPortal } from 'react-dom'
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { flushSync } from 'react-dom'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { CardBack, CardFace, TIER_COLOR } from './Card'
import { CardModal } from './CardModal'
import { LIMITED, TIERS, VARIANT_LABEL, quickPrice, regionName, type Pool, type Tier } from './data'
import { Cost, StarButton, TwoStep } from './Market'
import { useMarket } from './marketData'
import { PACK_ARTS, Pack, PackFace, preloadPackArt, type PackLook } from './Pack'
import { Reveal } from './Reveal'
import { useEffectsSetting } from './effects'
import { HOP_SECONDS, TourMap, type Tour } from './TourMap'
import { sfx } from './sfx'
import { PACK_PRICE, type LocationAccess } from './remote'
import { DAY_MS, PACK_ART, PRICES, featured as regionPack, rotation, type PackSpec } from './shop'
import { LOCAL_EVERY_MS, MAX_PACKS, REFILL_MS, localReady, nextLocalAt, stampOf, whereAmI, type GameState, type Pulled } from './game'

import './opening.css'

gsap.registerPlugin(useGSAP, Flip)

/** True on desktop-width screens (Tailwind's lg breakpoint and up). */
function useWide() {
  const q = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q), f = () => setWide(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return wide
}

/** True on phone-width screens (below Tailwind's sm breakpoint). */
function useIsPhone() {
  const q = '(max-width: 639px)'
  const [phone, setPhone] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q), f = () => setPhone(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return phone
}

const bestTier = (pulls: Pulled[]): Tier => pulls.reduce<Tier>((b, p) => (TIERS.indexOf(p.card.tier) > TIERS.indexOf(b) ? p.card.tier : b), 'Common')

/**
 * Fake-out (developer, 2026-11-26): sometimes the sealed pack first shows a lower tier and upgrades mid-tear. It only
 * ever goes up, so it can't disappoint: Epic packs sometimes look plain, Legendary ones purple, Mythic ones gold.
 */
function fakeOut(best: Tier): Tier | null {
  const chance: Partial<Record<Tier, [number, Tier]>> = { Epic: [0.2, 'Rare'], Legendary: [0.35, 'Epic'], Mythic: [0.5, 'Legendary'] }
  const c = chance[best]
  return c && Math.random() < c[0] ? c[1] : null
}

// How long the charge-up lasts before a special card turns over
const CHARGE_SECONDS: Record<Tier, number> = { Common: 0, Rare: 0, Epic: 1.2, Legendary: 1.8, Mythic: 2.2 }
const CHARGE_COLOR: Record<Tier, string> = { Common: '#fff', Rare: '#fff', Epic: '#b57cff', Legendary: '#ffd25e', Mythic: '#ff7aa8' }

// Directions the Epic sparks fly
const SPARK_DIRS = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2
  return [Math.cos(a) * (90 + (i % 3) * 25), Math.sin(a) * (110 + (i % 2) * 30)] as const
})

/** The time, updated every `ms`; paused when `ms` is 0. */
function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!ms) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(sec).padStart(2, '0')}s`
}

export type Kind = 'normal' | 'local' | 'bought' | 'premium' // bought: paid for with Stamps (real game, 2026-12-03)

export function PackScreen({ pool, state, onOpen, onAddPack, onChangeHere, onResetLocal, live, onActive, request, onShop, onBuy }: {
  pool: Pool; state: GameState; onOpen: (kind: Kind) => Promise<Pulled[]>; onAddPack: () => void
  onChangeHere: () => void; onResetLocal: () => void
  /** true while a pack is open (the app hides its own globe: the pack screen runs the tour globe) */ onActive: (open: boolean) => void
  // The real game (remote.ts): packs come from the server and the local pack uses the player's location.
  // Absent in the demo, which shows its testing buttons instead.
  live?: { location: LocationAccess; reset?: (which: 'normal' | 'local') => Promise<void>; stamps: number | null } // reset: staging testing tools
  /** A pack opened from the Packs page (Market.tsx): bought, or a free one; a new `n` opens it here, with the usual opening */
  request?: { kind: Kind; n: number; look?: PackLook; spec?: PackSpec } | null
  /** The real game: go to the Packs page (more packs, the free local pack) */ onShop?: () => void
  /** The real game: buy a pack from the map's shop (App.tsx buy: it comes back here as a request) */ onBuy?: (spec: PackSpec) => void
}) {
  const [pulls, setPulls] = useState<Pulled[] | null>(null)
  useEffect(() => { onActive(!!pulls) }, [pulls, onActive])
  const [busy, setBusy] = useState<Kind | null>(null) // waiting on the server
  const [notice, setNotice] = useState('')
  // The clock is only for the countdowns on the home screen. It stays paused while a pack is open: each tick redrew
  // the whole pack screen and caused a hitch every second on phones (found 2026-11-26)
  const now = useNow(pulls ? 0 : 1000)
  const [look, setLook] = useState<PackLook>('normal') // which pack art the opening shows
  const [openedAt, setOpenedAt] = useState(0)
  const [flipped, setFlipped] = useState<boolean[]>([])
  const [open, setOpen] = useState<Pulled | null>(null)
  // Quick sell from the opening (developer, 2026-12-03): every card that isn't a limited run, in one go
  const market = useMarket()
  const [sold, setSold] = useState<string[]>([])
  const [sellNote, setSellNote] = useState('') // what the quick sell earned, or why it failed
  // The Stamps counter shown during the opening; held at the old value while sold cards fly into it, then counts up
  const chip = useRef<HTMLSpanElement>(null)
  const [heldStamps, setHeldStamps] = useState<number | null>(null)
  /** Quick sell (developer, 2026-12-03): the sold cards gather into a stack, the stack drops into the Stamps counter,
   *  and the counter counts up. */
  const quickSellAll = async (ids: string[]) => {
    if (!market) return
    const start = market.stamps
    setHeldStamps(start)
    let got: number
    try { got = await market.calls.quickSell(ids) } catch (e) { setHeldStamps(null); setSellNote((e as Error).message); return }
    toCounter(ids, start, got)
  }
  // Sold from the card view (one card): close it, and the card goes to the counter the same way
  const openStamps = useRef(0)
  const soldFromView = (ids: string[], got: number) => {
    setOpen(null)
    setHeldStamps(openStamps.current)
    toCounter(ids, openStamps.current, got)
  }
  /** The sold cards gather, drop into the Stamps counter, and the counter counts up from `start` by `got`. */
  const toCounter = (ids: string[], start: number, got: number) => {
    const els = (pulls ?? []).map((p, i) => (p.pullId && ids.includes(p.pullId) ? cardEls.current[i] : null)).filter(Boolean) as HTMLButtonElement[]
    const done = () => {
      sfx.stampsIn()
      setSold((s) => [...s, ...ids])
      setSellNote(`Sold ${ids.length} card${ids.length === 1 ? '' : 's'}: +${got.toLocaleString('en-US')} Stamps`)
      const n = { v: start }
      gsap.to(n, { v: start + got, duration: calm() ? 0 : 0.6, ease: 'power2.out', onUpdate: () => setHeldStamps(Math.round(n.v)), onComplete: () => setHeldStamps(null) })
      if (chip.current && !calm()) gsap.fromTo(chip.current, { scale: 1.18 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' })
    }
    const target = chip.current?.getBoundingClientRect()
    if (!els.length || !target || calm()) { done(); return }
    const rects = els.map((el) => el.getBoundingClientRect())
    const cx = rects.reduce((a, r) => a + r.left + r.width / 2, 0) / rects.length, cy = rects.reduce((a, r) => a + r.top + r.height / 2, 0) / rects.length
    const tx = target.left + target.width / 2, ty = target.top + target.height / 2, mid = (els.length - 1) / 2
    gsap.set(els, { zIndex: (i) => 30 + i, transformOrigin: '50% 50%' })
    sfx.quickSell(els.length) // the riffle, the swishes and the clinks, timed to this timeline
    // Only the cards fly: the star under each and its "New +Stamps" tag fade out first (developer, 2026-12-04: they
    // "should not be there"). The cards are hidden once sold, so the overlays never need to come back.
    const extras = els.flatMap((el) => [...el.querySelectorAll<HTMLElement>('.rv-star, .rv-new')])
    gsap.timeline({ onComplete: () => { done(); gsap.set(els, { clearProps: 'transform,zIndex,opacity,visibility' }) } })
      .to(extras, { autoAlpha: 0, duration: 0.12, ease: 'power1.out' }, 0)
      // gather: into a loose stack between them
      .to(els, { x: (i) => cx - (rects[i].left + rects[i].width / 2) + (i - mid) * 6, y: (i) => cy - (rects[i].top + rects[i].height / 2) - i * 3,
        rotation: (i) => (i - mid) * 5, scale: 0.85, duration: 0.26, ease: 'power3.inOut', stagger: 0.03 }, 0)
      // drop into the counter
      .to(els, { x: (i) => tx - (rects[i].left + rects[i].width / 2), y: (i) => ty - (rects[i].top + rects[i].height / 2),
        rotation: 0, scale: 0.08, autoAlpha: 0, duration: 0.34, ease: 'power2.in', stagger: 0.035 }, '+=0.06')
  }
  useEffect(() => { setSold([]); setSellNote('') }, [pulls])
  // Starred cards (live from the player's cards, so the card view and the card agree) are kept, and listed ones can't be
  // quick sold (one would fail the whole sale: quick sell is all or nothing)
  const mine = new Map(state.owned.filter((o) => o.pullId).map((o) => [o.pullId!, o]))
  const favs = new Set([...mine.values()].filter((o) => o.fav).map((o) => o.pullId!))
  const sellable = (pulls ?? []).flatMap((p) => {
    const price = quickPrice(p.card.tier, p.foil, p.variant)
    // Everything goes, numbered or not, unless starred, but never a limited run (1 of 1, 1 of 50, 1 of 100) in one tap
    // (developer, 2026-12-05: limited copies can be quick sold, so they're sold one at a time from the card view instead)
    return p.pullId && price != null && !(p.variant && LIMITED[p.variant]) && !sold.includes(p.pullId) && !favs.has(p.pullId) && mine.has(p.pullId) && !mine.get(p.pullId)!.listing ? [{ pullId: p.pullId, price }] : []
  })
  const [phase, setPhase] = useState<'pack' | 'opening' | 'cards'>('pack')
  const [fakeFrom, setFakeFrom] = useState<Tier | null>(null)
  const [packArt, setPackArt] = useState(0)
  useEffect(() => preloadPackArt(), [])
  const [featured, setFeatured] = useState(-1) // card in the walkout
  const [epicBurst, setEpicBurst] = useState(-1)
  const [ping, setPing] = useState(-1) // a Rare turning over: survey rings go out behind it
  const [charging, setCharging] = useState(-1)
  const stage = useRef<HTMLDivElement>(null)
  const packWrap = useRef<HTMLDivElement>(null)
  const cardEls = useRef<(HTMLButtonElement | null)[]>([])
  const opening = useRef<gsap.core.Timeline | null>(null)

  const summonFrom = useRef<DOMRect | null>(null)
  const mainPack = useRef<HTMLDivElement>(null) // the shop's pack: openings fly from it
  const [slide, setSlide] = useState(0) // the shop's pack carousel
  const localIcon = useRef<HTMLSpanElement>(null)
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Effects "full": the globe tour behind the pack (TourMap.tsx). Null when off, or when the browser has no WebGL.
  const fx = useEffectsSetting()
  const tour = useRef<Tour | null>(null)
  const screen = useRef<HTMLDivElement>(null)

  // Summon: the pack lifts off the home-screen stack (or the local pack's sticker), flies to the middle and lands
  // with a bump. It can't be torn until it has landed.
  useGSAP(() => {
    if (!pulls || phase !== 'pack') return
    const wrap = packWrap.current, packEl = wrap?.querySelector<HTMLElement>('.pack')
    if (!wrap || !packEl || calm()) return
    const pr = packEl.getBoundingClientRect(), fr = summonFrom.current
    const from = fr
      ? { x: fr.left + fr.width / 2 - (pr.left + pr.width / 2), y: fr.top + fr.height / 2 - (pr.top + pr.height / 2), scale: fr.width / pr.width }
      : { x: 0, y: -260, scale: 0.6 }
    // No tearing until it has landed. Unblocked by a timer and on cleanup, not by the timeline's onComplete: React's
    // development mode runs this twice and the first run's timeline is thrown away before it completes, which left
    // the pack untouchable (found 2026-11-26).
    wrap.style.pointerEvents = 'none'
    const unblock = window.setTimeout(() => { wrap.style.pointerEvents = '' }, 1150)
    gsap.timeline()
      .from(packEl, { ...from, rotation: -12, duration: 0.55, ease: 'power3.out' })
      .add(() => sfx.land())
      .to(packEl, { scaleX: 1.06, scaleY: 0.93, duration: 0.08, transformOrigin: '50% 100%', ease: 'power2.out' })
      .to(packEl, { scaleX: 1, scaleY: 1, duration: 0.5, ease: 'elastic.out(1, 0.4)' })
    return () => { clearTimeout(unblock); wrap.style.pointerEvents = '' }
  }, { dependencies: [pulls], scope: stage })

  // After the pop: the cards shoot up out of the pack in a fan while the pack drops away, hang in the air for a beat,
  // then snap into their places in the row one by one, each with a tick and a small bounce.
  useGSAP(() => {
    if (phase !== 'opening' || !pulls) return
    const cards = cardEls.current.slice(0, pulls.length).filter(Boolean) as HTMLButtonElement[]
    const packEl = packWrap.current?.querySelector('.pack')
    const finish = () => { gsap.set(cards, { clearProps: 'transform,zIndex,visibility,opacity' }); gsap.set(stage.current, { clearProps: 'transform' }); setPhase('cards') }
    if (!packEl || calm()) { finish(); return }
    const pr = packEl.getBoundingClientRect(), mid = (cards.length - 1) / 2
    const from = cards.map((el, i) => {
      const r = el.getBoundingClientRect()
      const scale = (pr.width * 0.74) / r.width
      const h = r.height * scale
      const insideTop = pr.top + pr.height * 0.19 // just under the tear line, hidden behind the pack
      const x = pr.left + pr.width / 2 - (r.left + r.width / 2), y = insideTop + h / 2 - (r.top + r.height / 2)
      // The fan hangs over the middle of the pack, outer cards a little lower: an arc, like a hand of cards
      return { x, y, scale, fanX: x + (i - mid) * pr.width * 0.32, fanY: y - pr.height * 0.27 + Math.abs(i - mid) ** 1.6 * 12, fanR: (i - mid) * 9 }
    })
    gsap.set(cards, {
      x: (i) => from[i].x, y: (i) => from[i].y, scale: (i) => from[i].scale, rotation: 0,
      autoAlpha: 1, zIndex: (i) => 10 - i, transformOrigin: '50% 50%',
    })
    const tl = gsap.timeline({ onComplete: finish })
    // The pop: a small screen shake, cards burst up into a fan, the pack falls away
    tl.fromTo(stage.current, { x: 0, y: 0 }, { keyframes: { x: [-7, 6, -4, 3, 0], y: [4, -3, 2, -1, 0] }, duration: 0.32, ease: 'none' }, 0)
      .add(() => sfx.slide(0), 0)
      .to(cards, { x: (i) => from[i].fanX, y: (i) => from[i].fanY, rotation: (i) => from[i].fanR, duration: 0.42, ease: 'back.out(1.7)', stagger: 0.025 }, 0)
      .to(packWrap.current, { y: '+=380', rotation: 8, autoAlpha: 0, duration: 0.55, ease: 'power2.in' }, 0.12)
      // A beat in the air
      .to(cards, { y: (i) => from[i].fanY - 10, duration: 0.5, ease: 'sine.inOut' }, 0.45)
    // Snap, snap, snap
    cards.forEach((el, i) => {
      const t = 1.0 + i * 0.13
      tl.to(el, { x: 0, y: 0, scale: 1, rotation: 0, duration: 0.3, ease: 'power3.in' }, t)
        .add(() => sfx.tick(i), t + 0.3)
        .to(el, { scaleX: 1.04, scaleY: 0.95, duration: 0.06, transformOrigin: '50% 100%', ease: 'power2.out' }, t + 0.3)
        .to(el, { scaleX: 1, scaleY: 1, duration: 0.3, ease: 'back.out(3)' }, t + 0.36)
    })
    opening.current = tl
  }, { dependencies: [phase], scope: stage })

  // The kind of pack on screen, so "Buy another" buys the same one (developer, 2026-12-04: "there is no buy another
  // button when you open a pack": Open another only showed while free packs were left)
  const lastSpec = useRef<PackSpec>({ type: 'normal' })
  const start = async (k: Kind, lk: PackLook = k === 'local' ? 'local' : k === 'premium' ? 'premium' : 'normal') => {
    if (busy) return
    const fromEl = (lk === 'local' ? localIcon.current : mainPack.current) ?? mainPack.current
    summonFrom.current = fromEl?.getBoundingClientRect() ?? null
    sfx.unlock()
    setNotice('')
    setBusy(k)
    if (k !== 'bought') lastSpec.current = { type: k === 'local' ? 'local' : k === 'premium' ? 'premium' : 'normal' }
    let p: Pulled[]
    try {
      p = await onOpen(k)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e))
      return
    } finally {
      setBusy(null)
    }
    if (!p.length) return
    setLook(lk)
    setOpenedAt(Date.now())
    setPulls(p)
    setFlipped(p.map(() => false))
    setCurrent(0)
    setFakeFrom(fakeOut(bestTier(p)))
    hurried.current = false
    setPackArt(Math.floor(Math.random() * PACK_ARTS.length)) // a different famous place on each pack
    setPhase('pack')
    setRouteView(false)
  }
  const setOneFlipped = (i: number) => setFlipped((f) => f.map((v, j) => (j === i ? true : v)))
  /**
   * Charge-up before a special card turns over (developer, 2026-11-26: "not enough build-up"). The card lifts, the
   * others dim, light swells behind it, sparks are pulled in, and it shakes harder and harder over a rising whine.
   * Longer and stronger for higher tiers. Then `release` runs: the Epic burst, or the walkout.
   */
  const charge = (i: number, tier: Tier, release: () => void) => {
    const el = cardEls.current[i]
    if (!el || calm()) { release(); return }
    const dur = CHARGE_SECONDS[tier]
    setCharging(i)
    sfx.charge(dur, tier)
    const light = el.querySelector('.charge-light')
    const steps = Math.round(dur / 0.045)
    // The card's own rarity glow swells (it can't hide behind the card the way a light behind it can on a phone)
    const glow = el.querySelector<HTMLElement>('.glow')
    const c = CHARGE_COLOR[tier]
    const lights = [el.querySelector('.charge-core'), light].filter(Boolean)
    const tl = gsap.timeline({
      onComplete: () => {
        release()
        setCharging(-1)
        // Put the card back as it was (developer, 2026-11-27: the light stayed over a Legendary after its walkout).
        // A quick fade, so nothing snaps behind the walkout's backdrop or the Epic burst.
        gsap.to(lights, { autoAlpha: 0, duration: 0.3, overwrite: true })
        gsap.to(el, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.3, overwrite: true, onComplete: () => { gsap.set(el, { clearProps: 'transform' }) } })
        if (glow && !phone) gsap.to(glow, { filter: 'brightness(1)', boxShadow: `0 0 12px 2px ${c}`, duration: 0.3, overwrite: true, onComplete: () => { gsap.set(glow, { clearProps: 'boxShadow,animation,filter' }) } })
      },
    })
    // On phones the card already fills the screen and sits in a clipped row: grow a little, don't lift
    tl.to(el, { scale: phone ? 1.03 : tier === 'Epic' ? 1.07 : 1.1, y: phone ? 0 : -10, duration: 0.35, ease: 'power2.out' }, 0)
    // Desktop only: animating a shadow and a filter repaints the card every frame, which stuttered on phones (2026-11-27)
    if (glow && !phone) {
      gsap.set(glow, { animation: 'none' })
      tl.fromTo(glow, { boxShadow: `0 0 12px 2px ${c}`, filter: 'brightness(1)' },
        { boxShadow: `0 0 ${tier === 'Epic' ? 70 : 110}px ${tier === 'Epic' ? 24 : 40}px ${c}`, filter: 'brightness(1.35)', duration: dur, ease: 'power2.in' }, 0)
    }
    // Light swelling out of the compass pin on the card itself until it floods the card
    tl.fromTo(el.querySelector('.charge-core'), { scale: 0.05, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: dur, ease: 'power3.in' }, 0)
    tl.fromTo(light, { scale: 0.4, autoAlpha: 0 }, { scale: tier === 'Epic' ? 1.5 : 2, autoAlpha: 1, duration: dur, ease: 'power2.in' }, 0)
    // Shake that grows: tiny at first, violent at the end
    for (let k = 0; k < steps; k++) {
      const amp = 0.4 + (k / steps) ** 2 * (tier === 'Epic' ? 5 : 8)
      tl.to(el, { x: amp * (k % 2 ? 1 : -1), rotation: amp * 0.25 * (k % 2 ? -1 : 1), duration: 0.045, ease: 'none' }, 0.3 + k * 0.045 * ((dur - 0.3) / dur))
    }
    // A beat of stillness before the big tiers let go
    if (tier !== 'Epic') tl.to(el, { x: 0, rotation: 0, scale: phone ? 1.05 : 1.14, duration: 0.18, ease: 'power2.out' })
    else tl.to(el, { x: 0, rotation: 0, duration: 0.05 })
  }

  // Every card waits for the player (developer, 2026-11-28: no auto-reveals; click each, or Reveal all)
  const turning = useRef(new Set<number>()) // Commons and Rares waiting for the camera to land
  const flip = (i: number) => {
    if (!pulls || flipped[i] || charging >= 0 || turning.current.has(i)) return
    const tier = pulls[i].card.tier
    if (tier === 'Legendary' || tier === 'Mythic') { charge(i, tier, () => setFeatured(i)); return } // then the walkout
    if (tier === 'Epic') { tour.current?.hop(pulls[i].card, CHARGE_SECONDS.Epic); charge(i, tier, () => burstEpic(i)); return }
    const turn = () => {
      turning.current.delete(i)
      sfx.flip()
      window.setTimeout(() => sfx.reveal(tier), 380)
      setOneFlipped(i)
      if (tier === 'Rare' && !calm()) {
        setPing(i)
        window.setTimeout(() => setPing((v) => (v === i ? -1 : v)), 800)
      }
    }
    if (!tour.current) { turn(); return }
    // With the globe tour the camera flies to the place first and the card turns as it lands
    turning.current.add(i)
    tour.current.hop(pulls[i].card)
    window.setTimeout(turn, HOP_SECONDS[tier] * 1000 - 120)
  }
  const burstEpic = (i: number) => {
    const tier = 'Epic'
    {
      // The card jumps, a purple shockwave and sparks, then it turns over
      setEpicBurst(i)
      sfx.shock()
      window.setTimeout(() => { sfx.flip(); setOneFlipped(i) }, 160)
      window.setTimeout(() => sfx.reveal(tier), 480)
      window.setTimeout(() => setEpicBurst((b) => (b === i ? -1 : b)), 800)
    }
  }
  const revealAll = () => {
    if (!pulls) return
    hurried.current = true
    sfx.flip()
    const left = pulls.filter((_, i) => !flipped[i])
    const best = left.at(-1)
    if (best) window.setTimeout(() => sfx.reveal(best.card.tier), 380)
    for (const p of left) tour.current?.hop(p.card) // each drops its pin; the last call, the best card, steers the camera
    setFlipped(pulls.map(() => true))
  }
  const allFlipped = flipped.length > 0 && flipped.every(Boolean)

  // Desktop with the globe tour: the cards reveal in a small row at the bottom while the map, above them, flies to
  // each place; once every card is turned they grow back into the big centred row (developer, 2026-11-28).
  const [compact, setCompact] = useState(false)
  // True while the cards grow back: clicks wait, so one meant for Done can't land on a moving card (it opened the card
  // in an automated run, 2026-11-28)
  const [growing, setGrowing] = useState(false)
  const hurried = useRef(false) // Reveal all: grow back straight away, no pause to look at the last place
  // "See the route" (developer, 2026-11-29): once every card is up close, lower them again to look at the map, the route
  // and the stamps; "Back to cards" brings them up again
  const [routeView, setRouteView] = useState(false)
  const resize = (small: boolean) => {
    const cards = cardEls.current.filter(Boolean) as HTMLElement[]
    const before = Flip.getState(cards)
    flushSync(() => { setCompact(small); setGrowing(true) })
    // scale: the cards grow as a transform. Flip's default animates width and height, which re-laid out and repainted
    // every card (all sized in cqw) on every frame (developer, 2026-12-04: the grow was laggy)
    Flip.from(before, { duration: calm() ? 0 : 0.75, ease: 'power3.inOut', stagger: 0.03, scale: true })
    window.setTimeout(() => setGrowing(false), 950)
  }
  const toggleRoute = () => {
    const on = !routeView
    setRouteView(on)
    resize(on)
    tour.current?.explore(on)
    if (on) window.setTimeout(() => tour.current?.overview(), 120) // after the row has started to shrink, so the padding is right
  }
  const wide = useWide()
  useEffect(() => { setCompact(fx === 'full' && wide && !!pulls) }, [pulls, fx, wide])
  useEffect(() => {
    if (!compact || !allFlipped || routeView) return
    const t = window.setTimeout(() => {
      const cards = cardEls.current.filter(Boolean) as HTMLElement[]
      const before = Flip.getState(cards)
      flushSync(() => { setCompact(false); setGrowing(true) })
      Flip.from(before, { duration: 0.75, ease: 'power3.inOut', stagger: 0.03, scale: true }) // a transform, see resize()
      // Clicks come back when the grow is over (0.75 s + 4 x 0.03 s stagger). A timer, not the animation's onComplete,
      // which did not fire in testing and left Done hidden for good.
      window.setTimeout(() => setGrowing(false), 950)
    }, hurried.current ? 300 : 1100) // a beat to look at the last place first (not after Reveal all)
    return () => clearTimeout(t)
  }, [compact, allFlipped, routeView])
  const special = (p: Pulled) => p.card.tier === 'Epic' || p.card.tier === 'Legendary' || p.card.tier === 'Mythic'
  const [spotlight, setSpotlight] = useState(-1)

  const stamp = (p: Pulled) => stampOf({ ...p, at: openedAt }, state)

  // Phones: one big card at a time in a swipeable row (scroll snap); tap a card to turn it. The dots under the row
  // follow the card in view.
  const phone = useIsPhone()
  const row = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  useEffect(() => {
    if (!phone || phase !== 'cards' || !pulls || !row.current) return
    const els = cardEls.current.slice(0, pulls.length).filter(Boolean) as HTMLButtonElement[]
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const i = els.indexOf(e.target as HTMLButtonElement)
        setCurrent(i)
        // Swiping only moves between cards; each one waits for a tap. The globe follows a card that is already turned,
        // never a face-down one (that would give its place away).
        if (flippedRef.current[i]) tour.current?.hop(pulls[i].card, 0.7)
      }
    }, { root: row.current, threshold: 0.7 })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, phase, pulls])
  const flippedRef = useRef(flipped)
  flippedRef.current = flipped
  // Where the tour puts each place: the middle of the biggest free space above or below the cards
  const focusY = () => {
    const box = screen.current?.getBoundingClientRect(), r = row.current?.getBoundingClientRect()
    if (!box || !r) return 0
    const above = r.top - box.top, below = box.bottom - r.bottom
    return below >= above ? r.bottom - box.top + below / 2 : above / 2
  }
  const goTo = (i: number) => cardEls.current[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })

  // A pack bought in the shop opens straight away. Above the early return: hooks after it crashed every pack
  // opening ("Rendered fewer hooks than expected", found 2026-12-03)
  const startRef = useRef(start)
  startRef.current = start
  useEffect(() => {
    if (!request) return
    if (request.kind === 'bought') lastSpec.current = request.spec ?? { type: 'normal' }
    void startRef.current(request.kind, request.look)
  }, [request])

  // The shop's big pack leans toward the pointer (developer, 2026-12-05: "when you hover over the pack itself, the pack
  // like slightly moves"); CSS reads --rx/--ry/--mx (hud.css, .ms-tilt). A wrapper moves, so the pack's own box (where
  // an opening flies from) stays put.
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5
    const st = e.currentTarget.style
    st.setProperty('--ry', `${(x * 16).toFixed(2)}deg`); st.setProperty('--rx', `${(-y * 12).toFixed(2)}deg`); st.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`)
  }
  const untilt = (e: React.PointerEvent<HTMLDivElement>) => { const st = e.currentTarget.style; st.removeProperty('--rx'); st.removeProperty('--ry'); st.removeProperty('--mx') }

  if (pulls) {
    const best = pulls[pulls.length - 1]
    const foil = `${best.variant ? `${VARIANT_LABEL[best.variant]} ` : ''}${best.foil ? 'Foil ' : ''}`
    const ready = phase === 'cards'
    // overflow-clip on the outer box: the pack's light rays and the cards in flight reached past the screen, so the
    // opening could be scrolled mid-animation (developer, 2026-12-05); only the real content sets the height now
    return (
      <div ref={screen} className={`relative flex min-h-full flex-col overflow-clip ${routeView ? 'route-view' : ''}`}>
      {fx === 'full' ? <TourMap key={openedAt} first={pulls[0].card} tour={tour} focusY={focusY} bright={compact} settled={allFlipped && !compact && !growing}
        region={(c) => regionName(pool, c.region)} /> : null}
      <div ref={stage} onPointerDownCapture={() => { if (phase === 'opening' && opening.current && opening.current.time() > 0.25) opening.current.progress(1) }} className={`relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center gap-3 lg:max-w-none ${compact ? 'lg:justify-end lg:pb-4' : 'lg:justify-center'} max-sm:min-h-[100dvh] max-sm:justify-end max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))] overflow-x-clip px-4 py-3 sm:gap-6 sm:py-6 ${ready ? '' : 'min-h-[calc(100dvh-110px)] sm:min-h-[660px]'}`}>
        {pulls[0]?.local ? <p className="op-kicker">Local pack · near {pulls[0].local}</p> : null}
        <p className={`text-sm text-muted transition-opacity duration-300 ${ready ? '' : 'opacity-0'} ${compact ? 'rounded-full bg-ground/80 px-3 py-1 text-ink' : ''}`}>{!allFlipped ? (phone ? 'Swipe through your cards and tap each one to reveal it.' : 'Click each card to reveal it, or Reveal all.') : sellNote ? sellNote : routeView ? `Your route: ${pulls.length} places` : 'Tap a card to look closer.'}</p>
        <div key={openedAt} ref={row} className={`-mx-4 -my-6 flex w-[calc(100%+2rem)] snap-x snap-mandatory gap-4 px-[calc(50vw-min(43vw,(100dvh-430px)*5/14))] py-6 sm:mx-0 sm:my-0 sm:py-0 sm:grid sm:w-full sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 lg:grid-cols-5 pack-row ${compact ? 'pack-row-compact' : ''} ${market && allFlipped && !routeView ? 'has-stars' : ''} ${ready ? 'overflow-x-auto overscroll-x-contain [scrollbar-width:none]' : 'overflow-visible'}`}>
          {pulls.map((p, i) => (
            <button
              key={p.card.id}
              ref={(el) => { cardEls.current[i] = el }}
              className={`flip relative aspect-[5/7] text-left transition-opacity duration-300 ${charging >= 0 && charging !== i ? 'opacity-30' : ''} ${charging === i ? 'z-10 is-charging' : ''} ${spotlight === i ? 'spotlight' : ''} ${epicBurst === i ? 'epic-pop' : ''} ${phase === 'pack' ? 'invisible' : ''} ${ready && !growing ? '' : 'pointer-events-none'} ${flipped[i] ? 'flipped' : ''} ${p.pullId && sold.includes(p.pullId) ? 'is-sold' : ''} w-[min(86vw,(100dvh-430px)*5/7)] shrink-0 snap-center sm:w-full`}
              onClick={() => {
                if (phone && i !== current) { goTo(i); return } // a peeking card: bring it to the middle first
                if (flipped[i]) { openStamps.current = market?.stamps ?? 0; setOpen(p) } else flip(i)
              }}
              aria-label={flipped[i] ? `${p.variant ? `${VARIANT_LABEL[p.variant]} ` : ''}${p.foil ? 'Foil ' : ''}${p.card.label}, ${p.card.tier}` : `Flip card ${i + 1}`}
            >
              <span className={`charge-light charge-${p.card.tier.toLowerCase()}`} aria-hidden />
              <span className={`charge-core charge-${p.card.tier.toLowerCase()}`} aria-hidden />
              {charging === i ? SPARK_DIRS.map(([dx, dy], k) => (
                <span key={`c${k}`} className={`charge-spark charge-${p.card.tier.toLowerCase()}`} aria-hidden
                  style={{ '--dx': `${dx * 1.6}px`, '--dy': `${dy * 1.3}px`, '--dur': `${CHARGE_SECONDS[p.card.tier]}s`, animationDelay: `${(k % 6) * 0.12}s` } as CSSProperties} />
              )) : null}
              {ping === i ? <SurveyPing /> : null}
              {epicBurst === i ? (
                <>
                  <span className="epic-ring" />
                  {SPARK_DIRS.map(([dx, dy], k) => <span key={k} className="epic-spark" style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties} />)}
                </>
              ) : null}
              <div className="flip-inner">
                <div className="flip-face"><CardBack tier={p.card.tier} /></div>
                <div className="flip-face flip-front">
                  {flipped[i] || featured === i ? <CardFace pool={pool} card={p.card} serial={p.serial} foil={p.foil} variant={p.variant} stamp={stamp(p)} /> : null}
                  {market && flipped[i] && p.pullId && !sold.includes(p.pullId) ? (
                    <StarButton nested className="rv-star" on={favs.has(p.pullId)} onToggle={() => { void market.calls.star([p.pullId!], !favs.has(p.pullId!)).catch((e) => setSellNote((e as Error).message)) }} />
                  ) : null}
                  {flipped[i] && p.fresh ? <span className="rv-new" aria-label={`New card, ${p.fresh} Stamps`}>New <b>+<StampIcon />{p.fresh}</b></span> : null}
                </div>
              </div>
            </button>
          ))}
        </div>
        {phone && ready ? (
          <div className="-mt-2 flex items-center gap-2" aria-label={`Card ${current + 1} of ${pulls.length}`}>
            {pulls.map((p, i) => (
              <button key={i} onClick={() => goTo(i)} aria-label={`Card ${i + 1}`}
                className={`h-2 rounded-full transition-all ${i === current ? 'w-6 bg-[#ff7a3d]' : 'w-2 bg-[#4a4d52]'} ${special(p) && !flipped[i] ? 'ring-2 ring-[#ececea]/60' : ''}`} />
            ))}
          </div>
        ) : null}
        {ready && flipped[pulls.length - 1] && (!phone || current === pulls.length - 1) && best.serial != null ? (
          <p className="serial-in op-serial" style={{ color: TIER_COLOR[best.card.tier] }}>
            {best.cap ? `${foil}${best.card.label}: copy #${best.serial} of ${best.cap.toLocaleString('en-US')}`
                : `${foil}${best.card.label}: ${best.card.tier} #${best.serial?.toLocaleString('en-US')}`}
          </p>
        ) : null}
        <div className={`flex gap-3 transition-opacity duration-300 ${ready && !(allFlipped && !routeView && (compact || growing)) ? '' : 'pointer-events-none opacity-0'}`}>
          {!allFlipped ? (
            <button className="op-ghost press" onClick={revealAll}>Reveal all</button>
          ) : (
            <>
              {tour.current && wide ? (
                <button className={`op-ghost press ${routeView ? 'is-on' : ''}`} onClick={toggleRoute} disabled={growing}>
                  {routeView ? 'Back to cards' : 'See the route'}
                </button>
              ) : null}
              {market && sellable.length ? (
                <TwoStep className="op-ghost op-qs press" danger confirm={`Tap again to sell ${sellable.length}`}
                  label={<>Quick sell {sellable.length} · <Cost n={sellable.reduce((a, x) => a + x.price, 0)} /></>}
                  onGo={() => quickSellAll(sellable.map((x) => x.pullId))} />
              ) : null}
              <button className="op-ghost press" onClick={() => setPulls(null)}>Done</button>
              {state.packs > 0 ? (
                <button className="op-cta press" onClick={() => { setPulls(null); setSpotlight(-1); start('normal') }}>
                  Open another <span className="op-left">({state.packs} left)</span>
                </button>
              ) : onBuy && live?.stamps != null && live.stamps >= PRICES[lastSpec.current.type] ? (
                <button className="op-cta press" disabled={!!busy} onClick={() => { const spec = lastSpec.current; setPulls(null); setSpotlight(-1); onBuy(spec) }}>
                  Buy another · <Cost n={PRICES[lastSpec.current.type]} />
                </button>
              ) : null}
            </>
          )}
        </div>
        {!ready ? (
          <div ref={packWrap} className="absolute inset-x-0 z-20 flex justify-center max-sm:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:top-28 lg:inset-y-0 lg:top-0 lg:items-center">
            <Pack key={openedAt} kind={look} place={pulls[0]?.local} art={packArt} hint={bestTier(pulls)} fakeFrom={fakeFrom} onTorn={() => setPhase('opening')} />
          </div>
        ) : null}
        {market && ready ? createPortal(<span ref={chip} className="op-stamps"><StampsChip stamps={heldStamps ?? market.stamps} onClick={() => {}} /></span>, document.body) : null}
        {open ? <CardModal pool={pool} card={open.card} serial={open.serial} foil={open.foil} variant={open.variant} stamp={stamp(open)} onClose={() => setOpen(null)}
          onSold={soldFromView}
          each={market && open.pullId && !sold.includes(open.pullId) ? [{ pullId: open.pullId, serial: open.serial, fav: favs.has(open.pullId), listing: mine.get(open.pullId)?.listing }] : undefined} /> : null}
        {featured >= 0 ? (
          <Reveal pool={pool} pull={pulls[featured]} stamp={stamp(pulls[featured])}
            onDone={() => {
              // Already seen in the walkout: lay it face up in the row without a second flip
              const inner = cardEls.current[featured]?.querySelector<HTMLElement>('.flip-inner')
              if (inner) { inner.style.transition = 'none'; window.setTimeout(() => { inner.style.transition = '' }, 100) }
              tour.current?.jump(pulls[featured].card)
              setOneFlipped(featured); setFeatured(-1)
            }} />
        ) : null}
      </div>
      </div>
    )
  }

  const next = state.nextRefill ? state.nextRefill - now : null
  const here = whereAmI(state)
  const ready = localReady(state, now)

  const localLeft = nextLocalAt(state, now) - now
  const canBuy = live && live.stamps != null && live.stamps >= PACK_PRICE
  const stamps = live?.stamps ?? 0
  // The real game asks for the location when you open it, so an unknown place still counts as ready
  const localOk = live ? live.location !== 'denied' && (here ? ready : true) : ready
  const regions = rotation(now)
  const nextRegion = DAY_MS - (now % DAY_MS)
  const refillPart = next != null ? 1 - Math.max(0, Math.min(1, next / REFILL_MS)) : 0
  const buyIt = (spec: PackSpec) => { if (!busy && onBuy) onBuy(spec) }
  // The map's pack panel is a mini shop (developer, 2026-12-03: "a full redesign of that panel as a mini shop that you
  // can buy straight from the main menu, and free vouchers for packs"): your vouchers, the pack, today's region packs,
  // the local pack, and a way into the full Packs page.
  return (
    <>
      <section className="h-packs ms" aria-label="Shop">
        <div className="h-title"><h1>Pull the Planet</h1><p>North America, series 1</p></div>
        <div className="h-panel ms-panel">
          <header className="ms-head">
            <h2>Shop</h2>
            {onShop ? <button className="ms-all press" onClick={onShop}>All packs <span aria-hidden>→</span></button> : null}
          </header>

          {/* Vouchers: free packs, one an hour (up to 3), and the free local pack, one every 6 hours */}
          <div className={`ms-vouchers ${live ? 'has-5' : ''}`} aria-label="Free vouchers">
            {Array.from({ length: MAX_PACKS }, (_, i) => {
              const on = i < state.packs, filling = i === state.packs && next != null
              return (
                <button key={i} className={`vc press ${on ? 'is-on' : ''}`} disabled={!on || !!busy} onClick={() => start('normal')}
                  aria-label={on ? 'Free pack voucher: open a pack' : filling ? `Free pack voucher, ready in ${countdown(next!)}` : 'Free pack voucher, used'}>
                  <span className="vc-k">Free</span><span className="vc-v">Pack</span>
                  {filling ? <i className="vc-fill" style={{ width: `${refillPart * 100}%` }} /> : null}
                </button>
              )
            })}
            <button className={`vc vc-local press ${localOk ? 'is-on' : ''}`} disabled={!localOk || !!busy} onClick={() => (!here && !live ? onChangeHere() : start('local'))}
              aria-label={localOk ? 'Free local pack voucher: open it' : `Free local pack voucher, ready in ${countdown(localLeft)}`}>
              <span className="vc-k">Free</span><span className="vc-v">Local</span>
            </button>
            {live ? (
              <button className={`vc vc-premium press ${state.premium ? 'is-on' : ''}`} disabled={!state.premium || !!busy} onClick={() => start('premium')}
                aria-label={state.premium ? 'Free premium pack voucher: open it' : "Free premium pack voucher: finish all of today's quests to get one"}>
                <span className="vc-k">{state.premium ? 'Free' : 'Quests'}</span><span className="vc-v">Premium</span>
                {state.premium && state.premium > 1 ? <span className="vc-n">×{state.premium}</span> : null}
              </button>
            ) : null}
          </div>
          <p className="ms-note tabular-nums">
            {state.packs ? `${state.packs} free pack${state.packs === 1 ? '' : 's'} to open` : 'No free packs'}
            {next != null ? ` · next in ${countdown(next)}` : ' · all ready'}
          </p>

          {/* The packs, one at a time with arrows (developer, 2026-12-03: the panel was too tall; more packs can join) */}
          {(() => {
            const slides = [
              {
                id: 'normal', look: 'normal' as PackLook, art: 0, title: 'Standard pack', text: 'Five places from anywhere in North America.',
                acts: (
                  <>
                    {state.packs ? (
                      <button disabled={!!busy} onClick={() => start('normal')} className="h-cta ms-go press">{busy === 'normal' ? 'Opening…' : 'Open free'}</button>
                    ) : live ? (
                      <button disabled={!canBuy || !!busy} onClick={() => buyIt({ type: 'normal' })} className="h-cta ms-go press">
                        {busy === 'bought' ? 'Opening…' : <>Buy <span className="h-cost" aria-label={`${PACK_PRICE} Stamps`}><StampIcon />{PACK_PRICE}</span></>}
                      </button>
                    ) : <button disabled className="h-cta ms-go">No free packs</button>}
                    {state.packs && live ? <button className="ms-buy2 press" disabled={!canBuy || !!busy} onClick={() => buyIt({ type: 'normal' })}>Buy one <span className="ms-price2"><StampIcon />{PACK_PRICE}</span></button> : null}
                  </>
                ),
              },
              ...(live ? [{
                id: 'premium', look: 'premium' as PackLook, art: 3, title: 'Premium pack', text: "About three times the chance of anything rare. Clear today's quests for a free one.",
                acts: state.premium ? (
                  <button disabled={!!busy} onClick={() => start('premium')} className="ms-premium-go press">{busy === 'premium' ? 'Opening…' : 'Open free'}</button>
                ) : (
                  <button className="ms-premium-go press" disabled={stamps < PRICES.premium || !!busy} onClick={() => buyIt({ type: 'premium' })}>
                    Buy <span className="h-cost" aria-label={`${PRICES.premium} Stamps`}><StampIcon />{PRICES.premium}</span>
                  </button>
                ),
              }] : []),
            ]
            const i = Math.min(slide, slides.length - 1), cur = slides[i]
            const go = (d: number) => setSlide((i + d + slides.length) % slides.length)
            return (
              <div className={`ms-main ms-slide-${cur.id}`}>
                {/* Outside the keyed part: the arrows and dots stay put, only the pack, text and price change */}
                {slides.length > 1 ? (
                  <div className="ms-nav">
                    <button className="ms-arrow press" onClick={() => go(-1)} aria-label="Previous pack"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden><path d="M15 5l-7 7 7 7" /></svg></button>
                    <span className="ms-dots" aria-hidden>{slides.map((x, k) => <i key={x.id} className={k === i ? 'is-on' : ''} />)}</span>
                    <button className="ms-arrow press" onClick={() => go(1)} aria-label="Next pack">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden><path d="M9 5l7 7-7 7" /></svg>{state.premium && cur.id !== 'premium' ? <i className="ms-arrow-dot" aria-label="Free premium pack ready" /> : null}
                    </button>
                  </div>
                ) : null}
                <div key={cur.id} className="ms-main-in">
                  <div ref={mainPack} className="ms-main-art" onPointerMove={tilt} onPointerLeave={untilt}><div className="ms-tilt"><PackFace kind={cur.look} art={cur.art} /><i className="ms-sheen" aria-hidden /></div></div>
                  <div className="ms-main-text">
                    <div className="ms-title-row">
                      <h3>{cur.title}</h3>
                    </div>
                    <p>{cur.text}</p>
                    {cur.acts}
                  </div>
                </div>
              </div>
            )
          })()}

          {/* The local pack, explained */}
          <div className={`ms-local ${localOk ? 'is-ready' : ''}`}>
            <span ref={localIcon} className="ms-local-art" aria-hidden><PackFace kind="local" art={0} place={here?.label} /></span>
            <div className="ms-local-text">
              <h3>Local pack</h3>
              <p>{here ? `Five places within 50 km of ${here.label}` : 'Five places within 50 km of you'}, stamped with the town. Free every {LOCAL_EVERY_MS / 3_600_000} hours.</p>
              {live && live.location === 'denied' ? <p className="ms-warn">Turn on location for this site in your browser to use it.</p>
                : localOk ? (
                  <button onClick={() => (!here && !live ? onChangeHere() : void start('local'))} disabled={!!busy} className="h-local-go press">
                    {busy === 'local' ? 'Finding places near you…' : !here && !live ? 'Pick where you are' : live && live.location !== 'granted' ? 'Allow location & open' : 'Open free'}
                  </button>
                ) : (
                  <>
                    <span className="ms-local-wait tabular-nums">Next free one in {countdown(localLeft)}</span>
                    {live ? <button className="ms-buy2 ms-buy2-local press" disabled={stamps < PRICES.local || !!busy} onClick={() => buyIt({ type: 'local' })}>Buy <span className="ms-price2"><StampIcon />{PRICES.local}</span></button> : null}
                  </>
                )}
            </div>
          </div>

          {/* Today's region packs (real game: bought with Stamps) */}
          {live ? (
            <div className="ms-regions">
              <div className="ms-row-head"><h3>Today's region packs</h3><span className="tabular-nums">new in {countdown(nextRegion)}</span></div>
              <div className="ms-region-row">
                {regions.map((r) => {
                  const f = regionPack(pool, r), price = PRICES[r.type]
                  return (
                    <button key={r.id} className="ms-region press" disabled={stamps < price || !!busy} onClick={() => buyIt(r)} aria-label={`Buy a ${f.name} pack for ${price} Stamps`}>
                      <span className="ms-region-art"><PackFace art={PACK_ART[r.id] ?? 0} name={f.name} today /></span>
                      <b>{f.name}</b>
                      <span className="ms-price"><StampIcon />{price}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <p className="h-sub ms-tools">
            {!live ? <><button onClick={onAddPack}>demo: add one</button>{here ? <> · <button onClick={onChangeHere}>demo: I'm somewhere else</button></> : null}{here && !ready ? <> · <button onClick={onResetLocal}>demo: new local now</button></> : null}</>
              : live.reset ? <><button onClick={() => { void live.reset!('normal').catch((e) => setNotice(String(e.message ?? e))) }}>testing: refill</button>
                {' · '}<button onClick={() => { void live.reset!('local').catch((e) => setNotice(String(e.message ?? e))) }}>testing: local</button></> : null}
          </p>
        </div>
      </section>
      {state.opened === 0 && state.hometown ? <p className="h-hint">Your first pack holds a place near {state.hometown.label}.</p> : null}
      {notice ? <p className="h-hint h-hint-error" role="alert">{notice}</p> : null}
    </>
  )
}

/** A Rare's reveal (redesign 2026-12-03, replacing the Expedition ink splash): a survey ping, blue rings going out from
 *  behind the card like a benchmark being found. */
function SurveyPing() {
  return <span className="survey-ping" aria-hidden><i /><i /><i /></span>
}
