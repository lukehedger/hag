import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { openDemo } from './demo.ts'
import { createHttpServer } from './http.ts'
import { Journal } from './journal.ts'
import { Workbench } from './workspace.ts'

const engine = process.env.HAG_ENGINE ?? 'demo'
if (engine !== 'demo' && engine !== 'claude') throw new Error('HAG_ENGINE must be demo or claude.')
if (engine === 'claude' && !process.env.ANTHROPIC_API_KEY) {
  throw new Error('Set ANTHROPIC_API_KEY in the server environment to use HAG_ENGINE=claude.')
}

if (process.argv.includes('--dev')) {
  const { build } = await import('vite')
  await build({ build: { watch: {} } })
}

const directory = resolve('.hag')
const ephemeral = process.env.HAG_EPHEMERAL === '1'
if (!ephemeral || engine === 'claude') mkdirSync(directory, { recursive: true, mode: 0o700 })
const db = ephemeral ? ':memory:' : resolve(directory, `${engine}.sqlite`)

async function openClaude() {
  const { claudeWorker } = await import('./worker.ts')
  const cwd = resolve(directory, 'worker')
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  return new Workbench(new Journal(db, 'claude'), claudeWorker(cwd))
}

const app = engine === 'demo' ? await openDemo(db) : await openClaude()
const server = createHttpServer(app)
const port = Number(process.env.PORT ?? 4310)
server.listen(port, '127.0.0.1', () => {
  console.log(`hag · ${engine} · http://127.0.0.1:${port}`)
})
