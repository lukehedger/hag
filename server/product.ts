import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { z } from 'zod'
import { metric, product, type Area, type Check } from '../shared/model.ts'

const vm = await getQuickJS()
const label = z.string().trim().min(1).max(100)
const list = z.array(label).max(100)
const inputs = {
  checkout: z.strictObject({ member: z.boolean() }),
  maps: z.strictObject({ places: list }),
  gallery: z.strictObject({
    photos: list.refine(ids => new Set(ids).size === ids.length, 'Photo IDs must be unique.'),
    columns: z.int().min(1).max(20),
  }),
  search: z.strictObject({
    query: z.string().max(100),
    cities: z.array(z.strictObject({ name: label, code: label })).max(100)
      .refine(items => new Set(items.map(c => c.name)).size === items.length, 'City names must be unique.'),
  }),
}

export const original: Record<Area, string> = {
  checkout: `const steps = ["details", "payment", "confirmation"];
if (!input.member) steps.unshift("account");
return steps;`,
  maps: 'return input.places;',
  gallery: 'return input.photos;',
  search: `const term = input.query.trim().toLowerCase();
if (!term) return [];
return input.cities
  .filter(city => city.name.toLowerCase().includes(term))
  .map(city => city.name);`,
}

function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

export function parseInput(area: Area, raw: unknown) {
  return inputs[area].parse(raw)
}

type Input = ReturnType<typeof parseInput>

function preservesContract(input: Input, result: string[]) {
  if ('member' in input) {
    const required = ['details', 'payment', 'confirmation']
    return same(result, required) || (!input.member && same(result, ['account', ...required]))
  }
  if ('places' in input) {
    return same([...new Set(result)], [...new Set(input.places)]) && result.length <= input.places.length
  }
  if (new Set(result).size !== result.length) return false
  if ('photos' in input) {
    return result.every(id => input.photos.includes(id)) &&
      same(result.slice(0, input.columns), input.photos.slice(0, input.columns))
  }
  const term = input.query.trim().toLowerCase()
  if (!term) return result.length === 0
  const matches = input.cities.filter(c => c.name.toLowerCase().includes(term)).map(c => c.name)
  return matches.every(name => result.includes(name)) && result.every(name =>
    matches.includes(name) || input.cities.some(c => c.name === name && c.code.toLowerCase() === term))
}

// A fresh WASM context per call. Only JSON crosses the boundary, never host functions.
export function execute(code: string, input: Input): string[] {
  const result = vm.evalCode(`"use strict";
    JSON.stringify((function (input) {\n${code}\n})(${JSON.stringify(input)}))`, {
    memoryLimitBytes: 4 * 1024 * 1024,
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 50),
  })
  if (typeof result !== 'string' || result.length > 32_000) throw new Error('Invalid response.')
  const output = list.parse(JSON.parse(result))
  if (!preservesContract(input, output)) throw new Error('Product contract violated.')
  return output
}

const cases: Record<Area, [string, unknown][]> = {
  checkout: [
    ['Guest can enter details and pay', { member: false }],
    ['Members skip account creation', { member: true }],
  ],
  maps: [
    ['Every stop is covered in trip order', product.maps.example],
    ['A trip without stops makes no calls', { places: [] }],
    ['Different place IDs stay distinct', { places: ['Oslo', 'oslo', 'Oslo'] }],
  ],
  gallery: [
    ['First row is visible on mobile', product.gallery.example],
    ['Short galleries keep every photo', { photos: ['a', 'b'], columns: 4 }],
    ['Empty galleries stay empty', { photos: [], columns: 1 }],
  ],
  search: [
    ['Existing city searches still work', { ...product.search.example, query: ' ON ' }],
    ['Unknown places return no matches', { ...product.search.example, query: 'zzz' }],
    ['Blank searches stay empty', { ...product.search.example, query: ' ' }],
  ],
}

// These are synthetic traffic windows, not customer measurements. Window 0 is the preflight.
export function replay(area: Area, code: string, window: number) {
  const run = (data: unknown) => execute(code, parseInput(area, data))
  switch (area) {
    case 'checkout': {
      const steps = run({ member: false })
      const abandon = [17, 18, 16, 19][window]
      return abandon + (steps.includes('account') ? 18 : 0)
    }
    case 'maps': {
      const places = ['ABACBDC', 'BACDBCA', 'DABBCEAD', 'DEFEGBD'][window].split('')
      return run({ places }).length * 4
    }
    case 'gallery': {
      const columns = [2, 3, 2, 3][window]
      const photos = ['entrance', 'bed', 'view', 'pool', 'terrace', 'lobby', 'bath']
      return 120 + run({ photos, columns }).length * [340, 360, 320, 350][window]
    }
    case 'search': {
      const cities = [...product.search.example.cities, { name: 'Osaka', code: 'KIX' }]
      const codes = ['LHR', ' CDG ', 'kix', 'cdg']
      const queries = ['par', 'osa', 'London', 'pa', 'is', 'LHR', 'unknown', 'KIX', 'lon', codes[window]]
      return queries.filter(query => !run({ query, cities }).length).length * 10
    }
  }
}

export function checkCode(area: Area, before: string, candidate: string): Check[] {
  const checks: Check[] = []
  for (const [name, example] of cases[area]) {
    try {
      execute(candidate, parseInput(area, example))
      checks.push({ name, passed: true })
    } catch {
      return [...checks, { name, passed: false, detail: 'Invalid result, runtime limit or contract violation.' }]
    }
  }
  const name = `Lower ${product[area].metric.toLowerCase()} on sample traffic`
  try {
    const control = replay(area, before, 0)
    const result = replay(area, candidate, 0)
    checks.push({ name, passed: result < control, detail: `${metric(area, control)} → ${metric(area, result)}` })
  } catch {
    checks.push({ name, passed: false, detail: 'Sample traffic failed the product contract.' })
  }
  return checks
}
