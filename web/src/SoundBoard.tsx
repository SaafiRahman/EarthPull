// Dev view at /#sounds (sound pass, 2026-12-04): every sound in the game on one page, to listen to and compare, with
// where each one plays and whether it is new, redone or unchanged. "Measure" renders each sound offline and shows its
// length and peak level (0 dB is the most the speakers can take; the loudest moments should stay under about -3 dB).
import { useEffect, useState } from 'react'
import { isMuted, onMuteChange, renderSound, setMuted, sfx } from './sfx'
import type { Tier } from './data'

type Item = { name: string; where: string; play: () => void; tag?: 'new' | 'redone'; /** for Measure: one call, no timers */ m?: () => void }
const TIERS: Tier[] = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic']

const GROUPS: [string, Item[]][] = [
  ['Everywhere', [
    { name: 'Tap', where: 'Any button', play: () => sfx.tap(), tag: 'new' },
    { name: 'Toggle on / off', where: 'Filters, the Effects setting, the sound switch', play: () => { sfx.toggle(true); setTimeout(() => sfx.toggle(false), 350) }, tag: 'new', m: () => sfx.toggle(true) },
    { name: 'Menu open / close', where: 'Atlas filter menus, notifications', play: () => { sfx.menu(true); setTimeout(() => sfx.menu(false), 450) }, tag: 'new', m: () => sfx.menu(true) },
    { name: 'Page', where: 'Moving between Map, Atlas, Packs, Market, Profile', play: () => sfx.page(), tag: 'new' },
    { name: 'Card view open / close', where: 'Opening a card anywhere', play: () => { sfx.cardOpen(); setTimeout(() => sfx.cardClose(), 600) }, tag: 'new', m: () => sfx.cardOpen() },
    { name: 'Star / unstar', where: 'The star on a card', play: () => { sfx.star(true); setTimeout(() => sfx.star(false), 700) }, tag: 'new', m: () => sfx.star(true) },
    { name: 'Saved', where: 'Username saved, hometown found, report sent', play: () => sfx.success(), tag: 'new' },
    { name: 'Error', where: 'A failed sale, buy or claim; a name taken', play: () => sfx.error(), tag: 'new' },
  ]],
  ['Stamps and the market', [
    { name: 'Buy', where: 'Buying a pack or a card', play: () => sfx.buy(), tag: 'new' },
    { name: 'Coins: small / medium / big', where: 'Quick sell (by how many Stamps came in)', play: () => { sfx.coins(10); setTimeout(() => sfx.coins(40), 800); setTimeout(() => sfx.coins(300), 1700) }, tag: 'new', m: () => sfx.coins(300) },
    { name: 'Listed / taken down', where: 'Putting a card up for sale, cancelling it', play: () => { sfx.listed(); setTimeout(() => sfx.unlisted(), 900) }, tag: 'new', m: () => sfx.listed() },
    { name: 'Quest ready', where: 'A daily quest is finished', play: () => sfx.questReady(), tag: 'new' },
    { name: 'Claim', where: 'Claiming a quest reward', play: () => sfx.claim(20), tag: 'new' },
    { name: 'Notification', where: 'One of your cards sold', play: () => sfx.notify(), tag: 'new' },
  ]],
  ['Pack opening', [
    { name: 'Land', where: 'The pack drops in', play: () => sfx.land() },
    { name: 'Tear', where: 'Dragging across the pack (hold for 1.2 s)', play: () => {
      let p = 0
      const t = setInterval(() => { p += 0.05; sfx.hum(p); if (Math.random() < 0.5) sfx.crinkle(); if (p >= 1) { clearInterval(t); sfx.humStop(); sfx.pop(); sfx.rip() } }, 60)
    } },
    { name: 'Upgrade', where: 'The pack glow jumps a rarity mid-tear', play: () => sfx.upgrade() },
    { name: 'Cards slide out', where: 'Five cards leave the pack', play: () => [0, 1, 2, 3, 4].forEach((i) => sfx.slide(i)), tag: 'redone' },
    { name: 'Cards land in the row', where: 'Each card snaps into place', play: () => [0, 1, 2, 3, 4].forEach((i) => setTimeout(() => sfx.tick(i), i * 110)), tag: 'redone', m: () => sfx.tick(4) },
    { name: 'Flip', where: 'A card turns over', play: () => sfx.flip(), tag: 'redone' },
    ...TIERS.map((t): Item => ({ name: `Reveal: ${t}`, where: 'The chime after a flip', play: () => { sfx.flip(); setTimeout(() => sfx.reveal(t), 380) }, tag: 'redone', m: () => sfx.reveal(t) })),
    { name: 'New card', where: 'The "New +Stamps" tag', play: () => sfx.fresh(), tag: 'new' },
    { name: 'Reveal all', where: 'The rest turn at once', play: () => sfx.shuffle(), tag: 'new' },
    { name: 'Grow / shrink', where: 'Cards come up big; See the route', play: () => { sfx.whoosh(true); setTimeout(() => sfx.whoosh(false), 600) }, tag: 'new', m: () => sfx.whoosh(true) },
    { name: 'Charge: Epic', where: 'Before an Epic turns', play: () => { sfx.charge(1.2, 'Epic'); setTimeout(() => { sfx.shock(); sfx.flip(); setTimeout(() => sfx.reveal('Epic'), 320) }, 1200) }, m: () => sfx.shock() },
    { name: 'Walkout: Legendary', where: 'Rumble, three steps, boom', play: () => {
      sfx.charge(1.6, 'Legendary'); setTimeout(() => sfx.rumble(2.8), 1600)
      ;[0, 1, 2].forEach((i) => setTimeout(() => sfx.sting(i), 2000 + i * 700))
      setTimeout(() => { sfx.boom(); sfx.shatter(false); setTimeout(() => sfx.reveal('Legendary'), 300) }, 4300)
    }, m: () => sfx.boom() },
    { name: 'Globe stamp + twinkle', where: 'A place lands on the globe', play: () => { sfx.stamp('Epic'); setTimeout(() => sfx.twinkle(), 400) }, tag: 'redone', m: () => sfx.stamp('Epic') },
  ]],
]

export function SoundBoard() {
  const [muted, setM] = useState(isMuted)
  useEffect(() => onMuteChange(setM), [])
  const [levels, setLevels] = useState<Record<string, string>>({})
  const measure = async () => {
    const out: Record<string, string> = {}
    for (const [, items] of GROUPS) for (const it of items) {
      if (it.name === 'Tear') continue // timers, not one call
      const buf = await renderSound(it.m ?? it.play, 2.5)
      let peak = 0, last = 0
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c)
        for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; if (v > 0.003) last = Math.max(last, i) }
      }
      out[it.name] = `${(last / buf.sampleRate).toFixed(2)} s, peak ${peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : '-∞'} dB`
    }
    setLevels(out)
    ;(window as unknown as { __levels?: Record<string, string> }).__levels = out
  }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-8" data-sfx="own">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold">Sounds</h1>
        <span className="text-sm text-muted">Click to listen. Tags: new, or redone in this pass.</span>
        <button className="at-btn press ml-auto" onClick={() => void measure()}>Measure</button>
        {muted ? <button className="at-btn press" onClick={() => setMuted(false)}>Sound is off: turn it on</button> : null}
      </header>
      {GROUPS.map(([title, items]) => (
        <section key={title} className="flex flex-col gap-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-widest text-muted">{title}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {items.map((it) => (
              <button key={it.name} data-sound={it.name} onClick={it.play}
                className="press flex flex-col items-start gap-0.5 rounded-xl border border-line bg-panel px-4 py-3 text-left hover:border-ink/40">
                <span className="flex items-center gap-2 font-semibold">{it.name}
                  {it.tag ? <span className={`rounded-full px-2 text-[11px] uppercase tracking-wider ${it.tag === 'new' ? 'bg-epic/25' : 'bg-legendary/25'}`}>{it.tag}</span> : null}
                </span>
                <span className="text-sm text-muted">{it.where}</span>
                {levels[it.name] ? <span className="text-xs tabular-nums text-muted">{levels[it.name]}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
