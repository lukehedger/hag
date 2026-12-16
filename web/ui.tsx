import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity, ChartNoAxesCombined, CircleCheck, CircleDashed, CircleMinus, CircleX,
  Coins, Image, LoaderCircle, MapPinned, MessagesSquare, MousePointerClick, PackageCheck,
  Search, TicketCheck, Undo2, X,
} from 'lucide-react'
import {
  channelNames, channels, metric, product,
  type Area, type Bet, type Channel, type Signal, type Status,
} from '../shared/model.ts'

export const areaIcons = { checkout: TicketCheck, maps: MapPinned, gallery: Image, search: Search }
export const channelIcons = { feedback: MessagesSquare, fees: Coins, performance: Activity, behavior: MousePointerClick }
export const statusNames = {
  queued: 'Queued', discovery: 'Discovering', blocked: 'Blocked', ready: 'Ready to ship',
  measuring: 'Measuring', kept: 'Verified', reverted: 'Rolled back', dismissed: 'Dismissed',
}
const statusIcons = {
  queued: LoaderCircle, discovery: CircleDashed, blocked: CircleX, ready: PackageCheck,
  measuring: ChartNoAxesCombined, kept: CircleCheck, reverted: Undo2, dismissed: CircleMinus,
}

export function Mark() {
  return <svg viewBox="0 0 40 40" aria-hidden="true" className="mark">
    {Array.from({ length: 7 }, (_, i) =>
      <ellipse key={i} cx="20" cy="20" rx="17.2" ry="7.6" fill="none" stroke="currentColor"
        strokeWidth="2.35" transform={`rotate(${i * 180 / 7} 20 20)`} />)}
  </svg>
}

export function StatusPill({ status }: { status: Status }) {
  const Icon = statusIcons[status]
  return <span className={`status ${status}`}><Icon size={14} />{statusNames[status]}</span>
}

export function ChannelIcon({ channel }: { channel: Channel }) {
  const Icon = channelIcons[channel]
  return <span className={`channel-icon ${channel}`} title={channelNames[channel]}><Icon size={18} /></span>
}

export function Support({ signals }: { signals: Signal[] }) {
  return <span className="support">
    <span className="stack">
      {channels.filter(c => signals.some(s => s.channel === c)).map(c => <ChannelIcon channel={c} key={c} />)}
    </span>
    {signals.length} {signals.length === 1 ? 'signal' : 'signals'}
  </span>
}

export function EvidenceItem({ signal, label }: { signal: Signal, label?: string }) {
  return <span className="evidence-item">
    <ChannelIcon channel={signal.channel} />
    <span>
      <span className="byline">
        <strong>{signal.source}</strong>
        <span>{channelNames[signal.channel]}</span>
        {label && <span className="evidence-label">{label}</span>}
        <time title={new Date(signal.at).toLocaleString()}>{ago(signal.at)}</time>
      </span>
      <span className="signal-text">{signal.text}</span>
      {signal.value !== undefined && <span className="signal-value">
        {product[signal.area].metric} · {metric(signal.area, signal.value)}
      </span>}
    </span>
  </span>
}

export function Modal({ children, label, close, drawer = false }: {
  children: ReactNode, label: string, close: () => void, drawer?: boolean,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} aria-label={label} className={drawer ? 'drawer' : 'modal'}
    onCancel={close} onClick={event => { if (event.target === ref.current) close() }}>
    <div className="dialog-inner">
      <button className="icon-button close" onClick={close} aria-label="Close"><X size={19} /></button>
      {children}
    </div>
  </dialog>
}

export function betName(bet: Bet) {
  return bet.proposal?.title ?? `${product[bet.area].name} investigation`
}

export function betNumber(bet: Bet) {
  return `BET-${String(bet.id).padStart(3, '0')}`
}

export function ago(at: number) {
  const minutes = Math.floor((Date.now() - at) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / 1440)}d ago`
}

export async function post<T>(path: string, input: unknown = {}): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { setError(e instanceof Error ? e.message : 'Request failed.') }
    finally { setBusy(false) }
  }
  return { busy, run, error: error && <div className="error" role="alert">{error}</div> }
}

export interface Selection {
  area?: Area
  channel?: Channel
}
