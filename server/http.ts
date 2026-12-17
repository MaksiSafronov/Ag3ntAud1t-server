import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function endpoint(value: string | undefined, name: string) {
  if (!value) throw new Error(name + " is required")
  const url = new URL(value)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.hash) {
    throw new Error(`${name} must be HTTPS, or HTTP on loopback for local development`)
  }
  return url.href
}

export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Ожидается application/json.')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 32768) {
      req.resume()
      throw new HttpError(413, 'Запрос слишком большой.')
    }
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Invalid JSON and non-object JSON have the same API response.
  }
  throw new HttpError(400, 'Ожидается JSON-объект.')
}

type ServerOptions = {
  port: number
  route: (req: IncomingMessage, res: ServerResponse) => Promise<unknown>
  health?: () => Promise<object>
}

export function serve({ port, route, health }: ServerOptions) {
  return createServer({ requestTimeout: 15000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      if (req.method === 'GET' && req.url === '/healthz') {
        const result = health ? await health() : { ok: true }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result))
        return
      }
      const result = await route(req, res)
      if (result === undefined) {
        res.writeHead(204).end()
        return
      }
      res.writeHead(res.statusCode, { 'Content-Type': 'application/json' }).end(JSON.stringify(result))
    } catch (error) {
      const known = error instanceof HttpError
      if (!known) console.error(error instanceof Error ? error.name : 'Unknown error')
      res.writeHead(known ? error.status : 500, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: known ? error.message : 'Внутренняя ошибка сервиса.' }))
    }
  }).listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Listening on ${port}`))
}
