import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight, ChevronRight, CircleCheck, CircleHelp, FlaskConical, GitBranch, History, Lightbulb,
  Mountain, Play, Plus, Radio, Search, Settings2, SignalHigh,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/latin-500.css'
import {
  areas, channelNames, channels, isOpen, liveBet, mean, metric, product,
  type Area, type Bet, type Channel, type Workspace,
} from '../shared/model.ts'
import { AddSignal, EngineInfo, PolicyControl } from './Controls.tsx'
import { BetView } from './BetView.tsx'
import { Field } from './Field.tsx'
import {
  ago, areaIcons, betName, betNumber, EvidenceItem, Mark, post, StatusPill, Support, useAction,
  type Selection,
} from './ui.tsx'
import './style.css'

const pages = { overview: 'Overview', signals: 'Signals', releases: 'Releases', activity: 'Activity' }
type Page = keyof typeof pages
type Panel = { type: 'bet', id: number } | { type: 'signal', initial: Selection } | { type: 'engine' }
type OpenBet = (id: number) => void

function pageFromHash(): Page {
  const hash = location.hash.slice(1)
  return Object.hasOwn(pages, hash) ? hash as Page : 'overview'
}

function BetTable({ state, bets, open, releases = false }: {
  state: Workspace, bets: Bet[], open: OpenBet, releases?: boolean,
}) {
  return <div className="surface bet-table">
    <div className="bet-row headings">
      <span>{releases ? 'Release' : 'Bet'}</span>
      <span>Status</span>
      <span>{releases ? 'Endpoint' : 'Evidence'}</span>
      <span>{releases ? 'Observed average' : 'Success metric'}</span>
      <span>{releases ? 'Shipped' : 'Updated'}</span>
    </div>
    {bets.map(bet => {
      const { area, status, baseline, target } = bet
      const Icon = areaIcons[area]
      const at = releases ? bet.shippedAt! : bet.updatedAt
      return <button key={bet.id} className="bet-row" onClick={() => open(bet.id)}>
        <span className="identity">
          <span className="area-icon"><Icon size={19} /></span>
          <span><strong>{betName(bet)}</strong>
            <span className="bet-meta"><span className="mono">{betNumber(bet)}</span> · {product[area].name}</span>
          </span>
        </span>
        <StatusPill status={status} />
        {releases ? <span className="endpoint">{liveBet(state.bets, area) === bet && <i />} /{area}</span>
          : <Support signals={state.signals.filter(s => s.betId === bet.id)} />}
        <span className="goal">
          <strong>{releases ? metric(area, bet.readings.length ? mean(bet.readings) : undefined) :
            target === undefined ? 'Awaiting baseline' : <>{metric(area, baseline)} <ArrowRight size={13} /> {metric(area, target)}</>}
          </strong>
          <small>{product[area].metric}</small>
        </span>
        <time title={new Date(at).toLocaleString()}>{ago(at)}</time>
        <ChevronRight className="chevron" size={16} />
      </button>
    })}
  </div>
}

function Bets({ state, open, add }: { state: Workspace, open: OpenBet, add: () => void }) {
  const [filter, setFilter] = useState('All')
  const priority = { ready: 0, blocked: 1, measuring: 2, queued: 3, discovery: 4, kept: 5, reverted: 5, dismissed: 5 }
  const bets = state.bets.filter(b => filter === 'All' || isOpen(b) === (filter === 'Active'))
    .sort((a, b) => priority[a.status] - priority[b.status] || b.updatedAt - a.updatedAt)
  return <section className="bets">
    <div className="section-header">
      <h2>Product bets <span className="total">{bets.length}</span></h2>
      <div className="segmented">
        {['All', 'Active', 'Closed'].map(f => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>)}
      </div>
    </div>
    {bets.length ? <BetTable state={state} bets={bets} open={open} /> :
      <div className="surface empty">
        {state.bets.length ? 'No bets in this view.' : <>
          <Radio /><h3>Start with an observation</h3>
          <p>Connect a measured problem to customer feedback. A headless worker will investigate the evidence.</p>
          <button className="button" onClick={add}><Plus size={16} />Add your first signal</button>
        </>}
      </div>}
  </section>
}

function Signals({ state, open, initial }: { state: Workspace, open: OpenBet, initial?: Channel }) {
  const [channel, setChannel] = useState<string>(initial ?? '')
  const [area, setArea] = useState('')
  const [term, setTerm] = useState('')
  const signals = state.signals.toReversed().filter(s => (!channel || s.channel === channel) && (!area || s.area === area)
    && `${s.source} ${s.text}`.toLowerCase().includes(term.toLowerCase()))
  return <>
    <div className="filters">
      <label className="search-box"><Search size={16} /><input type="search" aria-label="Search signals"
        placeholder="Search signals" value={term} onChange={e => setTerm(e.target.value)} /></label>
      <select aria-label="Signal source" value={channel} onChange={e => setChannel(e.target.value)}>
        <option value="">All sources</option>
        {channels.map(c => <option key={c} value={c}>{channelNames[c]}</option>)}
      </select>
      <select aria-label="Product area" value={area} onChange={e => setArea(e.target.value)}>
        <option value="">All areas</option>
        {areas.map(a => <option key={a} value={a}>{product[a].name}</option>)}
      </select>
    </div>
    <div className="surface feed">
      {signals.length ? signals.map(s => <button key={s.id} className="feed-row" onClick={() => open(s.betId)}>
        <EvidenceItem signal={s} />
        <span className="feed-link">{product[s.area].name}<ChevronRight size={16} /></span>
      </button>) : <div className="empty">No signals in this view.</div>}
    </div>
  </>
}

function ActivityLog({ state, open }: { state: Workspace, open: OpenBet }) {
  const [showSignals, setShowSignals] = useState(false)
  const events = state.activity.toReversed().filter(e => showSignals || e.type !== 'signal')
  const icons = { policy: Settings2, analysis: Lightbulb, release: GitBranch, reading: SignalHigh, resolution: CircleCheck, signal: Radio }
  return <>
    <div className="section-header">
      <h2><History size={19} /> Decision history</h2>
      <label className="toggle"><input type="checkbox" checked={showSignals}
        onChange={e => setShowSignals(e.target.checked)} />Include signals</label>
    </div>
    <div className="surface feed">
      {events.length ? events.map((event, i) => {
        const Icon = icons[event.type]
        const bet = event.betId && state.bets[event.betId - 1]
        return <button key={i} className="feed-row event" disabled={!bet} onClick={() => bet && open(bet.id)}>
          <span className="area-icon"><Icon size={18} /></span>
          <span><span className="byline"><strong>{event.type}</strong>
            <time>{new Date(event.at).toLocaleString()}</time></span>{event.message}</span>
          {bet && <span className="feed-link">{betNumber(bet)} · {product[bet.area].name} <ChevronRight size={16} /></span>}
        </button>
      }) : <div className="empty">Decisions will appear here as work happens.</div>}
    </div>
  </>
}

function Playground({ state, area, select }: { state: Workspace, area: Area, select: (area: Area) => void }) {
  const [input, setInput] = useState(JSON.stringify(product[area].example, null, 2))
  const [response, setResponse] = useState('')
  const action = useAction()
  const live = liveBet(state.bets, area)
  const endpoint = `/api/product/${area}`
  return <section className="playground">
    <div className="section-header">
      <h2>Live product API</h2>
      <select aria-label="Endpoint" value={area} onChange={e => select(e.target.value as Area)}>
        {areas.map(a => <option key={a} value={a}>{product[a].name}</option>)}
      </select>
    </div>
    <div className="surface lab">
      <div className="lab-header">
        <code>POST {endpoint}</code>
        <span className="endpoint"><i />{live ? betNumber(live) : 'Original'}</span>
        <button className="button primary" disabled={action.busy} onClick={() => action.run(async () => {
          setResponse('')
          setResponse(JSON.stringify(await post(endpoint, JSON.parse(input)), null, 2))
        })}><Play size={15} />Send request</button>
      </div>
      <p>{product[area].contract}</p>
      <div className="lab-grid">
        <label>Request<textarea spellCheck={false} value={input} onChange={e => setInput(e.target.value)} /></label>
        <div>Last response<pre>{response || 'Send a request to run the live version.'}</pre></div>
      </div>
      {action.error}
    </div>
  </section>
}

function App() {
  const [state, setState] = useState<Workspace>()
  const [connected, setConnected] = useState(true)
  const [page, setPage] = useState(pageFromHash)
  const [panel, setPanel] = useState<Panel>()
  const [source, setSource] = useState<Channel>()
  const [endpoint, setEndpoint] = useState<Area>('maps')
  const [, updateTime] = useState(0)
  useEffect(() => {
    const stream = new EventSource('/api/stream')
    stream.onmessage = event => { setState(JSON.parse(event.data)); setConnected(true) }
    stream.onerror = () => setConnected(false)
    const navigate = () => { setPage(pageFromHash()); setPanel(undefined); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', navigate)
    const clock = setInterval(() => updateTime(Date.now()), 60_000)
    return () => {
      stream.close()
      window.removeEventListener('hashchange', navigate)
      clearInterval(clock)
    }
  }, [])

  if (!state) return <main className="loading"><Mark />{connected ? 'Opening workspace…' : 'Reconnecting to hag…'}</main>

  const open = (id: number) => setPanel({ type: 'bet', id })
  const add = (initial: Selection = {}) => setPanel({ type: 'signal', initial })
  const close = () => setPanel(undefined)
  const selected = panel?.type === 'bet' && state.bets[panel.id - 1]
  const releases = state.bets.filter(b => b.shippedAt).sort((a, b) => b.shippedAt! - a.shippedAt!)
  const paused = state.policy === 'paused'
  const working = state.bets.some(b => b.status === 'queued' && liveBet(state.bets, b.area)?.status !== 'measuring')
  return <>
    <header className="app-header">
      <div className="frame">
        <div className="brand-group">
          <a className="brand" href="#overview"><Mark />hag</a>
          <span className="divider" />
          <span className="workspace"><span><Mountain size={16} /></span>Wayfinder</span>
        </div>
        <nav>{(Object.keys(pages) as Page[]).map(p =>
          <a key={p} href={`#${p}`} aria-current={page === p ? 'page' : undefined} onClick={() => setSource(undefined)}>{pages[p]}</a>)}</nav>
        <button className="engine" onClick={() => setPanel({ type: 'engine' })}>
          {state.engine === 'demo' ? <><FlaskConical size={15} />Demo mode</> : <><Radio size={15} />Claude SDK</>}
          <CircleHelp size={14} />
        </button>
      </div>
    </header>
    <main className="frame">
      {!connected && <div className="error" role="alert">Workspace offline. Reconnecting…</div>}
      <div className="page-header">
        <h1>{page === 'overview' ? 'Workstream' : pages[page]}
          {page === 'overview' && <span className={`connection ${!connected || paused ? 'inactive' : ''}`}>
            <i />{!connected ? 'Offline' : paused ? 'Paused' : working ? 'Analyzing' : 'Listening'}
          </span>}
        </h1>
        <PolicyControl state={state} />
        <button className="button primary" onClick={() => add()}><Plus size={17} />Add signal</button>
      </div>
      {page === 'overview' && <>
        <Field state={state} showChannel={c => { setSource(c); location.hash = 'signals' }} showArea={area => {
          const bet = state.bets.findLast(b => b.area === area)
          if (bet) open(bet.id)
          else add({ area, channel: product[area].channel })
        }} />
        <Bets state={state} open={open} add={add} />
      </>}
      {page === 'signals' && <Signals key={source} state={state} open={open} initial={source} />}
      {page === 'activity' && <ActivityLog state={state} open={open} />}
      {page === 'releases' && <>
        {releases.length ? <BetTable state={state} bets={releases} open={open} releases /> :
          <div className="surface empty">No releases yet. Try the original product functions below.</div>}
        <Playground key={endpoint} state={state} area={endpoint} select={setEndpoint} />
      </>}
    </main>
    {panel?.type === 'signal' && <AddSignal state={state} initial={panel.initial} close={close} added={open} />}
    {panel?.type === 'engine' && <EngineInfo state={state} close={close} />}
    {selected && <BetView key={selected.id} bet={selected} state={state} close={close}
      add={() => add({
        area: selected.area,
        channel: selected.baseline ? 'feedback' : product[selected.area].channel,
      })}
      inspect={() => { close(); setEndpoint(selected.area); location.hash = 'releases' }} />}
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
