import { readFile, readdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createPool, transaction } from '../src/db.js'
import { configFromEnv } from '../src/config.js'

export async function migrate(pool) {
  await transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('capstone.schema.migrate'))",
    )
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    )
    const existing = await client.query("SELECT to_regclass('users') AS users")
    if (!existing.rows[0].users) {
      await client.query(
        await readFile(
          new URL('../../database/database.sql', import.meta.url),
          'utf8',
        ),
      )
    }
    const migrationsDir = new URL('../../database/migrations/', import.meta.url)
    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith('.sql'))
      .sort()
    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE name = $1',
        [file],
      )
      if (applied.rowCount) continue
      await client.query(await readFile(new URL(file, migrationsDir), 'utf8'))
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [
        file,
      ])
    }
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const pool = createPool(configFromEnv().databaseUrl)
  try {
    await migrate(pool)
    console.log('Database migrations applied.')
  } finally {
    await pool.end()
  }
}
