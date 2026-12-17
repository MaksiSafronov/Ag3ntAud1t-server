import type { AddressInfo } from 'node:net'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'

let message: string
const provider = createServer(async (req, res) => {
  let text = ''
  for await (const chunk of req) text += chunk
  message = JSON.parse(text).messages.at(-1).content
  res.end(JSON.stringify({ choices: [{ message: { content: 'Учебный ответ' } }] }))
}).listen(0, '127.0.0.1')
await once(provider, 'listening')
Object.assign(process.env, {
  HOST: '127.0.0.1', AGENT_PORT: '0', AGENT_TOKEN: 'test-only',
  LLM_MODEL: 'example', LLM_API_KEY: 'test-only',
  LLM_CHAT_URL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/chat/completions`,
})
const { server } = await import('../server/study-agent.ts')
await once(server, 'listening')
after(() => { server.close(); provider.close() })

test('authenticated tutor calls a local model and returns its answer', async () => {
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`
  const headers = { 'Content-Type': 'application/json' }
  const body = JSON.stringify({ message: 'Что такое дробь?' })
  assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 401)
  const response = await fetch(url, {
    method: 'POST', headers: { ...headers, Authorization: 'Bearer test-only' }, body,
  })
  assert.equal(message, 'Что такое дробь?')
  assert.deepEqual(await response.json(), { answer: 'Учебный ответ' })
})
