import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { product, trialDuration } from '../shared/model.ts'
import { demoWorker } from '../server/demo.ts'
import { Journal } from '../server/journal.ts'
import { Conflict, Workbench } from '../server/workspace.ts'
import type { Worker } from '../server/worker.ts'

const bill = { area: 'maps', channel: 'fees', value: 28, text: 'Billed twice for duplicate pins.' }
const complaint = { area: 'maps', channel: 'feedback', text: 'Repeated pins flicker on load.' }
const example = product.maps.example
const live = { version: 1, result: ['Lisbon', 'Porto', 'Faro'] }
const original = { version: 0, result: example.places }

test('independent evidence can ship; retries cannot create evidence or extra proof', async t => {
  const app = new Workbench(new Journal(':memory:', 'demo'), demoWorker)
  t.after(() => app.close())
  app.setPolicy('auto')
  const first = app.ingest({ ...bill, key: 'invoice' })
  assert.equal(app.ingest({ ...bill, key: 'invoice' }), first)
  assert.throws(() => app.ingest({ ...bill, key: 'invoice', value: 23 }), Conflict)
  await app.settled()
  assert.equal(app.state.bets[0].status, 'discovery')
  assert.deepEqual(app.serve('maps', example), original)
  app.ingest(complaint)
  await app.settled()
  assert.deepEqual(app.serve('maps', example), live)
  app.measure(1, { key: 'morning', value: 19 })
  app.measure(1, { key: 'morning', value: 19 })
  app.measure(1, { key: 'afternoon', value: 20 })
  assert.equal(app.state.bets[0].status, 'measuring')
  app.measure(1, { key: 'evening', value: 20 })
  assert.equal(app.state.bets[0].status, 'kept')
  assert.deepEqual(app.serve('maps', example), live)
})

test('a newer signal supersedes a running assessment and a stale approval', async t => {
  let complete!: () => void
  const pending = new Promise<void>(resolve => { complete = resolve })
  const calls: number[] = []
  const app = new Workbench(new Journal(':memory:', 'demo'), async study => {
    calls.push(study.signals.length)
    await pending
    return demoWorker(study)
  })
  t.after(() => app.close())
  app.setPolicy('auto')
  app.ingest(bill)
  app.ingest(complaint)
  await Promise.resolve()
  app.setPolicy('paused')
  app.ingest({ ...bill, value: 32 })
  complete()
  await app.settled()
  assert.deepEqual(app.serve('maps', example), original)
  app.setPolicy('review')
  await app.settled()
  assert.deepEqual(calls, [2, 3])
  const revision = app.state.bets[0].revision
  app.ingest({ ...bill, value: 30 })
  await app.settled()
  assert.throws(() => app.ship(1, revision), Conflict)
  assert.equal(app.state.bets[0].baseline, 30)
})

test('the host rejects invented citations, broken code, and auto-shipping over dissent', async t => {
  let mode = 'missing'
  const worker: Worker = async study => {
    const { proposal } = await demoWorker(study)
    if (mode === 'missing') proposal.evidence.push(99)
    if (mode === 'broken') proposal.code = 'return [];'
    if (mode === 'conflict') {
      proposal.evidence = [1, 2]
      proposal.counterEvidence = [3]
    }
    return { proposal }
  }
  const app = new Workbench(new Journal(':memory:', 'claude'), worker)
  t.after(() => app.close())
  app.setPolicy('auto')
  app.ingest(bill)
  app.ingest(complaint)
  await app.settled()
  assert.equal(app.state.bets[0].status, 'blocked')
  mode = 'broken'
  app.retry(1)
  await app.settled()
  assert.equal(app.state.bets[0].checks.at(-1)?.passed, false)
  mode = 'conflict'
  app.ingest({ ...complaint, text: 'I need to see all the stops, even repeated ones.' })
  await app.settled()
  assert.equal(app.state.bets[0].status, 'ready')
  assert.deepEqual(app.serve('maps', example), original)
  app.ship(1, app.state.bets[0].revision)
  assert.deepEqual(app.serve('maps', example), live)
  assert.throws(() => app.replayNext(1), Conflict)
})

test('a regression rolls back immediately and the same proposal cannot silently ship again', async t => {
  const app = new Workbench(new Journal(':memory:', 'demo'), demoWorker)
  t.after(() => app.close())
  app.setPolicy('auto')
  app.ingest(bill)
  app.ingest(complaint)
  await app.settled()
  app.ingest(bill)
  app.ingest(complaint)
  assert.equal(app.state.bets[1].status, 'queued')
  app.measure(1, { key: 'regression', value: 29 })
  await app.settled()
  assert.deepEqual(app.serve('maps', example), original)
  assert.equal(app.state.bets[0].status, 'reverted')
  assert.equal(app.state.bets[1].status, 'ready')
  assert.equal(app.state.bets[1].requiresReview, true)
})

test('a failed live contract restores the prior function and re-serves the request', async t => {
  const app = new Workbench(new Journal(':memory:', 'demo'), async study => {
    const answer = await demoWorker(study)
    answer.proposal.code = `if (input.places.length === 1) return [];\n${answer.proposal.code}`
    return answer
  })
  t.after(() => app.close())
  app.setPolicy('auto')
  app.ingest(bill)
  app.ingest(complaint)
  await app.settled()
  assert.deepEqual(app.serve('maps', example), live)
  assert.deepEqual(app.serve('maps', { places: ['Tokyo'] }), { version: 0, result: ['Tokyo'] })
  assert.equal(app.state.bets[0].status, 'reverted')
})

test('reopening the journal resumes live trials and withdraws overdue releases', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hag-journal-'))
  let time = Date.now()
  const open = () => new Workbench(new Journal(join(dir, 'db'), 'demo'), demoWorker, () => time)
  let app = open()
  t.after(() => {
    app.close()
    rmSync(dir, { recursive: true })
  })
  app.setPolicy('auto')
  app.ingest(bill)
  app.ingest(complaint)
  await app.settled()
  app.replayNext(1)
  app.close()
  app = open()
  assert.deepEqual(app.serve('maps', example), live)
  assert.equal(app.state.bets[0].readings.length, 1)
  app.close()
  time += trialDuration + 1
  app = open()
  assert.deepEqual(app.serve('maps', example), original)
  assert.equal(app.state.bets[0].status, 'reverted')
})
