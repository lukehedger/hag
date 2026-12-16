import { product, type Area, type Proposal } from '../shared/model.ts'
import { Journal } from './journal.ts'
import { Workbench } from './workspace.ts'
import type { Worker } from './worker.ts'

const examples: Record<Area, Pick<Proposal, 'title' | 'finding' | 'hypothesis' | 'risk' | 'next' | 'code'>> = {
  checkout: {
    title: 'Let guests book without an account',
    finding: 'Guests abandon checkout at the sign-up step, before entering payment details.',
    hypothesis: 'If we move account creation out of the booking path, more first-time guests will finish checkout.',
    risk: 'Guests may have trouble finding their booking later. Watch for a rise in recovery requests.',
    next: 'Remove sign-up from the guest flow. Keep details, payment and confirmation unchanged.',
    code: 'return ["details", "payment", "confirmation"];',
  },
  maps: {
    title: 'Cut duplicate map lookups',
    finding: 'Return trips request the same place more than once. The vendor bills for every lookup.',
    hypothesis: 'Resolving each place once per itinerary will lower geocoding fees without losing a stop.',
    risk: 'Places with similar names may be distinct. Only exact IDs should be combined.',
    next: 'Deduplicate the request list while preserving the first occurrence of every place ID.',
    code: 'return [...new Set(input.places)];',
  },
  gallery: {
    title: 'Load visible photos first',
    finding: 'Offscreen photos compete with the first row for bandwidth on hotel pages.',
    hypothesis: 'Loading only the first row before paint should shorten the wait on smaller screens.',
    risk: 'Fast scrolling could reveal empty tiles while the next row loads.',
    next: 'Select one full row of photos for initial load and defer the rest until scroll.',
    code: 'return input.photos.slice(0, input.columns);',
  },
  search: {
    title: 'Recognize airport codes in search',
    finding: 'Travelers use airport codes, but the search index only checks city names.',
    hypothesis: 'Recognizing airport codes alongside city names will turn empty searches into useful results.',
    risk: 'Partial codes would introduce unrelated cities. Require a full airport code.',
    next: 'Match exact airport codes without changing how city names are searched.',
    code: `const term = input.query.trim().toLowerCase();
if (!term) return [];
return input.cities
  .filter(city => city.name.toLowerCase().includes(term)
    || city.code.toLowerCase() === term)
  .map(city => city.name);`,
  },
}

// A fixed casebook for trying the full delivery path offline. Never used as a Claude fallback.
export const demoWorker: Worker = async ({ area, before, signals, baseline }) => {
  const example = examples[area]
  const alreadyLive = before === example.code
  const wait = alreadyLive || !baseline || new Set(signals.map(s => s.channel)).size < 2
  return {
    proposal: {
      ...example,
      evidence: signals.map(s => s.id),
      counterEvidence: [],
      decision: wait ? 'wait' : 'change',
      next: alreadyLive ? 'The sample change is already live. Use Claude to explore a new approach.'
        : !baseline ? `Add a measured baseline for ${product[area].metric.toLowerCase()}.`
        : wait ? 'Corroborate this reading with a different signal source.' : example.next,
      code: wait ? '' : example.code,
    },
  }
}

export async function openDemo(path: string) {
  let time: number | undefined
  const app = new Workbench(new Journal(path, 'demo'), demoWorker, () => time ?? Date.now())
  if (app.state.activity.length) return app

  function series(area: Area, source: string, minutesAgo: number, values: number[]) {
    const cohort = {
      checkout: 'First-time guests on mobile',
      search: 'Destination queries with three characters',
      gallery: 'Hotel pages on mobile connections',
      maps: 'Geocoding on multi-stop itineraries',
    }[area]
    for (const [index, value] of values.entries()) {
      time = Date.now() - (minutesAgo - index) * 60_000
      const text = `${cohort} · Sample ${index + 1} of ${values.length}`
      app.ingest({ area, channel: product[area].channel, source, value, text })
    }
  }
  function feedback(area: Area, source: string, text: string) {
    app.ingest({ area, channel: 'feedback', source, text })
  }
  function release() {
    const bet = app.state.bets.at(-1)!
    app.ship(bet.id, bet.revision)
    return bet.id
  }

  series('gallery', 'Web Vitals', 1320, [1720, 2010, 1830, 2140, 2370, 2240, 2680, 2500])
  feedback('gallery', 'Intercom', 'The hotel opens but I see a blank strip for ages before the first picture.')
  feedback('gallery', 'App review', 'On airport Wi-Fi I can read the room details before I can see the bed.')
  app.ingest({ area: 'gallery', channel: 'behavior', source: 'PostHog', text: 'Most visits never scroll below the first row of photos.' })
  await app.settled()
  const gallery = release()
  for (const hoursAgo of [19, 16, 12]) {
    time = Date.now() - hoursAgo * 3_600_000
    app.replayNext(gallery)
  }

  series('search', 'PostHog', 88, [19, 22, 21, 30, 26, 35, 32, 40])
  app.ingest({ area: 'search', channel: 'behavior', source: 'PostHog', text: 'LHR, JFK and CDG are the most frequent queries with zero results.' })
  await app.settled()

  series('checkout', 'Amplitude', 26, [22, 26, 24, 29, 27, 32, 31, 34, 36])
  feedback('checkout', 'Intercom', 'I just wanted to book a room, not make another account.')
  feedback('checkout', 'App review', 'Why do I have to register before I can pay?')
  feedback('checkout', 'Help Scout', 'Can I check out as a guest? I am booking for a friend.')
  app.ingest({ area: 'checkout', channel: 'performance', source: 'Sentry', text: 'Payment response time is stable. Exits happen before payment starts.' })
  await app.settled()

  series('maps', 'Mapbox', 11, [15, 17, 16, 21, 18, 24, 22, 25, 28])
  feedback('maps', 'Help Scout', 'Reopening a round trip makes the map reload all the same stops.')
  feedback('maps', 'Intercom', 'My home pin flickers twice on the return leg.')
  app.ingest({ area: 'maps', channel: 'performance', source: 'Sentry', text: 'Traces include repeated geocoding calls with identical place IDs.' })
  await app.settled()
  time = undefined
  app.replayNext(release())
  return app
}
