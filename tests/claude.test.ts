import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { Journal } from '../server/journal.ts'
import { Workbench } from '../server/workspace.ts'
import { claudeWorker } from '../server/worker.ts'
import type { Proposal } from '../shared/model.ts'

test('the headless SDK can test a change and return a structured bet without a chat', { timeout: 30_000 }, async t => {
  const proposal: Proposal = {
    title: 'Skip registration', finding: 'Sign-up blocks guests.', hypothesis: 'Fewer steps will reduce exits.',
    risk: 'Recovery could get harder.', next: 'Skip account creation.', evidence: [1, 2], counterEvidence: [],
    decision: 'change', code: 'return ["details", "payment", "confirmation"];',
  }
  // Stub only the Messages transport. The SDK subprocess, permissions, MCP and runtime are real.
  let calls = 0
  let tested = false
  const api = createServer(async (req, res) => {
    if (!req.url?.startsWith('/v1/messages')) return res.writeHead(404).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    calls++
    if (calls === 2) tested = JSON.stringify(request.messages).includes('Members skip account creation')
    const name = calls === 1 ? 'mcp__wayfinder__test' : 'StructuredOutput'
    const input = calls === 1 ? { code: proposal.code } : proposal
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = (type: string, fields = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`)
    event('message_start', { message: {
      id: `msg_${calls}`, type: 'message', model: request.model, role: 'assistant', content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 },
    } })
    event('content_block_start', { index: 0, content_block: { type: 'tool_use', name, id: `toolu_${calls}`, input: {} } })
    event('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } })
    event('content_block_stop', { index: 0 })
    event('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 10 } })
    event('message_stop')
    res.end()
  }).listen(0, '127.0.0.1')
  await once(api, 'listening')
  const address = api.address()
  assert(address && typeof address === 'object')
  const cwd = mkdtempSync(join(tmpdir(), 'hag-sdk-'))
  const worker = claudeWorker(cwd, ({ prompt, options }) => query({
    prompt,
    options: {
      ...options,
      env: {
        ...options?.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${address.port}`, ANTHROPIC_API_KEY: 'local-fixture',
      },
    },
  }))
  const app = new Workbench(new Journal(':memory:', 'claude'), worker)
  t.after(() => {
    app.close()
    api.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  app.setPolicy('auto')
  app.ingest({ area: 'checkout', channel: 'behavior', value: 40, text: 'Guest exits rose.' })
  app.ingest({ area: 'checkout', channel: 'feedback', text: 'I cannot book without signing up.' })
  await app.settled()
  assert(tested, 'the second model request must include the result of the lab tool')
  assert.deepEqual(app.state.bets[0].proposal, proposal)
  assert.deepEqual(app.serve('checkout', { member: false }), { version: 1, result: ['details', 'payment', 'confirmation'] })
})
