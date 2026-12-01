-- Consolidate periods for databases that recorded migration 005 before this
-- conversion was added to it.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'periods'
          AND column_name = 'semester'
    ) THEN
        CREATE TEMP TABLE period_id_map ON COMMIT DROP AS
        SELECT
            id AS old_period_id,
            MIN(id) OVER (PARTITION BY academic_year) AS canonical_id,
            academic_year,
            semester
        FROM periods;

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
        CREATE UNIQUE INDEX IF NOT EXISTS periods_academic_year_unique
            ON periods (academic_year);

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
    END IF;
END $$;
