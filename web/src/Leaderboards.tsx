// Leaderboards (developer, 2026-12-04: "add leaderboards ... categories for like most stamps, rarest cards, most
// discovered"). A tab of the Awards page. The real game reads the server's public score sheets (leaders/{uid}, kept
// by server/functions/src/leaders.ts): the top 50 of the chosen board, and your own place even when you're further
// down. The demo has made-up players around you. Styles in pages.css (.lb-*).
import { PlayerName } from './Showcase'
import { useEffect, useState, type CSSProperties } from 'react'
import { collection, doc, getCountFromServer, getDoc, getDocs, getFirestore, limit, orderBy, query, where } from 'firebase/firestore'
import type { Stats } from './awards'
import type { Tier } from './data'
import { StampIcon } from './Hud'
import { MEDAL } from './Achievements'
import { firebase } from './remote'

export type Board = 'places' | 'rarity' | 'stamps'
export interface Leader { uid: string; name: string; stamps: number; places: number; rarity: number; mythic: number; legendary: number; epic: number }
const TOP = 50

// The same points as the server (leaders.ts): keep the two in step
const POINTS: Record<Tier, number> = { Common: 1, Rare: 3, Epic: 10, Legendary: 50, Mythic: 500 }
const LIMITED_POINTS = 100, OBSIDIAN_POINTS = 1000
export const rarityScore = (st: Stats) => (Object.keys(POINTS) as Tier[]).reduce((a, t) => a + (st.byTier[t] ?? 0) * POINTS[t], 0)
  + st.limited * LIMITED_POINTS + st.obsidian * OBSIDIAN_POINTS

const BOARDS: { k: Board; label: string; unit: string; about: string }[] = [
  { k: 'places', label: 'Most discovered', unit: 'places', about: 'Different places found. Places you sold or traded away still count.' },
  { k: 'rarity', label: 'Rarest cards', unit: 'points', about: `Points for every place found: Common ${POINTS.Common}, Rare ${POINTS.Rare}, Epic ${POINTS.Epic}, Legendary ${POINTS.Legendary}, Mythic ${POINTS.Mythic}. Each limited-run copy adds ${LIMITED_POINTS}, each Obsidian 1 of 1 adds ${OBSIDIAN_POINTS.toLocaleString('en-US')}.` },
  { k: 'stamps', label: 'Most Stamps', unit: 'Stamps', about: 'Stamps you have right now.' },
]

interface Loaded { top: Leader[]; me: Leader | null; rank: number | null }

/** The real game: the top of a board, your sheet and your rank (players with more, plus one). */
async function load(board: Board, uid: string): Promise<Loaded> {
  const db = getFirestore(firebase())
  const all = collection(db, 'leaders')
  const [top, mine] = await Promise.all([getDocs(query(all, orderBy(board, 'desc'), limit(TOP))), getDoc(doc(db, 'leaders', uid))])
  const me = mine.exists() ? ({ ...mine.data(), uid } as Leader) : null
  const at = top.docs.findIndex((d) => d.id === uid)
  const rank = at >= 0 ? at + 1 : me ? (await getCountFromServer(query(all, where(board, '>', me[board])))).data().count + 1 : null
  return { top: top.docs.map((d) => ({ ...d.data(), uid: d.id }) as Leader), me, rank }
}

// The demo: made-up players, the same every visit, with you placed among them
const NAMES = ['tidepool', 'Marisol_K', 'northbound', 'quietcartographer', 'Jae', 'hollowpine', 'Benedikt22', 'saltflats', 'Okonkwo', 'littlecompass', 'driftwood_ana', 'Ptarmigan']
function demoBoard(board: Board, you: Leader): Loaded {
  const people = NAMES.map((name, i): Leader => {
    const places = Math.round(1400 / (i + 1.3)) + 7 * i
    const mythic = i < 2 ? 2 - i : 0, legendary = Math.round(places * 0.012), epic = Math.round(places * 0.06)
    return { uid: `demo-${i}`, name, places, mythic, legendary, epic, stamps: Math.round(5200 / (((i * 7) % 12) + 1.5)),
      rarity: mythic * POINTS.Mythic + legendary * POINTS.Legendary + epic * POINTS.Epic + Math.round(places * 0.2) * POINTS.Rare + Math.round(places * 0.72) }
  })
  const top = [...people, you].sort((a, b) => b[board] - a[board])
  return { top, me: you, rank: top.indexOf(you) + 1 }
}

function Row({ l, i, board, me }: { l: Leader; i: number; board: Board; me: boolean }) {
  return (
    <li className={`lb-row ${me ? 'is-me' : ''} ${i < 3 ? 'is-podium' : ''}`} style={i < 3 ? ({ '--m': MEDAL[3 - i] } as CSSProperties) : undefined}>
      <span className="lb-rank tabular-nums">{i < 3 ? <i aria-hidden /> : null}{(i + 1).toLocaleString('en-US')}</span>
      <span className="lb-name">{me ? l.name : <PlayerName name={l.name} />}{me && l.name !== 'You' ? <small>You</small> : null}</span>
      {board === 'rarity' ? (
        <span className="lb-tiers tabular-nums" aria-label={`${l.mythic} Mythic, ${l.legendary} Legendary, ${l.epic} Epic`}>
          {l.mythic ? <span className="lb-t lb-t-mythic">{l.mythic} Mythic</span> : null}
          {l.legendary ? <span className="lb-t lb-t-legendary">{l.legendary} Leg.</span> : null}
          {l.epic ? <span className="lb-t lb-t-epic">{l.epic} Epic</span> : null}
        </span>
      ) : null}
      <b className="lb-val tabular-nums">{board === 'stamps' ? <StampIcon /> : null}{l[board].toLocaleString('en-US')}</b>
    </li>
  )
}

export function Leaderboards({ uid, demoYou }: { /** real game: the player */ uid?: string; /** demo: you, worked out from your cards */ demoYou?: Leader }) {
  const [board, setBoard] = useState<Board>(() => (localStorage.getItem('ptp-board') as Board | null) ?? 'places')
  const [data, setData] = useState<Loaded | null>(null)
  const [err, setErr] = useState(false)
  const [n, setN] = useState(0) // bump to load again
  useEffect(() => {
    try { localStorage.setItem('ptp-board', board) } catch { /* this visit only */ }
    if (!uid) { setData(demoYou ? demoBoard(board, demoYou) : null); return }
    let on = true
    setData(null); setErr(false)
    load(board, uid).then((d) => { if (on) setData(d) }, () => { if (on) setErr(true) })
    return () => { on = false }
  }, [board, uid, demoYou, n])
  const b = BOARDS.find((x) => x.k === board)!
  const meIn = data?.me && data.top.some((l) => l.uid === data.me!.uid)
  return (
    <div className="lb">
      <div className="at-chips lb-boards" role="tablist" aria-label="Leaderboard">
        {BOARDS.map((x) => (
          <button key={x.k} role="tab" aria-selected={board === x.k} className={`press ${board === x.k ? 'on' : ''}`} onClick={() => setBoard(x.k)}>{x.label}</button>
        ))}
      </div>
      <p className="lb-about">{b.about}{uid ? null : ' The other players here are made up; the real game ranks everyone.'}</p>
      {data?.me && data.rank ? (
        <div className="h-panel lb-you">
          <div><b className="tabular-nums">#{data.rank.toLocaleString('en-US')}</b><span>your place</span></div>
          <div><b className="tabular-nums">{board === 'stamps' ? <StampIcon /> : null}{data.me[board].toLocaleString('en-US')}</b><span>{b.unit}</span></div>
        </div>
      ) : null}
      {err ? (
        <p className="mk-empty">Couldn't load the leaderboard. <button className="lb-retry" onClick={() => setN((x) => x + 1)}>Try again</button></p>
      ) : !data ? (
        <ol className="lb-list is-loading" aria-busy>{Array.from({ length: 8 }, (_, i) => <li key={i} className="lb-row lb-ghost" />)}</ol>
      ) : !data.top.length ? (
        <p className="mk-empty">Nobody on this board yet.</p>
      ) : (
        <ol className="lb-list">
          {data.top.map((l, i) => <Row key={l.uid} l={l} i={i} board={board} me={l.uid === data.me?.uid} />)}
          {data.me && data.rank && !meIn ? (<>
            <li className="lb-gap" aria-hidden>···</li>
            <Row l={data.me} i={data.rank - 1} board={board} me />
          </>) : null}
        </ol>
      )}
    </div>
  )
}
