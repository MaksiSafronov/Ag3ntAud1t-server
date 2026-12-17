import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { HttpError, readJson } from './http.mjs'

const derive = promisify(scrypt)
const digest = value => createHash('sha256').update(value).digest('hex')
const seed = randomBytes(16)
const attempts = new Map()
let active = 0

function limit(email) {
  const now = Date.now()
  for (const [key, entry] of attempts) {
    if (entry.until <= now) attempts.delete(key)
  }
  const entry = attempts.get(email) ?? { count: 0, until: now + 60000 }
  if (entry.count >= 8 || active >= 2 || attempts.size >= 5000) {
    throw new HttpError(429, 'Слишком много попыток. Повторите через минуту.')
  }
  entry.count++
  attempts.set(email, entry)
}

export function session(req, db) {
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '')?.[1]
  const user = token && db.session(digest(token), Date.now())
  if (!user) throw new HttpError(401, 'Войдите в кабинет.')
  return user
}

export async function auth(action, req, res, db) {
  if (action === 'session') return session(req, db)
  if (action === 'logout') {
    session(req, db)
    db.revoke(digest(req.headers.authorization.slice(7)))
    return
  }
  const input = await readJson(req)
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) {
    throw new HttpError(400, 'Введите корректный email.')
  }
  const { password, workspaceKey } = input
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 || !password.trim()) {
    throw new HttpError(400, 'Пароль должен содержать от 12 до 128 символов.')
  }
  if (workspaceKey !== undefined && (typeof workspaceKey !== 'string' || !/^[\w-]{32,100}$/.test(workspaceKey))) {
    throw new HttpError(400, 'Некорректный ключ прежней истории.')
  }
  limit(email)
  const register = action === 'register'
  const existing = db.user(email)
  const salt = register ? randomBytes(16) : existing?.salt ?? seed
  active++
  let hash
  try {
    hash = await derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })
  } finally {
    active--
  }
  const id = register ? randomUUID() : existing?.id
  if (!register && (!existing || !timingSafeEqual(hash, existing.hash))) {
    throw new HttpError(401, 'Неверный email или пароль.')
  }
  const token = randomBytes(32).toString('base64url')
  const expiresAt = Date.now() + 86400000
  db.signIn({ id, email, salt, hash, register, previous: workspaceKey && digest(workspaceKey),
    tokenHash: digest(token), expiresAt })
  attempts.delete(email)
  res.statusCode = register ? 201 : 200
  return { id, email, expiresAt, token }
}
