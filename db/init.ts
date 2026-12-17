import { readFile } from 'node:fs/promises'
import { connect } from '../server/database.ts'

const db = connect()
try {
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
} finally {
  await db.end()
}
