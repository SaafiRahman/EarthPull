// Notifications (developer, 2026-12-03): things that happen to a player while they're away. The first kind is a market
// sale; trading will add its own kinds. Only server code writes them; the player can read theirs and mark them read
// (firestore.rules).
//   notifications/{autoId}  { uid, kind, at, read, ...details }
//     kind 'sold': { cardId, tier, foil, variant?, serial, price, got (after the fee), buyer (username or null) }
//     kind 'trade' (2026-12-04): { event: offer | countered | accepted | declined, tradeId, name (the other player) }
//     kind 'friend' (2026-12-04): { event: request | accepted, name }
//     kind 'request' (2026-12-05): { event: filled, requestId, cardId, tier, foil, variant?, serial, price, name (the seller) }
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore'

export type NoticeKind = 'sold' | 'trade' | 'friend' | 'request'

/** Add a notification inside a running transaction (call after all its reads). */
export function notifyIn(tx: Transaction, db: Firestore, uid: string, kind: NoticeKind, details: Record<string, unknown>): void {
  tx.create(db.collection('notifications').doc(), { uid, kind, ...details, read: false, at: FieldValue.serverTimestamp() })
}
