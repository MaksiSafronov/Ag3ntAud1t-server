import { DatabaseSync } from 'node:sqlite'
import { connect, transaction } from '../server/database.ts'

export async function importSQLite(file: string) {
  const source = new DatabaseSync(file, { readOnly: true })
  const pool = connect()
  try {
    await transaction(pool, async client => {
      await client.query('LOCK TABLE users, sessions, audits, imports IN ACCESS EXCLUSIVE MODE')
      const check = await client.query(`
        SELECT 1 FROM imports UNION ALL SELECT 1 FROM users
        UNION ALL SELECT 1 FROM sessions UNION ALL SELECT 1 FROM audits LIMIT 1
      `)
      if (check.rowCount) throw new Error('Import requires a new, empty database')
      for (const row of source.prepare('SELECT id,email,salt,hash FROM users').iterate()) {
        await client.query('INSERT INTO users(id,email,salt,hash) VALUES($1,$2,$3,$4)',
          [row.id, row.email, row.salt, row.hash])
      }
      for (const row of source.prepare('SELECT token_hash,user_id,expires FROM sessions').iterate()) {
        await client.query('INSERT INTO sessions(token_hash,user_id,expires) VALUES($1,$2,$3)',
          [row.token_hash, row.user_id, row.expires])
      }
      for (const row of source.prepare('SELECT owner,id,started_at,payload,note FROM audits').iterate()) {
        await client.query('INSERT INTO audits(owner,id,started_at,payload,note) VALUES($1,$2,$3,$4,$5)',
          [row.owner, row.id, row.started_at, row.payload, row.note])
      }
      await client.query("INSERT INTO imports(name) VALUES('sqlite')")
    })
  } finally {
    source.close()
    await pool.end()
  }
}

if (import.meta.main) {
  if (!process.argv[2]) throw new Error('Specify the path to a consistent SQLite backup')
  await importSQLite(process.argv[2])
}
