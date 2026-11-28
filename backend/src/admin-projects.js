import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import {
  idSchema,
  paginationShape,
  parse,
  pageResponse,
  requireRow,
} from './validation.js'

const statuses = z.enum([
  'draft',
  'submitted',
  'under_review',
  'revision_needed',
  'resubmitted',
  'approved',
  'published',
])
const projectQuery = z.strictObject({
  ...paginationShape,
  keyword: z.string().trim().max(255).optional(),
  status: statuses.optional(),
})
const reasonSchema = z.string().trim().min(1).max(2000)

export function adminProjectsRouter(pool) {
  const router = Router()

  router.get('/projects', async (request, response) => {
    const input = parse(projectQuery, request.query)
    const keyword = `%${(input.keyword || '').replace(/[\\%_]/g, '\\$&')}%`
    const values = [input.status || null, keyword]
    const where = `WHERE ($1::text IS NULL OR p.status = $1)
      AND (p.title ILIKE $2 OR p.team_name ILIKE $2)`
    const total = await pool.query(
      `SELECT COUNT(*) FROM projects p ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT p.id, p.title, p.team_name, p.status, p.is_published,
      jsonb_build_object('academic_year', pe.academic_year, 'semester', pe.semester) AS period,
      CASE WHEN u.id IS NOT NULL THEN jsonb_build_object('id', u.id::text, 'name', u.name, 'is_active', u.is_active) END AS advisor
      FROM projects p JOIN periods pe ON pe.id = p.period_id LEFT JOIN users u ON u.id = p.advisor_id
      ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT $3 OFFSET $4`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  async function changeStatus(request, response) {
    const id = parse(idSchema, request.params.id)
    const unpublish =
      request.route.path.endsWith('/unpublish') ||
      request.route.path.endsWith('/take-down')
    const input = parse(
      unpublish
        ? z.strictObject({ reason: reasonSchema })
        : z.strictObject({ status: statuses, reason: reasonSchema }),
      request.body,
    )
    const status = unpublish
      ? 'approved'
      : input.status === 'approved'
        ? 'published'
        : input.status
    const published = !unpublish && status === 'published'
    const data = await transaction(pool, async (client) => {
      const before = requireRow(
        await client.query(
          'SELECT id, status, is_published FROM projects WHERE id = $1 FOR UPDATE',
          [id],
        ),
      )
      const { rows } = await client.query(
        'UPDATE projects SET status = $1, is_published = $2 WHERE id = $3 RETURNING id, status, is_published',
        [status, published, id],
      )
      const stage = await client.query(
        `SELECT ss.id, ss.status FROM stage_submissions ss
        JOIN form_stages fs ON fs.id = ss.stage_id WHERE ss.project_id = $1
        ORDER BY fs.stage_no DESC, ss.id DESC LIMIT 1 FOR UPDATE OF ss`,
        [id],
      )
      if (stage.rows[0]) {
        await client.query(
          'UPDATE stage_submissions SET status = $1 WHERE id = $2',
          [status, stage.rows[0].id],
        )
        await client.query(
          `INSERT INTO status_history (stage_submission_id, from_status, to_status, changed_by, note)
          VALUES ($1, $2, $3, $4, $5)`,
          [
            stage.rows[0].id,
            stage.rows[0].status,
            status,
            request.user.id,
            input.reason,
          ],
        )
      }
      await audit(
        client,
        request.user.id,
        'projects.status_overridden',
        `projects/${id}`,
        { before, after: rows[0], reason: input.reason },
      )
      return rows[0]
    })
    response.json({ data })
  }
  router.patch('/projects/:id/status', changeStatus)
  router.post('/projects/:id/unpublish', changeStatus)
  router.post('/projects/:id/take-down', changeStatus)

  router.get('/projects/:id/history', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    requireRow(await pool.query('SELECT id FROM projects WHERE id = $1', [id]))
    const { rows } = await pool.query(
      `SELECT a.id, a.action, a.details, a.created_at, u.name AS actor_name
      FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.target = $1 AND a.action IN ('projects.status_overridden', 'projects.advisor_reassigned')
      ORDER BY a.created_at DESC, a.id DESC`,
      [`projects/${id}`],
    )
    response.json({ data: rows })
  })

  router.get('/comments', async (request, response) => {
    const input = parse(
      z.strictObject({
        ...paginationShape,
        is_hidden: z.enum(['true', 'false']).optional(),
      }),
      request.query,
    )
    const values = [input.is_hidden ?? null]
    const where = 'WHERE ($1::boolean IS NULL OR c.is_hidden = $1)'
    const total = await pool.query(
      `SELECT COUNT(*) FROM comments c ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT c.id, c.body, c.is_hidden, u.name AS author_name, p.title AS project_title
      FROM comments c JOIN users u ON u.id = c.user_id JOIN projects p ON p.id = c.project_id ${where}
      ORDER BY c.id DESC LIMIT $2 OFFSET $3`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  router.patch('/comments/:id', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { is_hidden } = parse(
      z.strictObject({ is_hidden: z.boolean() }),
      request.body,
    )
    const data = await transaction(pool, async (client) => {
      const before = requireRow(
        await client.query(
          'SELECT id, is_hidden FROM comments WHERE id = $1 FOR UPDATE',
          [id],
        ),
      )
      const result = await client.query(
        'UPDATE comments SET is_hidden = $1 WHERE id = $2 RETURNING id, is_hidden',
        [is_hidden, id],
      )
      await audit(
        client,
        request.user.id,
        'comments.visibility_changed',
        `comments/${id}`,
        { before: before.is_hidden, after: is_hidden },
      )
      return result.rows[0]
    })
    response.json({ data })
  })

  return router
}
