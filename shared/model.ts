export const channels = ['feedback', 'fees', 'performance', 'behavior'] as const
export type Channel = typeof channels[number]
export const channelNames = {
  feedback: 'Customer feedback',
  fees: 'Vendor fees',
  performance: 'Performance',
  behavior: 'User behavior',
}

export const areas = ['checkout', 'maps', 'gallery', 'search'] as const
export type Area = typeof areas[number]

export const product = {
  checkout: {
    name: 'Checkout', metric: 'Booking drop-off', channel: 'behavior', unit: '%',
    contract: 'Return the ordered steps for this booking. Guests may optionally see "account". Always preserve "details", "payment", "confirmation" in order. Members already have an account.',
    example: { member: false },
  },
  maps: {
    name: 'Maps', metric: 'Map fees / 1k trips', channel: 'fees', unit: '$',
    contract: 'Return an array of place IDs to geocode. Each request costs $0.004. Cover every distinct ID in order of first appearance. Never introduce other IDs.',
    example: { places: ['Lisbon', 'Porto', 'Lisbon', 'Faro', 'Porto'] },
  },
  gallery: {
    name: 'Gallery', metric: 'Gallery load p95', channel: 'performance', unit: 'ms',
    contract: 'Return photo IDs to load before first paint. Include the entire first row (input.columns) in order. Never repeat or invent a photo. Other photos load on scroll.',
    example: { photos: ['room', 'view', 'pool', 'lobby', 'bar'], columns: 2 },
  },
  search: {
    name: 'Search', metric: 'Empty searches', channel: 'behavior', unit: '%',
    contract: 'Return city names matching the trimmed query, case insensitive. Preserve all name substring matches. Exact airport codes are also relevant. No duplicates or unrelated results. Return [] for blank queries.',
    example: { query: 'LHR', cities: [{ name: 'London', code: 'LHR' }, { name: 'Paris', code: 'CDG' }] },
  },
} as const

export const policies = ['review', 'auto', 'paused'] as const
export type Policy = typeof policies[number]
export type Engine = 'demo' | 'claude'
export type Status = 'queued' | 'discovery' | 'blocked' | 'ready' | 'measuring' | 'kept' | 'reverted' | 'dismissed'
export const trialDuration = 24 * 60 * 60 * 1000
export const requiredWindows = 3

export interface Evidence {
  key?: string
  area: Area
  channel: Channel
  source: string
  text: string
  value?: number
}

export interface Signal extends Evidence {
  id: number
  at: number
  betId: number
}

export interface Proposal {
  title: string
  finding: string
  hypothesis: string
  risk: string
  evidence: number[]
  counterEvidence: number[]
  decision: 'wait' | 'change'
  next: string
  code: string
}

export interface Check {
  name: string
  passed: boolean
  detail?: string
}

export interface Reading {
  key: string
  value: number
  source: 'reported' | 'replay'
  at: number
}

export interface Bet {
  id: number
  revision: number
  area: Area
  status: Status
  updatedAt: number
  proposal?: Proposal
  note?: string
  requiresReview?: boolean
  baseline?: number
  target?: number
  before?: string
  checks: Check[]
  shippedAt?: number
  readings: Reading[]
  cost?: number
}

export interface Activity {
  at: number
  type: 'signal' | 'analysis' | 'release' | 'reading' | 'policy' | 'resolution'
  message: string
  betId?: number
}

export interface Workspace {
  policy: Policy
  engine: Engine
  signals: Signal[]
  bets: Bet[]
  activity: Activity[]
}

export function liveBet(bets: Bet[], area: Area) {
  return bets.findLast(b => b.area === area && (b.status === 'measuring' || b.status === 'kept'))
}

export function isOpen(bet: Bet) {
  return !['kept', 'reverted', 'dismissed'].includes(bet.status)
}

export function mean(readings: Reading[]) {
  return readings.reduce((sum, r) => sum + r.value, 0) / readings.length
}

export function metric(area: Area, value?: number) {
  if (value === undefined) return '—'
  const unit = product[area].unit
  if (unit === '$') return `$${value.toFixed(2)}`
  if (unit === 'ms') return `${Math.round(value).toLocaleString('en-US')} ms`
  return `${Number(value.toFixed(2))}%`
}
