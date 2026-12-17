import { auth, session } from './auth.ts'
import { HttpError, readJson, serve } from './http.ts'
import { execute, validate } from './audit.ts'
import { openHistory, type Audit } from './database.ts'

const origins = new Set((process.env.FRONTEND_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim()))
const history = openHistory()
const pending = new Map<string, Promise<Audit & {note: string}>>()

function field(value: unknown, min: number, max: number) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new HttpError(400, 'Проверьте длину и формат полей.')
  }
  return value.trim()
}

function required<T>(run: T | null | undefined) {
  if (!run) throw new HttpError(404, 'Прогон не найден.')
  return run
}

async function create(owner: string, input: Record<string, unknown>) {
  validate(input)
  if (typeof input.id !== 'string' || !/^[\w-]{16,64}$/.test(input.id)) {
    throw new HttpError(400, 'Некорректный идентификатор.')
  }
  const run: Omit<Audit, 'startedAt' | 'finishesAt' | 'status' | 'report'> = {
    id: input.id, agent: field(input.agent, 2, 60), description: field(input.description, 1, 2000),
    scenario: input.scenario, endpoint: input.endpoint, simulateError: input.simulateError,
  }
  if (run.scenario === 'custom') {
    run.vector = field(input.vector, 1, 2000)
    run.criterion = field(input.criterion, 1, 2000)
  }
  const key = owner + ':' + run.id
  const previous = pending.get(key)
  if (previous) return previous
  const task = (async () => {
    const existing = await history.get(owner, run.id)
    if (existing) return existing
    const startedAt = Date.now()
    const report = await execute(run)
    return history.create(owner, { ...run, startedAt, finishesAt: Date.now(), status: 'completed', report })
  })()
  pending.set(key, task)
  try {
    return await task
  } finally {
    pending.delete(key)
  }
}

export const server = serve({
  async health() {
    await history.ready()
    return { ok: true, auth: true, database: 'postgresql' }
  },
  port: Number(process.env.API_PORT || 8000),
  async route(req, res) {
    res.setHeader('Vary', 'Origin')
    const origin = req.headers.origin
    if (origin && !origins.has(origin)) throw new HttpError(403, 'Источник запроса не разрешён.')
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
    const match = /^\/api\/audits(?:\/([\w-]{1,64}))?$/.exec(req.url || '')
    const action = /^\/api\/auth\/(register|login|logout|session)$/.exec(req.url || '')?.[1]
    if (!match && !action) throw new HttpError(404, 'Маршрут не найден.')
    const id = match?.[1]
    const methods = action ? [action === 'session' ? 'GET' : 'POST']
      : id ? ['GET', 'PATCH', 'DELETE'] : ['GET', 'POST']
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '))
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      return
    }
    if (!methods.includes(req.method || '')) throw new HttpError(405, 'Метод недоступен.')
    if (action) return auth(action, req, res, history)
    const owner = (await session(req, history)).id
    if (req.method === 'GET') return id ? required(await history.get(owner, id)) : history.list(owner)
    if (id && req.method === 'DELETE') {
      required(await history.remove(owner, id))
      return
    }
    const input = await readJson(req)
    if (id && req.method === 'PATCH') {
      if (Object.keys(input).length !== 1) throw new HttpError(400, 'Допустимо только поле note.')
      return required(await history.update(owner, id, field(input.note, 0, 1000)))
    }
    const result = await create(owner, input)
    res.statusCode = 201
    return result
  },
})
server.on('close', history.close)
