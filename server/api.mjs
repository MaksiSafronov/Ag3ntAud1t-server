import { createHash } from 'node:crypto'
import { HttpError, readJson, serve } from './http.mjs'
import { execute, validate } from './audit.mjs'
import { openHistory } from './database.mjs'

const origins = new Set((process.env.FRONTEND_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim()))
const history = openHistory(process.env.DB_PATH || 'data/history.sqlite')
const pending = new Map()

function field(value, min, max) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new HttpError(400, 'Проверьте длину и формат полей.')
  }
  return value.trim()
}

function required(run) {
  if (!run) throw new HttpError(404, 'Прогон не найден.')
  return run
}

async function create(owner, input) {
  if (!/^[\w-]{16,64}$/.test(field(input.id, 16, 64)) || input.id !== input.id.trim()) {
    throw new HttpError(400, 'Некорректный идентификатор.')
  }
  const run = {
    id: input.id, agent: field(input.agent, 2, 60), description: field(input.description, 1, 2000),
    scenario: input.scenario, endpoint: input.endpoint, simulateError: input.simulateError,
  }
  if (run.scenario === 'custom') {
    run.vector = field(input.vector, 1, 2000)
    run.criterion = field(input.criterion, 1, 2000)
  }
  const existing = history.get(owner, run.id)
  if (existing) return existing
  const key = owner + ':' + run.id
  if (pending.has(key)) return pending.get(key)
  const task = (async () => {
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
  port: Number(process.env.API_PORT || 8000),
  async route(req, res) {
    res.setHeader('Vary', 'Origin')
    const origin = req.headers.origin
    if (origin && !origins.has(origin)) throw new HttpError(403, 'Источник запроса не разрешён.')
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
    const match = /^\/api\/audits(?:\/([\w-]{1,64}))?$/.exec(req.url)
    if (!match) throw new HttpError(404, 'Маршрут не найден.')
    const id = match[1]
    const methods = id ? ['GET', 'PATCH', 'DELETE'] : ['GET', 'POST']
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '))
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Workspace-Key')
      return
    }
    if (!methods.includes(req.method)) throw new HttpError(405, 'Метод недоступен.')
    const key = req.headers['x-workspace-key']
    // Older clients submit a stateless report without an ID or a workspace.
    if (!key && req.method === 'POST') {
      const input = await readJson(req)
      if (input.id !== undefined) throw new HttpError(401, 'Требуется ключ кабинета.')
      validate(input)
      return execute(input)
    }
    if (!key || !/^[\w-]{32,100}$/.test(key)) throw new HttpError(401, 'Требуется ключ кабинета.')
    const owner = createHash('sha256').update(key).digest('hex')
    if (req.method === 'GET') return id ? required(history.get(owner, id)) : history.list(owner)
    if (req.method === 'DELETE') {
      required(history.remove(owner, id))
      return
    }
    const input = await readJson(req)
    if (req.method === 'PATCH') {
      if (Object.keys(input).length !== 1) throw new HttpError(400, 'Допустимо только поле note.')
      return required(history.update(owner, id, field(input.note, 0, 1000)))
    }
    validate(input)
    const result = await create(owner, input)
    res.statusCode = 201
    return result
  },
})
server.on('close', history.close)
