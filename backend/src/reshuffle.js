import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import { loadProjectAccess } from './permissions.js'
import { loadStageStates } from './stage-engine.js'
import { idSchema, parse } from './validation.js'

export const createReshuffleSchema = z.strictObject({
  reason: z.string().trim().min(1).max(2000),
})

export const approveReshuffleSchema = z.strictObject({
  new_leader_id: idSchema,
  note: z.string().trim().max(2000).optional(),
})

export const rejectReshuffleSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
  })
  .optional()

export function normalizeReshufflePolicy(settingsValue = {}) {
  return {
    max_requests: Number(settingsValue?.reshuffle_max_requests ?? 1),
    max_stage_no: Number(settingsValue?.reshuffle_max_stage_no ?? 2),
  }
}

export async function loadReshufflePolicy(db) {
  const { rows } = await db.query(
    'SELECT value FROM system_settings WHERE id = 1',
  )
  return normalizeReshufflePolicy(rows[0]?.value)
}

export function resolveCurrentStageNo(stages = []) {
  const ordered = [...stages]
    .filter((stage) => stage.is_active)
    .sort((a, b) => a.stage_no - b.stage_no)
  const current = ordered.find((stage) => stage.status !== 'approved')
  return current ? Number(current.stage_no) : null
}

export function evaluateReshuffleEligibility({
  stages,
  policy,
  requests,
  memberCount,
}) {
  const approvedCount = requests.filter(
    (item) => item.status === 'approved',
  ).length
  const hasPending = requests.some((item) => item.status === 'pending')
  const currentStageNo = resolveCurrentStageNo(stages)

  let blockReason = null
  if (memberCount < 2) {
    blockReason = 'INSUFFICIENT_MEMBERS'
  } else if (hasPending) {
    blockReason = 'RESHUFFLE_PENDING'
  } else if (approvedCount >= policy.max_requests) {
    blockReason = 'RESHUFFLE_LIMIT_REACHED'
  } else if (currentStageNo === null || currentStageNo > policy.max_stage_no) {
    blockReason = 'RESHUFFLE_STAGE_CLOSED'
  }

  return {
    allowed: blockReason === null,
    block_reason: blockReason,
    current_stage_no: currentStageNo,
    max_stage_no: policy.max_stage_no,
    approved_count: approvedCount,
    max_requests: policy.max_requests,
    remaining_requests: Math.max(0, policy.max_requests - approvedCount),
    has_pending: hasPending,
  }
}

function blockMessageFor(eligibility) {
  switch (eligibility.block_reason) {
    case 'INSUFFICIENT_MEMBERS':
      return 'At least two active group members are required to request a leader reshuffle.'
    case 'RESHUFFLE_PENDING':
      return 'There is already a pending leader reshuffle request for this group.'
    case 'RESHUFFLE_LIMIT_REACHED':
      return `This group has reached the maximum of ${eligibility.max_requests} approved leader reshuffle(s).`
    case 'RESHUFFLE_STAGE_CLOSED':
      return `Leader reshuffle requests are only allowed up to Form ${eligibility.max_stage_no}.`
    default:
      return 'Leader reshuffle requests are currently unavailable.'
  }
}

const RESHUFFLE_SELECT_SQL = `
  SELECT r.id, r.project_id, r.requested_by, req.name AS requested_by_name,
    r.current_leader_id, cl.name AS current_leader_name,
    r.new_leader_id, nl.name AS new_leader_name,
    r.reason, r.status, r.reviewed_by, rev.name AS reviewed_by_name,
    r.review_note, r.reviewed_at, r.created_at
  FROM leader_reshuffle_requests r
  JOIN users req ON req.id = r.requested_by
  LEFT JOIN users cl ON cl.id = r.current_leader_id
  LEFT JOIN users nl ON nl.id = r.new_leader_id
  LEFT JOIN users rev ON rev.id = r.reviewed_by
`

export async function loadProjectReshuffleState(db, projectId, stages = null) {
  const policy = await loadReshufflePolicy(db)
  const resolvedStages = stages || (await loadStageStates(db, projectId))
  const membersRes = await db.query(
    'SELECT COUNT(*) FROM project_members WHERE project_id = $1 AND removed_at IS NULL',
    [projectId],
  )
  const { rows: requests } = await db.query(
    `${RESHUFFLE_SELECT_SQL}
    WHERE r.project_id = $1
    ORDER BY r.created_at DESC, r.id DESC`,
    [projectId],
  )
  const eligibility = evaluateReshuffleEligibility({
    stages: resolvedStages,
    policy,
    requests,
    memberCount: Number(membersRes.rows[0].count),
  })
  return { policy, eligibility, requests }
}

export async function createLeaderReshuffleRequest(
  pool,
  { projectId, actor, body },
) {
  const input = parse(createReshuffleSchema, body)

  return transaction(pool, async (client) => {
    const { capabilities } = await loadProjectAccess(client, actor, projectId)
    if (!capabilities.edit_stage) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only active members of this group can request a leader reshuffle.',
      )
    }

    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
      projectId,
    ])
    const membersRes = await client.query(
      `SELECT user_id, is_leader FROM project_members
      WHERE project_id = $1 AND removed_at IS NULL
      FOR UPDATE`,
      [projectId],
    )
    const { rows: existingRequests } = await client.query(
      `SELECT id, status FROM leader_reshuffle_requests
      WHERE project_id = $1 FOR UPDATE`,
      [projectId],
    )
    const policy = await loadReshufflePolicy(client)
    const stages = await loadStageStates(client, projectId)

    const eligibility = evaluateReshuffleEligibility({
      stages,
      policy,
      requests: existingRequests,
      memberCount: membersRes.rows.length,
    })
    if (!eligibility.allowed) {
      throw new HttpError(
        409,
        eligibility.block_reason,
        blockMessageFor(eligibility),
      )
    }

    const currentLeader = membersRes.rows.find((member) => member.is_leader)
    const { rows } = await client.query(
      `INSERT INTO leader_reshuffle_requests (
        project_id, requested_by, current_leader_id, reason, status
      ) VALUES ($1, $2, $3, $4, 'pending')
      RETURNING id`,
      [projectId, actor.id, currentLeader?.user_id || null, input.reason],
    )

    const loaded = await client.query(
      `${RESHUFFLE_SELECT_SQL} WHERE r.id = $1`,
      [rows[0].id],
    )

    await audit(
      client,
      actor.id,
      'leader_reshuffle.requested',
      `projects/${projectId}`,
      {
        reshuffle_request_id: rows[0].id,
        current_leader_id: currentLeader?.user_id || null,
        reason: input.reason,
      },
    )

    return loaded.rows[0]
  })
}

export async function decideLeaderReshuffleRequest(
  pool,
  { requestId, actor, decision, body },
) {
  const id = parse(idSchema, requestId)
  const input =
    decision === 'approved'
      ? parse(approveReshuffleSchema, body)
      : parse(rejectReshuffleSchema, body)

  return transaction(pool, async (client) => {
    const reqRes = await client.query(
      `SELECT id, project_id, current_leader_id, status
      FROM leader_reshuffle_requests WHERE id = $1 FOR UPDATE`,
      [id],
    )
    const reshuffleReq = reqRes.rows[0]
    if (!reshuffleReq) {
      throw new HttpError(
        404,
        'NOT_FOUND',
        'The leader reshuffle request was not found.',
      )
    }

    const { capabilities } = await loadProjectAccess(
      client,
      actor,
      reshuffleReq.project_id,
    )
    if (!capabilities.review) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the assigned advisor or Super Admin can decide on this reshuffle request.',
      )
    }
    if (reshuffleReq.status !== 'pending') {
      throw new HttpError(
        409,
        'ALREADY_DECIDED',
        `This leader reshuffle request has already been ${reshuffleReq.status}.`,
      )
    }

    let nextLeaderId = null
    if (decision === 'approved') {
      const membersRes = await client.query(
        `SELECT user_id, is_leader FROM project_members
        WHERE project_id = $1 AND removed_at IS NULL
        FOR UPDATE`,
        [reshuffleReq.project_id],
      )
      const targetMember = membersRes.rows.find(
        (member) => String(member.user_id) === String(input.new_leader_id),
      )
      if (!targetMember) {
        throw new HttpError(
          400,
          'INVALID_GROUP_LEADER',
          'Choose an active member of this group as the new leader.',
        )
      }
      const activeCurrentLeader = membersRes.rows.find(
        (member) => member.is_leader,
      )
      if (
        activeCurrentLeader &&
        String(activeCurrentLeader.user_id) === String(input.new_leader_id)
      ) {
        throw new HttpError(
          400,
          'SAME_LEADER',
          'Choose a different team member as the new group leader.',
        )
      }

      nextLeaderId = String(input.new_leader_id)
      await client.query(
        `UPDATE project_members
        SET is_leader = (user_id = $2)
        WHERE project_id = $1 AND removed_at IS NULL`,
        [reshuffleReq.project_id, nextLeaderId],
      )
    }

    await client.query(
      `UPDATE leader_reshuffle_requests
      SET status = $1, new_leader_id = $2, reviewed_by = $3,
          review_note = $4, reviewed_at = NOW()
      WHERE id = $5`,
      [decision, nextLeaderId, actor.id, input?.note || null, id],
    )

    const loaded = await client.query(
      `${RESHUFFLE_SELECT_SQL} WHERE r.id = $1`,
      [id],
    )

    await audit(
      client,
      actor.id,
      `leader_reshuffle.${decision}`,
      `projects/${reshuffleReq.project_id}`,
      {
        reshuffle_request_id: id,
        previous_leader_id: reshuffleReq.current_leader_id,
        new_leader_id: nextLeaderId,
        note: input?.note || null,
      },
    )

    return loaded.rows[0]
  })
}
