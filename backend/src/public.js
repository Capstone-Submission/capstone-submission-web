import { Router } from 'express'
import { z } from 'zod'
import {
  idSchema,
  paginationShape,
  parse,
  pageResponse,
  requireRow,
} from './validation.js'

const categoryIds = z.preprocess((value) => {
  if (typeof value === 'string') return value.split(',')
  if (Array.isArray(value))
    return value.flatMap((item) => String(item).split(','))
  return value
}, z.array(idSchema).min(1).max(100))

const releaseYearFilter = z.preprocess(
  (value) => (value === '' ? NaN : value),
  z.coerce.number().int().min(1900).max(2100),
)

const catalogQuery = z.strictObject({
  ...paginationShape,
  keyword: z.string().trim().max(255).optional(),
  study_program_id: idSchema.optional(),
  period_id: idSchema.optional(),
  year: releaseYearFilter.optional(),
  category_id: idSchema.optional(),
  category_ids: categoryIds.optional(),
})

const releaseYearExpr =
  '(SUBSTRING(pe.academic_year, 1, 4)::int + CASE WHEN pe.semester = 2 THEN 1 ELSE 0 END)'

const publicProjectColumns = `p.id, p.title, p.overview, p.team_name, p.thumbnail_url,
  p.youtube_url, p.form4_video_url, p.created_at,
  ${releaseYearExpr} AS release_year,
  jsonb_build_object('id', pe.id::text, 'academic_year', pe.academic_year, 'semester', pe.semester, 'release_year', ${releaseYearExpr}) AS period,
  CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('id', a.id::text, 'name', a.name) END AS advisor,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name) ORDER BY c.name)
    FROM project_categories pc JOIN categories c ON c.id = pc.category_id
    WHERE pc.project_id = p.id), '[]'::jsonb) AS categories,
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'name', u.name, 'is_leader', pm.is_leader,
    'study_program', CASE WHEN sp.id IS NOT NULL THEN jsonb_build_object('id', sp.id::text, 'name', sp.name) END
    ) ORDER BY pm.is_leader DESC, u.name)
    FROM project_members pm JOIN users u ON u.id = pm.user_id
    LEFT JOIN study_programs sp ON sp.id = pm.study_program_id
    WHERE pm.project_id = p.id), '[]'::jsonb) AS members`

const publicJoins =
  'FROM projects p JOIN periods pe ON pe.id = p.period_id LEFT JOIN users a ON a.id = p.advisor_id'

export function publicRouter(pool) {
  const router = Router()

  router.get('/projects/:id/comments', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const input = parse(z.strictObject(paginationShape), request.query)
    requireRow(
      await pool.query(
        'SELECT id FROM projects WHERE id = $1 AND is_published',
        [id],
      ),
    )
    const total = await pool.query(
      'SELECT COUNT(*) FROM comments WHERE project_id = $1 AND NOT is_hidden',
      [id],
    )
    const { rows } = await pool.query(
      `SELECT c.id, c.body, u.name AS author_name
      FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.project_id = $1 AND NOT c.is_hidden ORDER BY c.id
      LIMIT $2 OFFSET $3`,
      [id, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  router.get('/projects', async (request, response) => {
    const input = parse(catalogQuery, request.query)
    const values = []
    const conditions = ['p.is_published = TRUE']
    const add = (value) => {
      values.push(value)
      return `$${values.length}`
    }

    if (input.keyword) {
      const keyword = add(`%${input.keyword.replace(/[\\%_]/g, '\\$&')}%`)
      conditions.push(
        `(p.title ILIKE ${keyword} OR p.overview ILIKE ${keyword})`,
      )
    }
    if (input.study_program_id) {
      conditions.push(
        `EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.study_program_id = ${add(input.study_program_id)})`,
      )
    }
    if (input.period_id)
      conditions.push(`p.period_id = ${add(input.period_id)}`)
    if (input.year) {
      conditions.push(`${releaseYearExpr} = ${add(input.year)}`)
    }
    const selected = [
      ...(input.category_ids || []),
      ...(input.category_id ? [input.category_id] : []),
    ]
    if (selected.length) {
      conditions.push(
        `EXISTS (SELECT 1 FROM project_categories pc WHERE pc.project_id = p.id AND pc.category_id = ANY(${add(selected)}::bigint[]))`,
      )
    }

    const where = `WHERE ${conditions.join(' AND ')}`
    const count = await pool.query(
      `SELECT COUNT(*) ${publicJoins} ${where}`,
      values,
    )
    const limit = add(input.limit)
    const offset = add((input.page - 1) * input.limit)
    const { rows } = await pool.query(
      `SELECT ${publicProjectColumns} ${publicJoins} ${where}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ${limit} OFFSET ${offset}`,
      values,
    )
    pageResponse(response, rows, count.rows[0].count, input)
  })

  router.get('/projects/:id', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const result = await pool.query(
      `SELECT ${publicProjectColumns} ${publicJoins} WHERE p.id = $1 AND p.is_published`,
      [id],
    )
    response.json({ data: requireRow(result) })
  })

  router.get('/categories', async (request, response) => {
    const { rows } = await pool.query(
      'SELECT id, name FROM categories WHERE is_active ORDER BY name, id',
    )
    response.json({ data: rows })
  })

  router.get('/study-programs', async (request, response) => {
    const { rows } = await pool.query(
      'SELECT id, name FROM study_programs ORDER BY name, id',
    )
    response.json({ data: rows })
  })

  router.get('/periods', async (request, response) => {
    const { rows } = await pool.query(
      `SELECT id, academic_year, semester,
        (SUBSTRING(academic_year, 1, 4)::int + CASE WHEN semester = 2 THEN 1 ELSE 0 END) AS release_year
      FROM periods ORDER BY academic_year DESC, semester DESC, id DESC`,
    )
    response.json({ data: rows })
  })

  return router
}
