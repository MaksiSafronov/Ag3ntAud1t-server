import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { importSQLite } from '../db/import.ts'
import { openHistory } from '../server/database.ts'
import { testDatabase } from './postgres.ts'

test('SQLite import preserves accounts, sessions and notes and refuses a second import', async () => {
  const file = join(await testDatabase(), 'example.sqlite')
  const source = new DatabaseSync(file)
  source.exec(`
    CREATE TABLE users(id,email,salt,hash);
    CREATE TABLE sessions(token_hash,user_id,expires);
    CREATE TABLE audits(owner,id,started_at,payload,note);
    INSERT INTO users VALUES('user','user@example.org',x'1234',x'0102');
    INSERT INTO sessions VALUES('session','user',1234567890123);
    INSERT INTO audits VALUES('user','run',1,'{"id":"run"}','Заметка');
  `)
  source.close()
  await importSQLite(file)
  const history = openHistory()
  try {
    assert.equal((await history.user('user@example.org'))?.hash.toString('hex'), '0102')
    assert.equal((await history.session('session', 0))?.expiresAt, 1234567890123)
    assert.equal((await history.get('user', 'run')).note, 'Заметка')
    await assert.rejects(importSQLite(file), /empty database/)
  } finally {
    await history.close()
  }
})
