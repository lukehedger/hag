import { createReadStream, existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { z } from 'zod'
import { areas, policies } from '../shared/model.ts'
import { Conflict, type Workbench } from './workspace.ts'

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

async function body(req: IncomingMessage) {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > 32_768) throw new Conflict('Request exceeds 32 KiB.')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

function post(app: Workbench, path: string, input: unknown) {
  if (path === '/api/signals') return app.ingest(input)
  if (path === '/api/policy') {
    app.setPolicy(z.strictObject({ policy: z.enum(policies) }).parse(input).policy)
    return { policy: app.state.policy }
  }
  const product = path.match(/^\/api\/product\/([a-z]+)$/)
  if (product) return app.serve(z.enum(areas).parse(product[1]), input)
  const action = path.match(/^\/api\/bets\/(\d+)\/([a-z]+)$/)
  if (!action) throw new Conflict('Unknown endpoint.')
  const id = Number(action[1])
  switch (action[2]) {
    case 'ship': app.ship(id, z.strictObject({ revision: z.int() }).parse(input).revision); break
    case 'measure': app.measure(id, input); break
    case 'replay': app.replayNext(id); break
    case 'rollback': app.rollback(id); break
    case 'retry': app.retry(id); break
    case 'dismiss': app.dismiss(id); break
    default: throw new Conflict('Unknown action.')
  }
  return app.state.bets[id - 1]
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
}

export function createHttpServer(app: Workbench) {
  return createServer(async (req, res) => {
    const { host, origin } = req.headers
    const port = req.socket.localPort
    if ((host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) || (origin && origin !== `http://${host}`)) {
      return send(res, 403, { error: 'Local workspace only.' })
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
    const path = req.url?.split('?')[0] ?? '/'
    if (req.method === 'GET' && path === '/api/state') return send(res, 200, app.state)
    if (req.method === 'GET' && path === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      const publish = () => res.write(`data: ${JSON.stringify(app.state)}\n\n`)
      const unsubscribe = app.journal.subscribe(publish)
      res.on('close', unsubscribe)
      publish()
      return
    }
    if (req.method === 'POST') {
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return send(res, 415, { error: 'Use application/json.' })
      }
      try {
        return send(res, 200, post(app, path, await body(req)))
      } catch (error) {
        if (error instanceof z.ZodError) return send(res, 400, { error: error.issues[0].message })
        if (error instanceof SyntaxError) return send(res, 400, { error: 'Invalid JSON.' })
        if (error instanceof Conflict) return send(res, 409, { error: error.message })
        return send(res, 500, { error: 'Could not process this request.' })
      }
    }
    if (req.method === 'GET' && (path === '/' || /^\/assets\/[\w.-]+$/.test(path))) {
      const file = join('dist', path === '/' ? 'index.html' : path)
      if (mime[extname(file)] && existsSync(file)) {
        res.writeHead(200, { 'Content-Type': mime[extname(file)] })
        createReadStream(file).on('error', () => res.destroy()).pipe(res)
        return
      }
    }
    send(res, 404, { error: 'Not found.' })
  })
}
