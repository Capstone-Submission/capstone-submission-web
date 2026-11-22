import { createPool } from './db.js'
import { configFromEnv } from './config.js'
import { createApp } from './app.js'

const config = configFromEnv()
const pool = createPool(config.databaseUrl)
await pool.query('SELECT 1')
const server = createApp({ pool, config }).listen(config.port, () => {
  console.log(`Capstone API listening on port ${config.port}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await pool.end()
    })
  })
}
