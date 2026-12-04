// Dev view at /#sounds (2026-12-04): every sound in the game on one page, with where it plays, to listen to and pick
// which to redo.
import { useEffect, useState } from 'react'
import { isMuted, onMuteChange, setMuted, sfx } from './sfx'
import type { Tier } from './data'

type Item = { name: string; where: string; play: () => void; tag?: 'new' }
const TIERS: Tier[] = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic']

const GROUPS: [string, Item[]][] = [
  ['Pack opening', [
    { name: 'Land', where: 'The pack drops in', play: () => sfx.land() },
    { name: 'Tear', where: 'Dragging across the pack: hum, crinkle, then the burst and rip', play: () => {
      let p = 0
      const t = setInterval(() => { p += 0.05; sfx.hum(p); if (Math.random() < 0.5) sfx.crinkle(); if (p >= 1) { clearInterval(t); sfx.humStop(); sfx.pop(); sfx.rip() } }, 60)
    } },
    { name: 'Upgrade', where: 'The pack glow jumps a rarity mid-tear', play: () => sfx.upgrade() },
    { name: 'Cards slide out', where: 'Five cards leave the pack', play: () => [0, 1, 2, 3, 4].forEach((i) => sfx.slide(i)) },
    { name: 'Cards land in the row', where: 'Each card snaps into place', play: () => [0, 1, 2, 3, 4].forEach((i) => setTimeout(() => sfx.tick(i), i * 110)) },
    { name: 'Flip', where: 'A card turns over', play: () => sfx.flip() },
    ...TIERS.map((t): Item => ({ name: `Reveal: ${t}`, where: 'Flip, then the chime', play: () => { sfx.flip(); setTimeout(() => sfx.reveal(t), 380) } })),
    { name: 'Epic', where: 'Charge, shockwave, flip, chime', play: () => { sfx.charge(1.2, 'Epic'); setTimeout(() => { sfx.shock(); sfx.flip(); setTimeout(() => sfx.reveal('Epic'), 320) }, 1200) } },
    { name: 'Legendary walkout', where: 'Charge, rumble, three steps, boom, gold leaf', play: () => {
      sfx.charge(1.6, 'Legendary'); setTimeout(() => sfx.rumble(2.8), 1600)
      ;[0, 1, 2].forEach((i) => setTimeout(() => sfx.sting(i), 2000 + i * 700))
      setTimeout(() => { sfx.boom(); sfx.shatter(false); setTimeout(() => sfx.reveal('Legendary'), 300) }, 4300)
    } },
    { name: 'Mythic glass', where: 'Holo glass breaking as a Mythic turns', play: () => { sfx.shatter(true); setTimeout(() => sfx.reveal('Mythic'), 300) } },
    { name: 'Globe stamp + twinkle', where: 'A place lands on the globe; stars over the map (Epic)', play: () => { sfx.stamp('Epic'); setTimeout(() => sfx.twinkle(), 400) } },
    { name: 'Quick sell: 5 cards', where: 'The cards riffle together, fly into the Stamps counter, the counter counts up', tag: 'new',
      play: () => { sfx.quickSell(5); setTimeout(() => sfx.stampsIn(), (0.26 + 4 * 0.03 + 0.06 + 4 * 0.035 + 0.34) * 1000) } },
    { name: 'Quick sell: 2 cards', where: 'The same with fewer cards', tag: 'new',
      play: () => { sfx.quickSell(2); setTimeout(() => sfx.stampsIn(), (0.26 + 0.03 + 0.06 + 0.035 + 0.34) * 1000) } },
  ]],
]

export function SoundBoard() {
  const [muted, setM] = useState(isMuted)
  useEffect(() => onMuteChange(setM), [])
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-8">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold">Sounds</h1>
        <span className="text-sm text-muted">Every sound in the game. Click to listen.</span>
        {muted ? <button className="at-btn press ml-auto" onClick={() => setMuted(false)}>Sound is off: turn it on</button> : null}
      </header>
      {GROUPS.map(([title, items]) => (
        <section key={title} className="flex flex-col gap-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-widest text-muted">{title}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {items.map((it) => (
              <button key={it.name} data-sound={it.name} onClick={it.play}
                className="press flex flex-col items-start gap-0.5 rounded-xl border border-line bg-panel px-4 py-3 text-left hover:border-ink/40">
                <span className="flex items-center gap-2 font-semibold">{it.name}
                  {it.tag ? <span className="rounded-full bg-epic/25 px-2 text-[11px] uppercase tracking-wider">{it.tag}</span> : null}
                </span>
                <span className="text-sm text-muted">{it.where}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
