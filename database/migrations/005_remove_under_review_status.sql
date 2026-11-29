-- Collapse the former advisor "under review" state into the submitted state.
UPDATE stage_submissions
SET status = 'submitted'
WHERE status = 'under_review';

UPDATE projects
SET status = 'submitted'
WHERE status = 'under_review';

UPDATE status_history
SET from_status = 'submitted'
WHERE from_status = 'under_review';

UPDATE status_history
SET to_status = 'submitted'
WHERE to_status = 'under_review';

ALTER TABLE stage_submissions
    DROP CONSTRAINT IF EXISTS stage_submissions_status_check;

ALTER TABLE stage_submissions
    ADD CONSTRAINT stage_submissions_status_check
        CHECK (status IN ('not_started', 'draft', 'submitted',
                          'revision_needed', 'resubmitted', 'approved', 'published')) NOT VALID;

ALTER TABLE projects
    DROP CONSTRAINT IF EXISTS projects_status_check;

ALTER TABLE projects
    ADD CONSTRAINT projects_status_check
        CHECK (status IN ('draft', 'submitted', 'revision_needed',
                          'resubmitted', 'approved', 'published')) NOT VALID;

-- Merge odd/even semester records into one period per academic year.
CREATE TEMP TABLE period_id_map ON COMMIT DROP AS
SELECT
    id AS old_period_id,
    MIN(id) OVER (PARTITION BY academic_year) AS canonical_id,
    academic_year,
    semester
FROM periods;

-- Keep the latest deadline for each form when semester configurations differ.
CREATE TEMP TABLE consolidated_period_deadlines ON COMMIT DROP AS
SELECT DISTINCT ON (p.academic_year, pfd.stage_id)
    p.academic_year,
    pfd.stage_id,
    pfd.deadline,
    pfd.is_active,
    pfd.late_penalty_percent,
    pfd.updated_at
FROM periods p
JOIN period_form_deadlines pfd ON pfd.period_id = p.id
ORDER BY
    p.academic_year,
    pfd.stage_id,
    pfd.deadline DESC NULLS LAST,
    pfd.updated_at DESC,
    p.semester DESC,
    p.id DESC;

UPDATE projects project
SET period_id = mapping.canonical_id
FROM period_id_map mapping
WHERE project.period_id = mapping.old_period_id
  AND mapping.old_period_id <> mapping.canonical_id;

DELETE FROM period_form_deadlines;

DELETE FROM periods period
USING period_id_map mapping
WHERE period.id = mapping.old_period_id
  AND mapping.old_period_id <> mapping.canonical_id;

DROP INDEX IF EXISTS periods_year_semester_unique;
ALTER TABLE periods DROP COLUMN semester;
CREATE UNIQUE INDEX periods_academic_year_unique ON periods (academic_year);

INSERT INTO period_form_deadlines (
    period_id, stage_id, deadline, is_active, late_penalty_percent, updated_at
)
SELECT
    period.id,
    consolidated.stage_id,
    consolidated.deadline,
    consolidated.is_active,
    consolidated.late_penalty_percent,
    consolidated.updated_at
FROM consolidated_period_deadlines consolidated
JOIN periods period ON period.academic_year = consolidated.academic_year;
