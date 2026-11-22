import pg from 'pg'

export function createPool(connectionString, options = {}) {
  return new pg.Pool({ connectionString, ...options })
}

export async function transaction(pool, work) {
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

export async function audit(client, actorId, action, target, details = {}) {
  await client.query(
    'INSERT INTO audit_logs (user_id, action, target, details) VALUES ($1, $2, $3, $4)',
    [actorId, action, target, JSON.stringify(details)],
  )
}
