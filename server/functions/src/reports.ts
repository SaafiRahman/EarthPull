// Bug reports and messages to the developer (developer, 2026-12-05: "privacy policies, bug reports, contacting
// developers"). The developer picked: saved in Firestore, read in the Firebase console; no address shown to players
// for these (the privacy page also gives an email for privacy requests).
//
// Firestore layout
//   reports/{autoId}        { uid, name, kind: bug | contact | privacy, text, reply?, page, ua, screen, at, status: 'new' }
//                           nobody can read or write it from the app (firestore.rules: no rule, so denied)
//   report_limits/{uid}     { since (ms), n }   at most MAX_PER_HOUR reports an hour per player
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { MarketError } from './market.js'

export const REPORT_KINDS = ['bug', 'contact', 'privacy'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]
export const MAX_PER_HOUR = 5
export const TEXT_MIN = 10
export const TEXT_MAX = 4000
const HOUR = 3_600_000

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Save one report. Returns its id. */
export async function sendReport(db: Firestore, uid: string, raw: Record<string, unknown>, now = Date.now()): Promise<string> {
  const kind = String(raw.kind ?? 'bug') as ReportKind
  if (!REPORT_KINDS.includes(kind)) throw new MarketError('invalid-argument', 'Pick what this is about.')
  const text = typeof raw.text === 'string' ? raw.text.trim() : ''
  if (text.length < TEXT_MIN) throw new MarketError('invalid-argument', 'Tell us a bit more (at least a sentence).')
  if (text.length > TEXT_MAX) throw new MarketError('invalid-argument', `Keep it under ${TEXT_MAX.toLocaleString('en-US')} characters.`)
  const ref = db.collection('reports').doc()
  await db.runTransaction(async (tx) => {
    const [limit, user] = await Promise.all([tx.get(db.doc(`report_limits/${uid}`)), tx.get(db.doc(`users/${uid}`))])
    const l = limit.data() as { since?: number; n?: number } | undefined
    const fresh = !l?.since || now - l.since >= HOUR
    const n = fresh ? 0 : l?.n ?? 0
    if (n >= MAX_PER_HOUR) throw new MarketError('resource-exhausted', 'Thanks! That is a lot of messages in one hour. Try again a little later.')
    tx.set(limit.ref, { since: fresh ? now : l!.since, n: n + 1 })
    const reply = clip(raw.reply, 200)
    tx.create(ref, {
      uid, name: (user.data()?.username as string | undefined) ?? null, kind, text, ...(reply ? { reply } : {}),
      page: clip(raw.page, 200), ua: clip(raw.ua, 400), screen: clip(raw.screen, 40),
      at: FieldValue.serverTimestamp(), status: 'new',
    })
  })
  return ref.id
}
