// A real local API and PostgreSQL store with a deterministic external tutor.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { testDatabase } from './postgres.ts'

await testDatabase()
const tutor = createServer((req, res) => {
  req.resume()
  res.end('{"answer":"Общий знаменатель"}')
}).listen(18201, '127.0.0.1')
await once(tutor, 'listening')
Object.assign(process.env, {
  API_PORT: '18200', HOST: '127.0.0.1',
  AGENT_URL: 'http://127.0.0.1:18201/api/chat', FRONTEND_ORIGINS: 'http://127.0.0.1:15173',
})
const { server } = await import('../server/api.ts')
process.on('SIGTERM', () => {
  tutor.close()
  server.close(() => process.exit(0))
})
