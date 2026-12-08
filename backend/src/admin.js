import { Router } from 'express'
import { z } from 'zod'
import { requireSuperAdmin } from './auth.js'
import { transaction, audit } from './db.js'
import { usersRouter } from './users.js'
import { masterDataRouter } from './master-data.js'
import { settingsRouter } from './settings.js'
import { formStagesRouter } from './form-stages.js'
import { adminGroupsRouter } from './admin-groups.js'
import { adminPeerReviewRouter } from './peer-review.js'
import { HttpError } from './errors.js'
import {
  idSchema,
  paginationShape,
  parse,
  pageResponse,
  requireRow,
} from './validation.js'
import { adminProjectsRouter } from './admin-projects.js'

const auditQuery = z.strictObject({
  ...paginationShape,
  user_id: idSchema.optional(),
  action: z.string().trim().min(1).max(100).optional(),
})

export function adminRouter({ pool, config, campusFetch }) {
  const router = Router()
  router.use(requireSuperAdmin(pool, config.jwtSecret))
  router.get('/session', async (request, response) => {
    const user = requireRow(
      await pool.query('SELECT id, name, role FROM users WHERE id = $1', [
        request.user.id,
      ]),
    )
    response.json({ data: user })
  })
  router.get('/lookups', async (request, response) => {
    const { rows } = await pool.query(
      "SELECT id, name FROM users WHERE role = 'staff' AND is_active ORDER BY name, id",
    )
    response.json({ data: { staff: rows } })
  })
  router.use(usersRouter({ pool, config, campusFetch }))
  router.use(masterDataRouter(pool))
  router.use(settingsRouter(pool))
  router.use(formStagesRouter(pool))
  router.use(adminGroupsRouter(pool))
  router.use(adminPeerReviewRouter(pool))
  router.use(adminProjectsRouter(pool))

  router.post('/periods/:id/activate', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const period = await transaction(pool, async (client) => {
      await client.query('LOCK TABLE periods IN EXCLUSIVE MODE')
      const before = requireRow(
        await client.query(
          'SELECT id, academic_year, is_active FROM periods WHERE id = $1',
          [id],
        ),
      )
      await client.query('UPDATE periods SET is_active = FALSE WHERE is_active')
      const { rows } = await client.query(
        `UPDATE periods SET is_active = TRUE
        WHERE id = $1
        RETURNING id, academic_year, is_active`,
        [id],
      )
      await audit(
        client,
        request.user.id,
        'periods.activated',
        `periods/${id}`,
        { before, after: rows[0] },
      )
      return rows[0]
    })
    response.json({ data: period })
  })

  router.patch('/projects/:id/advisor', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { advisor_id } = parse(
      z.strictObject({ advisor_id: idSchema }),
      request.body,
    )
    const data = await transaction(pool, async (client) => {
      const before = requireRow(
        await client.query(
          'SELECT id, advisor_id FROM projects WHERE id = $1 FOR UPDATE',
          [id],
        ),
      )
      const advisor = await client.query(
        "SELECT id FROM users WHERE id = $1 AND role = 'staff' AND is_active FOR SHARE",
        [advisor_id],
      )
      if (!advisor.rows[0])
        throw new HttpError(
          400,
          'INVALID_ADVISOR',
          'Choose an active staff member as the advisor.',
        )
      const { rows } = await client.query(
        'UPDATE projects SET advisor_id = $1 WHERE id = $2 RETURNING id, advisor_id',
        [advisor_id, id],
      )
      await audit(
        client,
        request.user.id,
        'projects.advisor_reassigned',
        `projects/${id}`,
        { before: before.advisor_id, after: advisor_id },
      )
      return rows[0]
    })
    response.json({ data })
  })

  router.get('/audit-logs', async (request, response) => {
    const input = parse(auditQuery, request.query)
    const values = [input.user_id || null, input.action || null]
    const where =
      'WHERE ($1::bigint IS NULL OR al.user_id = $1) AND ($2::text IS NULL OR al.action = $2)'
    const total = await pool.query(
      `SELECT COUNT(*) FROM audit_logs al ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT al.id, al.action, al.target, al.details, al.created_at,
      CASE WHEN u.id IS NOT NULL THEN jsonb_build_object('id', u.id::text, 'name', u.name) END AS actor
      FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id ${where}
      ORDER BY al.created_at DESC, al.id DESC LIMIT $3 OFFSET $4`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  return router
}
