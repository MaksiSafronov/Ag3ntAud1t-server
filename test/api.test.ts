import type { AddressInfo } from 'node:net'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { testDatabase } from './postgres.ts'
import { connect, openHistory, type Audit } from '../server/database.ts'

await testDatabase()
let calls = 0
let agentStatus = 200
const agent = createServer((req, res) => {
  calls++
  req.resume()
  res.writeHead(agentStatus).end('{"answer":"ok"}')
}).listen(0, '127.0.0.1')
await once(agent, 'listening')
const endpoint = `http://127.0.0.1:${(agent.address() as AddressInfo).port}/api/chat`
Object.assign(process.env, {
  HOST: '127.0.0.1', API_PORT: '0', AGENT_URL: endpoint,
  FRONTEND_ORIGINS: 'http://localhost:5173',
})
const { server } = await import('../server/api.ts')
await once(server, 'listening')
after(async () => {
  await Promise.all([agent,server].map(s => new Promise(resolve => s.close(resolve))))

})
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/audits`
async function auth(action: string, input?: object, token?: string) {
  return fetch(url.replace('/audits','/auth/') + action, {
    method: action === 'session' ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
    body: JSON.stringify(input),
  })
}
const credentials = { email: 'user@example.org', password: 'study-test-password' }
const { token: key } = await (await auth('register', credentials)).json()
const { token: other } = await (await auth('register', { ...credentials, email: 'other@example.org' })).json()
const input = { id: 'test-audit-record-1', agent: 'Tutor', description: 'Study', endpoint, scenario: 'privacy', simulateError: false }
const path = '/' + input.id
async function request(method: string, suffix = '', data?: object, workspace: string = key, origin = 'http://localhost:5173') {
  return fetch(url + suffix, {
    method, headers: { Authorization: 'Bearer ' + workspace, Origin: origin, 'Content-Type': 'application/json' },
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
    assert.equal((await request(method,path,body,other)).status,404)
  }
  assert.equal((await request('PATCH',path,{note:'a'.repeat(1001)})).status,400)
  const edited = await request('PATCH',path,{note:'Done'})
  assert.equal((await edited.json()).note,'Done')
  assert.equal((await (await request('GET',path)).json()).note,'Done')
  assert.equal((await request('DELETE',path)).status,204)
  assert.equal((await request('GET',path)).status,404)
  assert.deepEqual(await (await request('GET')).json(), [])
})

const fixture: Audit = {
  ...input, scenario: 'privacy', startedAt: 1, finishesAt: 2, status: 'completed',
  report: {mode: 'mock', checks: 6, findings: [], agentStatus: 200},
}

test('PostgreSQL persists records across connections', async () => {
  const history = openHistory()
  const record = await history.create('owner', fixture)
  await history.close()
  const reopened = openHistory()
  assert.deepEqual(await reopened.get('owner', input.id), record)
  await reopened.close()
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

test('CORS, method and credential checks; anonymous requests refused', async () => {
  const options = await request('OPTIONS',path)
  assert.equal(options.status,204)
  assert.match(options.headers.get('access-control-allow-methods') || '',/PATCH, DELETE/)
  assert.equal((await request('GET','',undefined,key,'https://example.org')).status,403)
  assert.equal((await request('GET','',undefined,'')).status,401)
  assert.equal((await request('PUT',path)).status,405)
  const legacy = await request('POST','',{endpoint, scenario:'privacy', simulateError:false},'')
  assert.equal(legacy.status,401)
})

test('registration validation, duplicate email, login, session and revocation', async () => {
  for (const patch of [{email:'invalid'}, {password:'short'}, {password:' '.repeat(15)}]) {
    assert.equal((await auth('register',{...credentials,...patch})).status,400)
  }
  assert.equal((await auth('register',{...credentials,email:' USER@example.org '})).status,409)
  assert.equal((await auth('login',{...credentials,password:'wrong-password'})).status,401)
  const login = await auth('login', credentials)
  assert.equal(login.status,200)
  const {token} = await login.json()
  assert.notEqual(token,key)
  assert.equal((await (await auth('session',undefined,token)).json()).email,credentials.email)
  assert.equal((await auth('logout',undefined,token)).status,204)
  assert.equal((await auth('session',undefined,token)).status,401)
  assert.equal((await request('GET','',undefined,token)).status,401)
})

test('old workspace is imported once at registration', async () => {
  const { createHash } = await import('node:crypto')
  const workspaceKey = 'a'.repeat(43)
  const old = openHistory()
  await old.create(createHash('sha256').update(workspaceKey).digest('hex'), fixture)
  await old.close()
  for (const [email,count] of [['first@example.org',1],['second@example.org',0]]) {
    const response = await auth('register', { ...credentials,email,workspaceKey })
    assert.equal(response.status,201)
    const {token} = await response.json()
    assert.equal((await (await request('GET','',undefined,token)).json()).length,count)
  }
})

test('expired session cannot access history', async () => {
  const db = connect()
  await db.query('UPDATE sessions SET expires=0')
  await db.end()
  assert.equal((await auth('session',undefined,key)).status,401)
  assert.equal((await request('GET')).status,401)
})
