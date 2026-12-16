import { useState } from 'react'
import { ArrowRight, ChevronDown, CirclePause, FlaskConical, GitPullRequest, Radio, Zap } from 'lucide-react'
import { areas, channelNames, channels, policies, product, type Area, type Channel, type Signal, type Workspace } from '../shared/model.ts'
import { ChannelIcon, Modal, post, useAction, type Selection } from './ui.tsx'

const modes = {
  review: { name: 'Review mode', icon: GitPullRequest, detail: 'Investigate signals and test changes. Wait for you to ship.' },
  auto: { name: 'Autonomous', icon: Zap, detail: 'Ship passing changes when two channels agree. Conflicts and previously rolled-back changes still need review.' },
  paused: { name: 'Paused', icon: CirclePause, detail: 'Keep collecting signals. Start no new assessments or releases. Live trials still resolve.' },
}

export function PolicyControl({ state }: { state: Workspace }) {
  const [open, setOpen] = useState(false)
  const [selection, select] = useState(state.policy)
  const action = useAction()
  const mode = modes[state.policy]
  const ready = state.bets.filter(b => b.status === 'ready' && !b.requiresReview).length
  return <>
    <button className="button policy-button" onClick={() => { select(state.policy); setOpen(true) }} aria-label={`Delivery policy: ${mode.name}`}>
      <mode.icon size={16} /><span>{mode.name}</span><ChevronDown size={15} />
    </button>
    {open && <Modal label="Delivery policy" close={() => setOpen(false)}>
      <h2>Delivery policy</h2>
      <p>Choose how work reaches the local Wayfinder API.</p>
      <div className="policy-options">
        {policies.map(p => {
          const option = modes[p]
          return <button key={p} onClick={() => select(p)} aria-pressed={selection === p}>
            <option.icon size={19} />
            <span><strong>{option.name}</strong><span>{option.detail}</span></span>
            <i />
          </button>
        })}
      </div>
      {action.error}
      <div className="actions">
        <button className="button" onClick={() => setOpen(false)}>Cancel</button>
        <button disabled={action.busy || selection === state.policy} className="button primary" onClick={() => action.run(async () => {
          await post('/api/policy', { policy: selection })
          setOpen(false)
        })}>
          {selection === 'auto' && ready ? `Enable & ship ${ready} ${ready === 1 ? 'bet' : 'bets'}` : 'Save policy'}
        </button>
      </div>
    </Modal>}
  </>
}

const defaults: Record<Channel, Area> = {
  feedback: 'search', fees: 'maps', performance: 'gallery', behavior: 'checkout',
}
const feedback = {
  checkout: 'I had to create an account before I could pay, so I booked somewhere else.',
  maps: 'The map reloads the same places twice when I add a return trip.',
  gallery: 'I can read the hotel description long before I see any photos.',
  search: 'I searched for CDG and got nothing. Typing Paris worked.',
}

export function AddSignal({ initial, state, close, added }: {
  initial: Selection, state: Workspace, close: () => void, added: (betId: number) => void,
}) {
  const [channel, setChannel] = useState<Channel>(initial.channel ?? 'feedback')
  const [area, setArea] = useState<Area>(initial.area ?? defaults[channel])
  const [source, setSource] = useState('')
  const [text, setText] = useState('')
  const [value, setValue] = useState('')
  const action = useAction()
  const info = product[area]
  const measured = channel === info.channel

  function example() {
    if (channel === 'feedback') {
      setSource('Intercom')
      setText(feedback[area])
    } else {
      setSource({ behavior: 'PostHog', fees: 'Mapbox', performance: 'Web Vitals' }[channel])
      setText(measured ? `${info.metric} increased in the latest sample.` : `More ${channelNames[channel].toLowerCase()} anomalies appeared in ${info.name.toLowerCase()} this week.`)
      if (measured) setValue(String({ checkout: 36, maps: 28, gallery: 2500, search: 40 }[area]))
    }
  }

  return <Modal label="Add signal" close={close}>
    <h2>Add signal</h2>
    <p>Capture an observation, not a task. Related signals inform the same product bet.</p>
    <form onSubmit={event => {
      event.preventDefault()
      action.run(async () => {
        const signal = await post<Signal>('/api/signals', {
          channel, area, source: source.trim() || 'Manual', text,
          value: measured && value !== '' ? Number(value) : undefined,
        })
        added(signal.betId)
      })
    }}>
      <div className="channel-options">
        {channels.map(c => <button key={c} type="button" aria-pressed={channel === c}
          onClick={() => {
            setChannel(c)
            if (!initial.area && !text) setArea(defaults[c])
            setValue('')
          }}>
          <ChannelIcon channel={c} />{channelNames[c]}
        </button>)}
      </div>
      <div className="columns">
        <label>Product area<select value={area} onChange={e => { setArea(e.target.value as Area); setValue('') }}>
          {areas.map(a => <option key={a} value={a}>{product[a].name}</option>)}
        </select></label>
        <label>Source<input placeholder="Manual" value={source} onChange={e => setSource(e.target.value)} maxLength={64} /></label>
      </div>
      <div className="observation">
        <label htmlFor="observation">Observation</label>
        <button type="button" className="text-button" onClick={example}>Use example</button>
      </div>
      <textarea id="observation" value={text} onChange={e => setText(e.target.value)} required maxLength={1500}
        rows={4} placeholder={channel === 'feedback' ? 'Paste a customer quote or support note…' : 'What did you observe?'} />
      {measured && <label>{info.metric} ({info.unit}) · optional baseline
        <input type="number" min={0} max={info.unit === '%' ? 100 : 10000000} step="any" value={value}
          onChange={e => setValue(e.target.value)} placeholder="Enter a measured value" />
      </label>}
      <p className="small">{state.engine === 'demo' ? 'Demo mode uses example hypotheses and code. Data stays local.'
        : 'Claude will receive this evidence for analysis. Omit secrets and personal data.'}</p>
      {action.error}
      <div className="actions">
        <button className="button" type="button" onClick={close}>Cancel</button>
        <button className="button primary" disabled={!text.trim() || action.busy}>Add signal <ArrowRight size={16} /></button>
      </div>
    </form>
  </Modal>
}

export function EngineInfo({ state, close }: { state: Workspace, close: () => void }) {
  const demo = state.engine === 'demo'
  return <Modal label="Worker settings" close={close}>
    <h2>{demo ? <FlaskConical /> : <Radio />}{demo ? 'Demo mode' : 'Claude Agent SDK'}</h2>
    {demo ? <>
      <p>Explore Wayfinder with sample signals and preset proposals. No model calls. The checks, code releases and rollbacks are real, local operations.</p>
      <h3>Use a headless Claude worker</h3>
      <p>Set <code>ANTHROPIC_API_KEY</code> in your server environment, stop this server and start a separate, empty workspace:</p>
      <pre>HAG_ENGINE=claude npm start</pre>
      <p>Claude receives evidence and the relevant function. Each assessment can incur API charges.</p>
    </> : <p>New evidence wakes a headless Claude worker. It can test code in isolation but cannot ship it directly. Each assessment is limited to six turns and a $0.75 SDK budget.</p>}
    <h3>Connect a signal source</h3>
    <p>Post JSON to <code>/api/signals</code> on this machine. A unique key makes retries safe.</p>
    <pre>{JSON.stringify({ key: 'invoice-42', area: 'maps', channel: 'fees', source: 'Mapbox', text: 'Duplicate lookups billed', value: 28 }, null, 2)}</pre>
    <h3>What counts as success?</h3>
    <p>Lower the baseline by 20% across three new measurement windows within 24 hours. A single regression or a missed deadline restores the previous version.</p>
    <div className="actions"><button className="button primary" onClick={close}>Done</button></div>
  </Modal>
}
