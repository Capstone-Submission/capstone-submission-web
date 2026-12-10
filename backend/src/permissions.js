import { requireAuth } from './auth.js'
import { HttpError } from './errors.js'
import { idSchema, parse } from './validation.js'

export const ROLES = Object.freeze({
  STUDENT: 'student',
  STAFF: 'staff',
  SUPER_ADMIN: 'super_admin',
})

export const CAPABILITY_NAMES = Object.freeze([
  'view',
  'download_files',
  'comment',
  'edit_stage',
  'submit_stage',
  'request_change',
  'review',
  'take_down',
  'manage_deadlines',
  'reassign_advisor',
])

/**
 * What a user may do on one project. Pure function: easy to test and the single
 * place where the BRD permission matrix is written down.
 *
 * "Advisor" is not a role. It is a staff account that is assigned to the project
 * (projects.advisor_id), so every advisor check is per project.
 */
export function capabilitiesFor(user, project, membership) {
  const isAdmin = user.role === ROLES.SUPER_ADMIN
  const isStaff = user.role === ROLES.STAFF
  const isStudent = user.role === ROLES.STUDENT
  const isMember = isStudent && Boolean(membership)
  const isLeader = isMember && membership.is_leader === true
  const isAdvisor =
    isStaff &&
    project.advisor_id != null &&
    String(project.advisor_id) === String(user.id)

  return {
    view: isAdmin || isStaff || isMember,
    download_files: isAdmin || isStaff || isMember,
    comment: isAdmin || isStaff || isStudent,
    edit_stage: isMember,
    submit_stage: isLeader,
    request_change: isLeader,
    review: isAdmin || isAdvisor,
    take_down: isAdmin || isAdvisor,
    manage_deadlines: isAdmin,
    reassign_advisor: isAdmin,
  }
}

/** Loads the project and the user's membership in one query. `db` is a pool or a client. */
export async function loadProjectAccess(db, user, projectId) {
  const { rows } = await db.query(
    `SELECT p.id, p.advisor_id, p.status, p.is_published,
      EXISTS (
        SELECT 1 FROM periods pe WHERE pe.id = p.period_id AND pe.is_active
      ) AS period_is_active,
      pm.id AS member_id, pm.is_leader
    FROM projects p
    LEFT JOIN project_members pm ON pm.project_id = p.id
      AND pm.user_id = $2 AND pm.removed_at IS NULL
    WHERE p.id = $1`,
    [projectId, user.id],
  )
  const row = rows[0]
  if (!row) {
    throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
  }
  const project = {
    id: String(row.id),
    advisor_id: row.advisor_id == null ? null : String(row.advisor_id),
    status: row.status,
    is_published: row.is_published,
    period_is_active: row.period_is_active,
  }
  const membership =
    row.member_id == null
      ? null
      : { id: String(row.member_id), is_leader: row.is_leader }
  return {
    project,
    membership,
    capabilities: capabilitiesFor(user, project, membership),
  }
}

/** Allows the request only for the listed roles. Sets request.user. */
export function requireRole(pool, secret, ...roles) {
  const authenticate = requireAuth(pool, secret)
  return async (request, response, next) => {
    await authenticate(request, response, () => {})
    if (!roles.includes(request.user.role)) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Your role is not allowed to do this.',
      )
    }
    next()
  }
}

/**
 * Allows the request only if the user holds `capability` on the project named in
 * request.params[param]. Sets request.user, request.project, request.membership,
 * and request.capabilities.
 *
 * A student who is not a member gets 404 so the existence of other teams'
 * projects is not revealed. Everyone else gets 403.
 */
export function requireProjectAccess(
  pool,
  secret,
  capability,
  { param = 'projectId' } = {},
) {
  if (!CAPABILITY_NAMES.includes(capability)) {
    throw new Error(`Unknown capability: ${capability}`)
  }
  const authenticate = requireAuth(pool, secret)
  return async (request, response, next) => {
    await authenticate(request, response, () => {})
    const projectId = parse(idSchema, request.params[param])
    const access = await loadProjectAccess(pool, request.user, projectId)
    if (!access.capabilities[capability]) {
      if (request.user.role === ROLES.STUDENT && !access.membership) {
        throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
      }
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You are not allowed to do this on this project.',
      )
    }
    if (
      access.project.period_is_active === false &&
      request.user.role === ROLES.STUDENT
    ) {
      throw new HttpError(
        403,
        'ACTIVE_PERIOD_REQUIRED',
        'Your capstone project is outside the active academic period, or no active period has been selected.',
      )
    }
    if (
      access.project.period_is_active === false &&
      request.user.role === ROLES.STAFF
    ) {
      throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
    }
    request.project = access.project
    request.membership = access.membership
    request.capabilities = access.capabilities
    next()
  }
}
