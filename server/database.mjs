import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function openHistory(path) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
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
