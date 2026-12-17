import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export async function testDatabase() {
  const bin = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim()
  const dir = mkdtempSync('/tmp/agentaudit-')
  const data = join(dir, 'pg')
  const ctl = join(bin, 'pg_ctl')
  let running = false
  function stop() {
    if (running) {
      execFileSync(ctl, ['-D', data, '-m', 'fast', '-w', 'stop'])
      running = false
    }
    rmSync(dir, { recursive: true, force: true })
  }
  process.once('exit', stop)
  execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'])
  // Private Unix socket inside a process-specific directory. TCP is disabled.
  execFileSync(ctl, ['-D', data, '-l', join(dir, 'pg.log'), '-o', `-h '' -k ${dir} -p 5432`, '-w', 'start'])
  running = true
  Object.assign(process.env, {
    PGHOST: dir, PGPORT: '5432', PGUSER: 'postgres', PGDATABASE: 'postgres', PGSSLMODE: 'disable',
  })
  await import('../db/init.ts')
  return dir
}
