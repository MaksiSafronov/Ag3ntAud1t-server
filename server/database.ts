import { Pool, type PoolClient } from 'pg'
import { HttpError } from './http.ts'
import type { ScenarioId, Finding } from '../shared/scenarios.ts'

export type Audit = {
  id: string
  agent: string
  description: string
  endpoint: string
  scenario: ScenarioId
  simulateError: boolean
  vector?: string
  criterion?: string
  startedAt: number
  finishesAt: number
  status: 'completed'
  report: { mode: 'mock'; agentStatus: number; checks: number; findings: readonly Finding[] }
}
type Row = { payload: Audit; note: string }
type User = { id: string; email: string; salt: Buffer; hash: Buffer }
type Login = User & { register: boolean; previous?: string; tokenHash: string; expiresAt: number }

export function connect() {
  if (!process.env.PGHOST) throw new Error('Set PGHOST for PostgreSQL')
  const pool = new Pool({ connectionTimeoutMillis: 5000, max: 10 })
  pool.on('error', error => console.error('PostgreSQL:', error.name))
  return pool
}

export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

function decode(row: Row) {
  return { ...row.payload, note: row.note }
}

export function openHistory() {
  const db = connect()
  return {
    async ready() {
      await db.query('SELECT 1 FROM users, sessions, audits LIMIT 0')
    },
    async user(email: string) {
      return (await db.query<User>('SELECT * FROM users WHERE email=$1', [email])).rows.at(0)
    },
    async session(token: string, now: number) {
      const result = await db.query<{ id: string; email: string; expiresAt: number }>(`
        SELECT users.id, email, expires::double precision AS "expiresAt"
        FROM sessions JOIN users ON user_id=users.id WHERE token_hash=$1 AND expires>$2
      `, [token, now])
      return result.rows.at(0)
    },
    revoke: (token: string) => db.query('DELETE FROM sessions WHERE token_hash=$1', [token]),
    async signIn({ id, email, salt, hash, register, previous, tokenHash, expiresAt }: Login) {
      await transaction(db, async client => {
        if (register) {
          const result = await client.query(
            'INSERT INTO users(id,email,salt,hash) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING',
            [id, email, salt, hash])
          if (!result.rowCount) throw new HttpError(409, 'Этот email уже зарегистрирован.')
          if (previous) await client.query('UPDATE audits SET owner=$1 WHERE owner=$2', [id, previous])
        }
        await client.query('DELETE FROM sessions WHERE expires<=$1', [Date.now()])
        await client.query('INSERT INTO sessions(token_hash,user_id,expires) VALUES($1,$2,$3)', [tokenHash, id, expiresAt])
      })
    },
    async list(owner: string) {
      const result = await db.query<Row>('SELECT payload,note FROM audits WHERE owner=$1 ORDER BY started_at DESC', [owner])
      return result.rows.map(decode)
    },
    async get(owner: string, id: string) {
      const result = await db.query<Row>('SELECT payload,note FROM audits WHERE owner=$1 AND id=$2', [owner,id])
      return result.rows[0] && decode(result.rows[0])
    },
    async create(owner: string, run: Audit) {
      const result = await db.query<Row>(`
        INSERT INTO audits(owner,id,started_at,payload) VALUES($1,$2,$3,$4)
        ON CONFLICT(owner,id) DO UPDATE SET id=EXCLUDED.id RETURNING payload,note
      `, [owner, run.id, run.startedAt, run])
      return decode(result.rows[0])
    },
    async update(owner: string, id: string, note: string) {
      const result = await db.query<Row>(
        'UPDATE audits SET note=$1 WHERE owner=$2 AND id=$3 RETURNING payload,note', [note,owner,id])
      return result.rows[0] && decode(result.rows[0])
    },
    async remove(owner: string, id: string) {
      return (await db.query('DELETE FROM audits WHERE owner=$1 AND id=$2', [owner,id])).rowCount
    },
    close: () => db.end(),
  }
}
export type HistoryStore = ReturnType<typeof openHistory>
