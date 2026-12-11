import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import { publicRouter } from './public.js'
import { adminRouter } from './admin.js'
import { authRouter } from './auth.js'
import { studentRouter } from './student.js'
import { advisorRouter } from './advisor.js'
import { documentsDeliveryRouter } from './documents.js'
import { commentAttachmentsDeliveryRouter } from './comment-attachments.js'
import { peerReviewAttachmentsDeliveryRouter } from './peer-review.js'
import { statementLetterDeliveryRouter } from './statement-letter.js'
import { HttpError, errorHandler } from './errors.js'

export function createApp({ pool, config, campusFetch = fetch }) {
  const app = express()
  app.disable('x-powered-by')
  if (config.trustProxyHops) app.set('trust proxy', config.trustProxyHops)
  app.use(helmet())
  app.use(cors({ origin: config.corsOrigin, credentials: true }))
  app.use(
    '/api',
    rateLimit({
      windowMs: 60000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  )
  app.use(cookieParser())
  app.use(express.json({ limit: '2mb' }))
  app.use(express.text({ type: 'text/csv', limit: '2mb' }))
  app.get('/api/health', async (request, response) => {
    await pool.query('SELECT 1')
    response.json({ data: { status: 'ok' } })
  })
  app.use('/api/auth', authRouter(pool, config.jwtSecret))
  app.use('/api/public', publicRouter(pool))
  app.use('/api/student', studentRouter({ pool, config }))
  app.use('/api/documents', documentsDeliveryRouter({ pool, config }))
  app.use(
    '/api/peer-reviews',
    peerReviewAttachmentsDeliveryRouter({ pool, config }),
  )
  app.use(
    '/api/statement-letters',
    statementLetterDeliveryRouter({ pool, config }),
  )
  app.use(
    '/api/advisor/comments',
    commentAttachmentsDeliveryRouter({ pool, config }),
  )
  app.use('/api/advisor', advisorRouter({ pool, config }))
  app.use('/api/admin', adminRouter({ pool, config, campusFetch }))
  app.use(() => {
    throw new HttpError(
      404,
      'NOT_FOUND',
      'The requested endpoint was not found.',
    )
  })
  app.use(errorHandler)
  return app
}
