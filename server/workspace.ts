import { z } from 'zod'
import {
  areas, channels, isOpen, liveBet, mean, metric, product, requiredWindows, trialDuration,
  type Area, type Bet, type Policy, type Proposal, type Reading, type Signal,
} from '../shared/model.ts'
import { Journal } from './journal.ts'
import { checkCode, execute, original, parseInput, replay } from './product.ts'
import type { Study, Worker } from './worker.ts'

export class Conflict extends Error {}

const key = z.string().trim().min(1).max(128)
const value = z.number().min(0).max(10_000_000)
const evidence = z.strictObject({
  area: z.enum(areas),
  channel: z.enum(channels),
  text: z.string().trim().min(1).max(1500),
  source: z.string().trim().min(1).max(64).default('Manual'),
  key: key.optional(),
  value: value.optional(),
})
const reading = z.strictObject({ key, value })

function validateValue(area: Area, value: number) {
  if (product[area].unit === '%' && value > 100) throw new Conflict('Percentages cannot exceed 100.')
}

function evidenceWindow(signals: Signal[]) {
  if (signals.length <= 32) return signals
  // High-volume telemetry must not crowd out a customer account or the baseline.
  const latest = signals.findLast(s => s.value !== undefined)
  const selected = channels.flatMap(channel => signals
    .filter(s => s.channel === channel && s !== latest)
    .slice(latest?.channel === channel ? -7 : -8))
  if (latest) selected.push(latest)
  return selected.sort((a, b) => a.id - b.id)
}

function evaluate(study: Study, proposal: Proposal): Pick<Bet, 'status' | 'note' | 'checks' | 'requiresReview'> {
  const { area, before, signals, baseline } = study
  const ids = [...proposal.evidence, ...proposal.counterEvidence]
  const supporting = signals.filter(s => proposal.evidence.includes(s.id))
  if (!supporting.length || new Set(ids).size !== ids.length || ids.some(id => !signals.some(s => s.id === id))) {
    return { status: 'blocked', note: 'Invalid or overlapping evidence references.', checks: [] }
  }
  if (proposal.decision === 'wait') return { status: 'discovery', note: proposal.next, checks: [] }
  const latest = signals.findLast(s => s.value !== undefined)
  if (!baseline || !latest || !supporting.includes(latest) || new Set(supporting.map(s => s.channel)).size < 2) {
    return { status: 'discovery', note: 'Cite a positive, current baseline and a second channel before delivery.', checks: [] }
  }
  const checks = checkCode(area, before, proposal.code)
  if (checks.some(check => !check.passed)) {
    return { status: 'blocked', note: 'The change failed preflight. Nothing was released.', checks }
  }
  const repeated = study.history.some(h => h.status === 'reverted' && h.change?.trim() === proposal.code.trim())
  const note = repeated ? 'This change was rolled back before. Review the prior outcome before shipping again.'
    : proposal.counterEvidence.length ? 'Conflicting evidence requires review.' : undefined
  return { status: 'ready', note, checks, requiresReview: !!note }
}

export class Workbench {
  readonly journal: Journal
  private worker: Worker
  private now: () => number
  private running = new Map<Area, Promise<void>>()
  private deadlines = new Map<number, NodeJS.Timeout>()
  private closed = false

  constructor(journal: Journal, worker: Worker, now = Date.now) {
    this.journal = journal
    this.worker = worker
    this.now = now
    for (const bet of this.state.bets) {
      if (bet.status === 'measuring') this.watch(bet)
    }
    for (const area of areas) this.wake(area)
  }

  get state() {
    return this.journal.state
  }

  private bet(id: number) {
    const bet = this.state.bets[id - 1]
    if (!bet) throw new Conflict('Unknown bet.')
    return bet
  }

  private pending(area: Area) {
    return this.state.bets.findLast(b => b.area === area && isOpen(b) && b.status !== 'measuring')
  }

  private live(area: Area) {
    return liveBet(this.state.bets, area)
  }

  private currentCode(area: Area) {
    return this.live(area)?.proposal?.code ?? original[area]
  }

  private enqueue(area: Area, id: number, message: string, signal?: Signal) {
    const bet: Bet = { id, area, revision: 0, updatedAt: this.now(), status: 'queued', checks: [], readings: [] }
    this.journal.append({ type: signal ? 'signal' : 'analysis', message, signal, bet }, this.now())
    this.wake(area)
  }

  ingest(raw: unknown) {
    const input = evidence.parse(raw)
    if (input.value !== undefined) {
      if (input.channel !== product[input.area].channel) throw new Conflict('Wrong channel for this metric.')
      validateValue(input.area, input.value)
    }
    const existing = input.key && this.state.signals.find(s => s.key === input.key)
    if (existing) {
      if (Object.entries(input).some(([k, v]) => existing[k as keyof Signal] !== v) || existing.value !== input.value) {
        throw new Conflict('This signal key was already used for different evidence.')
      }
      return existing
    }
    const betId = this.pending(input.area)?.id ?? this.state.bets.length + 1
    const signal = { ...input, id: this.state.signals.length + 1, betId, at: this.now() }
    this.enqueue(input.area, betId, `${input.source} · ${input.text}`, signal)
    return signal
  }

  setPolicy(policy: Policy) {
    if (this.state.policy === policy) return
    const message = { review: 'Review before shipping', auto: 'Autonomous delivery enabled', paused: 'New work paused' }[policy]
    this.journal.append({ type: 'policy', message, policy }, this.now())
    for (const area of areas) this.wake(area)
  }

  // There is no persistent agent. A changed evidence set gets one assessment.
  // Signals arriving during a call supersede it, without spawning concurrent writers.
  private wake(area: Area) {
    if (this.closed || this.state.policy === 'paused' || this.live(area)?.status === 'measuring') return
    const bet = this.pending(area)
    if (!bet || this.running.has(area)) return
    if (bet.status === 'ready' && this.state.policy === 'auto' && !bet.requiresReview) {
      this.ship(bet.id, bet.revision)
    } else if (bet.status === 'queued') {
      const job = Promise.resolve().then(() => this.assess(area)).finally(() => {
        this.running.delete(area)
        this.wake(area)
      })
      this.running.set(area, job)
    }
  }

  private async assess(area: Area) {
    const bet = this.pending(area)
    if (this.closed || !bet || bet.status !== 'queued' || this.state.policy === 'paused') return
    const signals = evidenceWindow(this.state.signals.filter(s => s.betId === bet.id))
    const baseline = signals.findLast(s => s.value !== undefined)?.value
    const target = baseline === undefined ? undefined : Number((baseline * 0.8).toFixed(4))
    const before = this.currentCode(area)
    const history = this.state.bets.filter(b => b.area === area && !isOpen(b)).slice(-5).map(b => ({
      hypothesis: b.proposal?.hypothesis, status: b.status, outcome: b.note,
      change: b.proposal?.code, baseline: b.baseline, target: b.target, readings: b.readings.map(r => r.value),
    }))
    const study = { area, before, signals, baseline, target, history }
    let next: Bet = { ...bet, before, baseline, target }
    try {
      const { proposal, cost } = await this.worker(study)
      if (this.closed || bet !== this.pending(area)) return
      next = { ...next, proposal, cost, ...evaluate(study, proposal) }
    } catch {
      next = { ...next, status: 'blocked', note: 'No valid proposal returned. Check worker credentials or limits and retry.' }
    }
    if (this.closed || bet !== this.pending(area)) return
    const message = next.note ?? `${next.proposal?.title} passed ${next.checks.length} checks.`
    this.journal.append({ type: 'analysis', message, bet: next }, this.now())
  }

  async settled() {
    await Promise.all(this.running.values())
    if (this.running.size) await this.settled()
  }

  retry(id: number) {
    const bet = this.bet(id)
    if (bet !== this.pending(bet.area) || bet.status === 'queued') throw new Conflict('This bet cannot be retried.')
    this.enqueue(bet.area, id, 'Requested a fresh assessment.')
  }

  dismiss(id: number) {
    const bet = this.bet(id)
    if (bet !== this.pending(bet.area)) throw new Conflict('Only unshipped work can be dismissed.')
    const message = 'Dismissed without shipping.'
    this.journal.append({ type: 'resolution', message, bet: { ...bet, status: 'dismissed', note: message } }, this.now())
  }

  ship(id: number, revision: number) {
    const bet = this.bet(id)
    if (this.state.policy === 'paused' || bet.status !== 'ready' || bet.revision !== revision ||
        this.live(bet.area)?.status === 'measuring' || bet.before !== this.currentCode(bet.area)) {
      throw new Conflict('This revision is not ready to ship.')
    }
    const at = this.now()
    const next: Bet = { ...bet, status: 'measuring', shippedAt: at, note: undefined }
    const message = `Shipped ${bet.proposal!.title} to /api/product/${bet.area}. Watching for regression.`
    this.journal.append({ type: 'release', message, bet: next }, at)
    this.watch(next)
  }

  private watch(bet: Bet) {
    const remaining = bet.shippedAt! + trialDuration - this.now()
    const expire = () => this.rollback(bet.id, 'No proof within 24 hours. Restored the previous version.')
    if (remaining <= 0) expire()
    else this.deadlines.set(bet.id, setTimeout(expire, remaining).unref())
  }

  private resolve(bet: Bet, status: 'kept' | 'reverted', message: string) {
    clearTimeout(this.deadlines.get(bet.id))
    this.deadlines.delete(bet.id)
    this.journal.append({ type: 'resolution', message, bet: { ...bet, status, note: message } }, this.now())
    const pending = this.pending(bet.area)
    if (pending && pending.before !== this.currentCode(bet.area)) {
      this.enqueue(bet.area, pending.id, 'Reassessing against the new live version.')
    } else this.wake(bet.area)
  }

  rollback(id: number, reason = 'Manual rollback. Restored the previous version.') {
    const bet = this.bet(id)
    if (bet !== this.live(bet.area)) throw new Conflict('This release is no longer live.')
    this.resolve(bet, 'reverted', reason)
  }

  measure(id: number, raw: unknown, source: Reading['source'] = 'reported') {
    const bet = this.bet(id)
    const input = reading.parse(raw)
    validateValue(bet.area, input.value)
    const existing = bet.readings.find(r => r.key === input.key)
    if (existing) {
      if (existing.value !== input.value || existing.source !== source) throw new Conflict('Conflicting window key.')
      return
    }
    if (bet.status !== 'measuring') throw new Conflict('This trial is not live.')
    if (this.now() >= bet.shippedAt! + trialDuration) return this.watch(bet)
    const readings = [...bet.readings, { ...input, source, at: this.now() }]
    const next = { ...bet, readings }
    const result = metric(bet.area, input.value)
    if (input.value > bet.baseline!) {
      this.resolve(next, 'reverted', `${result} regressed against baseline. Restored the previous version.`)
    } else if (readings.length === requiredWindows) {
      const kept = mean(readings) <= bet.target!
      const outcome = kept ? 'met the target. Kept this version.' : 'missed the target. Restored the previous version.'
      this.resolve(next, kept ? 'kept' : 'reverted', `Average ${metric(bet.area, mean(readings))} ${outcome}`)
    } else {
      this.journal.append({ type: 'reading', message: `Window ${readings.length}: ${result}.`, bet: next }, this.now())
    }
  }

  replayNext(id: number) {
    const bet = this.bet(id)
    if (this.state.engine !== 'demo' || bet.status !== 'measuring') throw new Conflict('No live demo trial.')
    const index = bet.readings.length + 1
    const value = replay(bet.area, bet.proposal!.code, index)
    this.measure(id, { key: `replay:${index}`, value }, 'replay')
  }

  serve(area: Area, raw: unknown) {
    const input = parseInput(area, raw)
    const live = this.live(area)
    try {
      return { version: live?.id ?? 0, result: execute(this.currentCode(area), input) }
    } catch {
      if (!live) throw new Conflict('Product request failed.')
      this.rollback(live.id, 'A live request failed the product contract. Restored the previous version.')
      return { version: this.live(area)?.id ?? 0, result: execute(this.currentCode(area), input) }
    }
  }

  close() {
    this.closed = true
    for (const timer of this.deadlines.values()) clearTimeout(timer)
    this.journal.close()
  }
}
