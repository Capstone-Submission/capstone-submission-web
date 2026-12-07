import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
)

dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true })

export function configFromEnv() {
  if (!process.env.DATABASE_URL || !process.env.JWT_ACCESS_SECRET) {
    throw new Error(
      'Set DATABASE_URL and JWT_ACCESS_SECRET in the root .env file.',
    )
  }

  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0)
  if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.')
  }

  const configuredUploadDir = process.env.UPLOAD_DIR?.trim()
  const uploadDir = configuredUploadDir
    ? path.isAbsolute(configuredUploadDir)
      ? configuredUploadDir
      : path.resolve(repoRoot, configuredUploadDir)
    : path.join(repoRoot, 'uploads')

  return {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_ACCESS_SECRET,
    port: Number(process.env.PORT || 4000),
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    trustProxyHops,
    uploadDir,
    campusApiUrl: process.env.CAMPUS_API_URL,
    campusApiToken: process.env.CAMPUS_API_TOKEN,
  }
}
