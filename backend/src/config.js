import dotenv from 'dotenv'

dotenv.config({ path: new URL('../../.env', import.meta.url), quiet: true })

export function configFromEnv() {
  if (!process.env.DATABASE_URL || !process.env.JWT_ACCESS_SECRET) {
    throw new Error(
      'Set DATABASE_URL and JWT_ACCESS_SECRET in the root .env file.',
    )
  }

  return {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_ACCESS_SECRET,
    port: Number(process.env.PORT || 4000),
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    campusApiUrl: process.env.CAMPUS_API_URL,
    campusApiToken: process.env.CAMPUS_API_TOKEN,
  }
}
