import { DatabaseSync } from 'node:sqlite'
import type { Activity, Bet, Engine, Policy, Signal, Workspace } from '../shared/model.ts'

interface Change {
  type: Activity['type']
  message: string
  bet?: Bet
  signal?: Signal
  policy?: Policy
}

// A single append commits the decision and its inputs together. The product's live
// version is derived from this same journal, not a second, separately written file.
export class Journal {
  readonly state: Workspace
  private db: DatabaseSync
  private listeners = new Set<() => void>()

  constructor(path: string, engine: Engine) {
    this.state = { engine, policy: 'review', bets: [], signals: [], activity: [] }
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA locking_mode=EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY, event TEXT NOT NULL)`)
    for (const { event } of this.db.prepare('SELECT event FROM changes ORDER BY id').iterate()) {
      this.apply(JSON.parse(String(event)))
    }
  }

  private apply({ at, type, message, bet, signal, policy }: Change & { at: number }) {
    if (bet) this.state.bets[bet.id - 1] = bet
    if (signal) this.state.signals.push(signal)
    if (policy) this.state.policy = policy
    this.state.activity.push({ at, type, message, betId: bet?.id })
  }

  append(change: Change, at: number) {
    const bet = change.bet && { ...change.bet, updatedAt: at, revision: this.state.activity.length + 1 }
    const event = { ...change, at, bet }
    this.db.prepare('INSERT INTO changes(event) VALUES (?)').run(JSON.stringify(event))
    this.apply(event)
    for (const listener of this.listeners) listener()
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  close() {
    this.listeners.clear()
    this.db.close()
  }
}
