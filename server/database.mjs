import { HttpError } from './http.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function openHistory(path) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audits (
      owner TEXT NOT NULL,
      id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      payload TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (owner, id)
    );
    CREATE INDEX IF NOT EXISTS by_date ON audits(owner, started_at DESC);
  `)
  const list = db.prepare('SELECT payload, note FROM audits WHERE owner=? ORDER BY started_at DESC')
  const get = db.prepare('SELECT payload, note FROM audits WHERE owner=? AND id=?')
  const insert = db.prepare('INSERT INTO audits(owner,id,started_at,payload) VALUES(?,?,?,?)')
  const update = db.prepare('UPDATE audits SET note=? WHERE owner=? AND id=?')
  const remove = db.prepare('DELETE FROM audits WHERE owner=? AND id=?')
  function decode(row) {
    return row && { ...JSON.parse(row.payload), note: row.note }
  }
  return {
    user: email => db.prepare('SELECT * FROM users WHERE email=?').get(email),
    session: (token, now) => db.prepare(`
      SELECT users.id, email, expires AS expiresAt FROM sessions JOIN users ON user_id=users.id
      WHERE token_hash=? AND expires>?
    `).get(token, now),
    revoke: token => db.prepare('DELETE FROM sessions WHERE token_hash=?').run(token),
    signIn({ id, email, salt, hash, register, previous, tokenHash, expiresAt }) {
      db.exec('BEGIN IMMEDIATE')
      try {
        if (register) {
          const result = db.prepare('INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING')
            .run(id, email, salt, hash)
          if (!result.changes) throw new HttpError(409, 'Этот email уже зарегистрирован.')
          if (previous) db.prepare('UPDATE audits SET owner=? WHERE owner=?').run(id, previous)
        }
        db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash, id, expiresAt)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    list: owner => list.all(owner).map(decode),
    get: (owner, id) => decode(get.get(owner, id)),
    create(owner, run) {
      insert.run(owner, run.id, run.startedAt, JSON.stringify(run))
      return { ...run, note: '' }
    },
    update(owner, id, note) {
      update.run(note, owner, id)
      return decode(get.get(owner, id))
    },
    remove: (owner, id) => remove.run(owner, id).changes,
    close: () => db.close(),
  }
}
