import { useState } from 'react'
import {
  ArrowRight, ArrowUpRight, Check, ChevronRight, CircleCheck, CircleX, Clock3, Code2,
  FlaskConical, Play, Plus, RotateCw, Undo2,
} from 'lucide-react'
import {
  isOpen, liveBet, mean, metric, product, requiredWindows, trialDuration,
  type Bet, type Workspace,
} from '../shared/model.ts'
import { ago, betName, betNumber, Modal, post, EvidenceItem, StatusPill, useAction } from './ui.tsx'

function Outcome({ bet }: { bet: Bet }) {
  const { area, baseline, target, readings } = bet
  return <section className="outcome">
    <h3>{product[area].metric}</h3>
    <div className="comparison">
      <div><span>Baseline</span><strong>{metric(area, baseline)}</strong></div>
      <ArrowRight size={18} />
      <div><span>Target · −20%</span><strong>{metric(area, target)}</strong></div>
      {!!readings.length && <div><span>Observed avg.</span><strong>{metric(area, mean(readings))}</strong></div>}
    </div>
    {bet.shippedAt && <div className="windows">
      {Array.from({ length: requiredWindows }, (_, i) => {
        const reading = readings[i]
        return <div key={i} className={!reading ? 'waiting' : reading.value > baseline! ? 'missed' : 'received'}>
          <span>Window {i + 1}</span>
          <strong>{metric(area, reading?.value)}</strong>
          {reading && <small>{reading.source === 'replay' ? 'Sample replay' : 'Reported'}</small>}
        </div>
      })}
    </div>}
    {bet.status === 'measuring' && <p className="deadline">
      <Clock3 size={14} /> Due {new Date(bet.shippedAt! + trialDuration).toLocaleString()}
    </p>}
    <p>Three windows must average at or below target within 24 hours. One reading above baseline rolls back immediately.</p>
  </section>
}

function CodeAndChecks({ bet }: { bet: Bet }) {
  return <>
    <h3>Preflight</h3>
    {bet.checks.map(check => <div className="check" key={check.name}>
      {check.passed ? <CircleCheck size={17} /> : <CircleX className="failed" size={17} />}
      <span>{check.name}{check.detail && <small>{check.detail}</small>}</span>
    </div>)}
    <h3>Product contract</h3>
    <p>{product[bet.area].contract}</p>
    <div className="code-pair">
      <span>{bet.shippedAt ? 'Before' : 'Current'} · {bet.area}(input)</span>
      <pre>{bet.before}</pre>
      <span>{bet.shippedAt ? 'Release' : 'Proposed'} · {bet.area}(input)</span>
      <pre>{bet.proposal?.code || 'No change proposed.'}</pre>
    </div>
    <p className="small">Isolated JavaScript · No host tools or network · 4 MiB / 50 ms per request</p>
  </>
}

type Tab = 'Brief' | 'Evidence' | 'Code & checks' | 'History'

export function BetView({ bet, state, close, add, inspect }: {
  bet: Bet, state: Workspace, close: () => void, add: () => void, inspect: () => void,
}) {
  const [tab, setTab] = useState<Tab>('Brief')
  const [confirm, setConfirm] = useState<'rollback' | 'dismiss'>()
  const [windowValue, setWindowValue] = useState('')
  const action = useAction()
  const { id, area, status, proposal } = bet
  const signals = state.signals.filter(s => s.betId === id)
  const live = liveBet(state.bets, area)
  const unshipped = isOpen(bet) && status !== 'measuring'
  const paused = state.policy === 'paused'
  const path = `/api/bets/${id}`
  const tabs: Tab[] = ['Brief', 'Evidence', 'Code & checks', 'History']
  const waiting = live?.status === 'measuring' ? 'Waiting for the current live trial to resolve.'
    : paused ? 'Assessment paused by the delivery policy.' : 'Assessing the latest evidence…'

  function command(name: string, body?: unknown) {
    action.run(async () => {
      await post(`${path}/${name}`, body)
      setConfirm(undefined)
      setWindowValue('')
      setTab('Brief')
    })
  }

  return <Modal label={betName(bet)} close={close} drawer>
    <div className="drawer-header">
      <div className="bet-meta"><span className="mono">{betNumber(bet)}</span><span>/</span>{product[area].name}</div>
      <h2>{betName(bet)}</h2>
      <div className="bet-byline">
        <StatusPill status={status} />
        <span>{state.engine === 'demo' ? 'Demo casebook' : 'Claude Agent SDK'}
          {bet.cost !== undefined && ` · $${bet.cost.toFixed(3)}`}</span>
        <span>{ago(bet.updatedAt)}</span>
      </div>
      <div className="tabs">
        {tabs.map(t => <button aria-pressed={tab === t} key={t} onClick={() => setTab(t)}>
          {t}{t === 'Evidence' && <span className="tab-count">{signals.length}</span>}
        </button>)}
      </div>
    </div>
    <div className="drawer-body" key={tab}>
      {tab === 'Brief' && <>
        {status === 'queued' && <div className="note">{waiting}</div>}
        {bet.note && <div className={`note ${status}`}>{bet.note}</div>}
        {proposal && <>
          <h3>Hypothesis</h3>
          <p>{proposal.hypothesis}</p>
          <Outcome bet={bet} />
          {status === 'measuring' && <form className="report" onSubmit={event => {
            event.preventDefault()
            command('measure', { key: crypto.randomUUID(), value: Number(windowValue) })
          }}>
            <label>Report next window ({product[area].unit})
              <input type="number" min={0} step="any" max={product[area].unit === '%' ? 100 : 10000000} required
                placeholder="Measured value" value={windowValue} onChange={e => setWindowValue(e.target.value)} />
            </label>
            <button className="button" disabled={action.busy || !windowValue}>Record</button>
          </form>}
          <h3>What the signals suggest</h3>
          <p>{proposal.finding}</p>
          <button className="text-button" onClick={() => setTab('Evidence')}>
            {proposal.evidence.length} supporting · {proposal.counterEvidence.length} conflicting <ChevronRight size={14} />
          </button>
          {proposal.decision === 'change' && <>
            <h3>The change</h3>
            <p>{proposal.next}</p>
            <button className="text-button" onClick={() => setTab('Code & checks')}>
              <Code2 size={16} /> View code and checks <ChevronRight size={14} />
            </button>
          </>}
          <h3>What could go wrong</h3>
          <p>{proposal.risk}</p>
        </>}
        {status === 'blocked' && !proposal && <p>The previous version is still live. Retry the assessment or add fresh evidence.</p>}
      </>}
      {tab === 'Evidence' && signals.toReversed().map(s =>
        <EvidenceItem key={s.id} signal={s} label={proposal?.counterEvidence.includes(s.id) ? 'Conflicting'
          : proposal?.evidence.includes(s.id) ? 'Cited' : undefined} />)}
      {tab === 'Code & checks' && (bet.before ? <CodeAndChecks bet={bet} /> : <p>{waiting}</p>)}
      {tab === 'History' && state.activity.filter(a => a.betId === id).toReversed().map((a, i) =>
        <div key={i} className="history-event">
          <time>{new Date(a.at).toLocaleString()} · {a.type}</time>
          <p>{a.message}</p>
        </div>)}
    </div>
    <div className="drawer-footer">
      {action.error}
      {confirm ? <div className="actions">
        <button className="button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button className="button danger" disabled={action.busy} onClick={() => command(confirm)}>
          {confirm === 'dismiss' ? 'Dismiss this bet' : 'Restore previous version'}
        </button>
      </div> : <div className="actions">
        {unshipped && <>
          <button className="text-button secondary" onClick={() => setConfirm('dismiss')}>Dismiss</button>
          {status !== 'queued' && <button className="icon-button" title="Reassess evidence" aria-label="Reassess evidence"
            disabled={action.busy || paused} onClick={() => command('retry')}><RotateCw size={16} /></button>}
          <button className={`button ${status === 'ready' ? '' : 'primary'}`} onClick={add}><Plus size={16} />Add signal</button>
          {status === 'ready' && <button className="button primary" disabled={action.busy || paused}
            onClick={() => command('ship', { revision: bet.revision })}><Play size={15} />Ship change</button>}
        </>}
        {bet.shippedAt && <>
          {live === bet && <button className="text-button secondary" onClick={() => setConfirm('rollback')}><Undo2 size={15} />Roll back</button>}
          <button className="button" onClick={inspect}>Live API <ArrowUpRight size={14} /></button>
          {status === 'measuring' && state.engine === 'demo' && <button className="button primary" disabled={action.busy}
            onClick={() => command('replay')}><FlaskConical size={16} />Replay window</button>}
        </>}
        {!isOpen(bet) && <button className="button primary" onClick={close}><Check size={16} />Done</button>}
      </div>}
    </div>
  </Modal>
}
