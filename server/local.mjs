import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'
import { inTransaction } from './database.ts'

export async function localDatabase(path, legacy) {
  const sql = new PGlite(path)
  const folder = new URL('../netlify/database/migrations/', import.meta.url)
  await sql.exec(
    'CREATE TABLE IF NOT EXISTS local_migrations (migration text PRIMARY KEY)',
  )
  for (const file of (await readdir(folder))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (
      (
        await sql.query('SELECT 1 FROM local_migrations WHERE migration=$1', [
          file,
        ])
      ).rows.length
    )
      continue
    const source = await readFile(new URL(file, folder), 'utf8')
    await sql.transaction(async (tx) => {
      await tx.exec(source)
      await tx.query('INSERT INTO local_migrations VALUES ($1)', [file])
    })
  }
  // PGlite is single-connection, serialize the entire transaction.
  let last = Promise.resolve()
  const db = {
    legacy,
    transaction(run) {
      const active = last.then(() => inTransaction(sql, run))
      last = active.catch(() => {})
      return active
    },
  }
  return { sql, db }
}
