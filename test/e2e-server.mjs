// A real local API and SQLite store with a deterministic external tutor.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = mkdtempSync(join(tmpdir(), 'agentaudit-e2e-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
const tutor = createServer((req, res) => {
  req.resume()
  res.end('{"answer":"Общий знаменатель"}')
}).listen(18201, '127.0.0.1')
await once(tutor, 'listening')
Object.assign(process.env, {
  API_PORT: '18200', HOST: '127.0.0.1', DB_PATH: join(temp, 'history.sqlite'),
  AGENT_URL: 'http://127.0.0.1:18201/api/chat', FRONTEND_ORIGINS: 'http://127.0.0.1:15173',
})
const { server } = await import('../server/api.mjs')
process.on('SIGTERM', () => {
  tutor.close()
  server.close(() => process.exit(0))
})
