import { memo, useState } from 'react'
import { areas, channelNames, channels, metric, product, type Area, type Channel, type Workspace } from '../shared/model.ts'
import { ChannelIcon } from './ui.tsx'

const colors = ['#9151ed', '#f49b32', '#11ae9b', '#4485f7']
const tau = Math.PI * 2

// Closed, phase-shifted contours form the woven centre of the signal field.
function contour(index: number) {
  const phase = tau * index / 64
  return Array.from({ length: 144 }, (_, step) => {
    const t = tau * step / 144
    const r = 60 + 23 * Math.sin(3 * t + phase) + 10 * Math.cos(2 * t + 3 * phase)
    const x = 110 + r * Math.cos(t)
    const y = 110 + r * Math.sin(t)
    return `${step ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join('') + 'Z'
}

const Orb = memo(function Orb() {
  return <svg viewBox="0 0 220 220" className="orb" aria-hidden="true">
    <defs>
      <linearGradient id="spectrum" x1="0.08" y1="0.15" x2="0.92" y2="0.9">
        <stop stopColor="#ff9762" />
        <stop offset=".23" stopColor="#df64b1" />
        <stop offset=".44" stopColor="#9852f1" />
        <stop offset=".64" stopColor="#4d66f6" />
        <stop offset=".82" stopColor="#248ff3" />
        <stop offset="1" stopColor="#00ccae" />
      </linearGradient>
      <radialGradient id="paper">
        <stop offset=".6" stopColor="white" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle cx="110" cy="110" r="102" fill="url(#paper)" />
    <g fill="none" stroke="url(#spectrum)" strokeWidth=".94" strokeOpacity=".61">
      {Array.from({ length: 64 }, (_, i) => <path key={i} d={contour(i)} />)}
    </g>
  </svg>
})

function strand(row: number, spread: number) {
  const y = 27 + row * 54
  const slope = (row - 1.5) / 1.5
  return `M0 ${y} C88 ${y} ${105 + spread * 34} ${y + spread * 19} 173 ${y - slope * 20 + spread * 9}
    S259 ${108 + slope * 9 - spread * 38} 350 ${108 + slope * 8 + spread * 15}`
}

function Fibers({ right, index, count, highlighted }: {
  right: boolean, index: number, count: number, highlighted: boolean,
}) {
  const id = `fiber-${right}-${index}`
  const size = Math.min(24, 7 + count)
  return <g transform={right ? 'translate(700 0) scale(-1 1)' : undefined}
    className="fibers" opacity={highlighted ? 1 : 0.12}>
    <defs>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x2="350">
        <stop stopColor={colors[index]} />
        <stop offset=".54" stopColor={colors[index]} />
        <stop offset=".94" stopColor="#8763ee" stopOpacity="0" />
      </linearGradient>
    </defs>
    {!count
      ? <path d={strand(index, 0)} stroke="#e1e5ed" strokeDasharray="4 5" />
      : <>
        {Array.from({ length: size }, (_, i) =>
          <path key={i} d={strand(index, i * 2 / (size - 1) - 1)} stroke={`url(#${id})`}
            strokeWidth=".94" opacity=".46" vectorEffect="non-scaling-stroke" />)}
        <circle r="3.3" fill={colors[index]} className="particle">
          <animateMotion dur={`${5.8 - index * 0.47}s`} begin={`-${index + 1.7}s`} repeatCount="indefinite"
            path={strand(index, 0)} keyPoints={right ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
        </circle>
      </>}
  </g>
}

function samples(state: Workspace, area: Area) {
  const baselines = state.signals.filter(s => s.area === area && s.value !== undefined)
  const readings = state.bets.filter(b => b.area === area).flatMap(b => b.readings)
  return [...baselines, ...readings].sort((a, b) => a.at - b.at).slice(-14).map(s => s.value!)
}

function Sparkline({ values, color }: { values: number[], color: string }) {
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const points = values.map((v, i) => `${2 + 66 * i / (values.length - 1)},${range ? 22 - 18 * (v - low) / range : 13}`)
  return <svg className="sparkline" viewBox="0 0 70 26" fill="none" aria-hidden="true">
    {values.length < 2 ? <path d="M2 13H68" stroke="#c8cbd4" strokeDasharray="3 3" />
      : <polyline points={points.join(' ')} stroke={color} strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />}
  </svg>
}

export function Field({ state, showChannel, showArea }: {
  state: Workspace, showChannel: (c: Channel) => void, showArea: (a: Area) => void,
}) {
  const [focus, setFocus] = useState<Channel | Area>()
  const highlights = (item: Channel | Area) => !focus || item === focus || state.signals.some(s =>
    (s.area === focus && s.channel === item) || (s.channel === focus && s.area === item))
  function highlight(item: Channel | Area) {
    return {
      onMouseEnter: () => setFocus(item), onMouseLeave: () => setFocus(undefined),
      onFocus: () => setFocus(item), onBlur: () => setFocus(undefined),
    }
  }

  return <section className={`field surface ${state.policy === 'paused' ? 'still' : ''}`} aria-label="Signal field">
    <div className="field-side sources">
      <h2 className="eyebrow">Signal sources <span>{state.signals.length}</span></h2>
      {channels.map((c, i) => <button key={c} {...highlight(c)} onClick={() => showChannel(c)}
        className={highlights(c) ? '' : 'dim'} aria-label={`View ${channelNames[c].toLowerCase()}`}>
        <ChannelIcon channel={c} />
        <span className="source-name">{channelNames[c]}</span>
        <span className="short-name">{['Feedback', 'Fees', 'Speed', 'Behavior'][i]}</span>
        <span className="count">{state.signals.filter(s => s.channel === c).length}</span>
        <i style={{ background: colors[i] }} />
      </button>)}
    </div>
    <div className="weave" aria-hidden="true">
      <svg viewBox="0 0 700 216" preserveAspectRatio="none" fill="none" className="threads">
        {channels.map((c, i) => <Fibers key={c} right={false} index={i} highlighted={highlights(c)}
          count={state.signals.filter(s => s.channel === c).length} />)}
        {areas.map((a, i) => <Fibers key={a} right index={i} highlighted={highlights(a)}
          count={state.signals.filter(s => s.area === a).length} />)}
      </svg>
      <Orb />
    </div>
    <div className="field-side metrics">
      <h2 className="eyebrow">Product metrics</h2>
      {areas.map((a, i) => {
        const values = samples(state, a)
        return <button key={a} {...highlight(a)} onClick={() => showArea(a)} className={highlights(a) ? '' : 'dim'}
          aria-label={`View ${product[a].name.toLowerCase()} bet`}>
          <i style={{ background: colors[i] }} />
          <span className="metric-name">{product[a].metric}</span>
          <span className="short-name">{['Drop-off', 'Fees / 1k', 'Load p95', 'Empty'][i]}</span>
          <Sparkline values={values} color={colors[i]} />
          <strong>{metric(a, values.at(-1))}</strong>
        </button>
      })}
    </div>
  </section>
}
