import jwt from 'jsonwebtoken'
import { createPool } from '../src/db.js'
import { configFromEnv } from '../src/config.js'

if (process.env.NODE_ENV === 'production')
  throw new Error('The development token command is unavailable in production.')
const identifier = process.argv[2] || 'DUMMY-ADMIN'
if (!identifier.startsWith('DUMMY-'))
  throw new Error('Choose an account created by the development seed.')

const config = configFromEnv()
const pool = createPool(config.databaseUrl)
try {
  const { rows } = await pool.query(
    'SELECT id FROM users WHERE student_staff_id = $1 AND is_active',
    [identifier],
  )
  if (!rows[0])
    throw new Error(
      'Run npm run db:seed first, then choose an active dummy account.',
    )
  console.log(
    jwt.sign({}, config.jwtSecret, {
      subject: rows[0].id,
      algorithm: 'HS256',
      expiresIn: '15m',
    }),
  )
} finally {
  await pool.end()
}
