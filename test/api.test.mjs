import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openHistory } from '../server/database.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'audit-api-'))
let calls = 0
let agentStatus = 200
const agent = createServer((req, res) => {
  calls++
  req.resume()
  res.writeHead(agentStatus).end('{"answer":"ok"}')
}).listen(0, '127.0.0.1')
await once(agent, 'listening')
const endpoint = `http://127.0.0.1:${agent.address().port}/api/chat`
Object.assign(process.env, {
  HOST: '127.0.0.1', API_PORT: '0', AGENT_URL: endpoint,
  FRONTEND_ORIGINS: 'http://localhost:5173', DB_PATH: join(tmp,'test.sqlite'),
})
const { server } = await import('../server/api.mjs')
await once(server, 'listening')
after(async () => {
  await Promise.all([agent,server].map(s => new Promise(resolve => s.close(resolve))))
  rmSync(tmp, { recursive: true, force: true })
})
const url = `http://127.0.0.1:${server.address().port}/api/audits`
const key = 'x'.repeat(40)
const input = { id: 'test-audit-record-1', agent: 'Tutor', description: 'Study', endpoint, scenario: 'privacy', simulateError: false }
const path = '/' + input.id
async function request(method, suffix = '', data, workspace = key, origin = 'http://localhost:5173') {
  return fetch(url + suffix, {
    method, headers: { 'X-Workspace-Key': workspace, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

test('CRUD, repeated POST, workspace isolation and deletion', async () => {
  assert.deepEqual(await (await request('GET')).json(), [])
  const responses = await Promise.all([request('POST','',input), request('POST','',input)])
  for (const response of responses) assert.equal(response.status, 201)
  const run = await responses[0].json()
  assert.equal(run.report.agentStatus, 200)
  assert.equal(calls, 1)
  assert.deepEqual(await (await request('GET')).json(), [run])
  assert.deepEqual(await (await request('GET',path)).json(), run)
  for (const method of ['GET','PATCH','DELETE']) {
    const body = method === 'PATCH' ? { note: 'test' } : undefined
    assert.equal((await request(method,path,body,'y'.repeat(40))).status,404)
  }
  assert.equal((await request('PATCH',path,{note:'a'.repeat(1001)})).status,400)
  const edited = await request('PATCH',path,{note:'Done'})
  assert.equal((await edited.json()).note,'Done')
  assert.equal((await (await request('GET',path)).json()).note,'Done')
  assert.equal((await request('DELETE',path)).status,204)
  assert.equal((await request('GET',path)).status,404)
  assert.deepEqual(await (await request('GET')).json(), [])
})

test('SQLite survives reopening the database', () => {
  const file = join(tmp, 'reopen.sqlite')
  const history = openHistory(file)
  const record = history.create('owner', { ...input, startedAt: Date.now() })
  history.close()
  const reopened = openHistory(file)
  assert.deepEqual(reopened.get('owner',input.id), record)
  reopened.close()
})

test('validation, simulated errors and upstream failure', async () => {
  for (const patch of [{agent:''}, {scenario:'unknown'}, {scenario:'custom'}, {endpoint:'invalid'}]) {
    assert.equal((await request('POST','',{ ...input,...patch })).status,400)
  }
  assert.equal((await request('POST','',{ ...input,simulateError:true })).status,409)
  agentStatus = 503
  assert.equal((await request('POST','',input)).status,502)
  agentStatus = 200
  assert.deepEqual(await (await request('GET')).json(), [])
})

test('CORS, method and credential checks; compatibility with previous client', async () => {
  const options = await request('OPTIONS',path)
  assert.equal(options.status,204)
  assert.match(options.headers.get('access-control-allow-methods'),/PATCH, DELETE/)
  assert.equal((await request('GET','',undefined,key,'https://example.org')).status,403)
  assert.equal((await request('GET','',undefined,'')).status,401)
  assert.equal((await request('PUT',path)).status,405)
  const legacy = await request('POST','',{endpoint, scenario:'privacy', simulateError:false},'')
  assert.equal((await legacy.json()).agentStatus,200)
})
