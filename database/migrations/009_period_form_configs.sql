-- 009: per-period form titles, configurable required documents per form,
-- and support for adding forms beyond Form 5 (such as Form 6).

DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = current_schema()
          AND rel.relname = 'form_stages'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) ILIKE '%stage_no%'
    LOOP
        EXECUTE format(
            'ALTER TABLE form_stages DROP CONSTRAINT IF EXISTS %I',
            constraint_row.conname
        );
    END LOOP;
END $$;

ALTER TABLE form_stages
    ADD CONSTRAINT form_stages_stage_no_check
        CHECK (stage_no BETWEEN 1 AND 20) NOT VALID;

DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = current_schema()
          AND rel.relname = 'peer_review_responses'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) ILIKE '%stage_no%'
    LOOP
        EXECUTE format(
            'ALTER TABLE peer_review_responses DROP CONSTRAINT IF EXISTS %I',
            constraint_row.conname
        );
    END LOOP;
END $$;

ALTER TABLE peer_review_responses
    ADD CONSTRAINT peer_review_responses_stage_no_check
        CHECK (stage_no BETWEEN 1 AND 20) NOT VALID;

ALTER TABLE period_form_deadlines
    ADD COLUMN IF NOT EXISTS name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS required_documents JSONB;

UPDATE period_form_deadlines pfd
SET name = COALESCE(pfd.name, fs.name),
    required_documents = COALESCE(
        pfd.required_documents,
        CASE
            WHEN fs.stage_no = 5 THEN '[
                "individual_report",
                "group_report",
                "defense_clearance",
                "turnitin_result",
                "validated_consultation_sheet",
                "chatgpt_zero_result",
                "ppt_defense",
                "poster",
                "installation_guide",
                "user_guide_manual"
            ]'::jsonb
            WHEN fs.stage_no = 6 THEN '["group_report", "individual_report"]'::jsonb
            ELSE '["form_pdf"]'::jsonb
        END
    )
FROM form_stages fs
WHERE fs.id = pfd.stage_id
  AND (pfd.name IS NULL OR pfd.required_documents IS NULL);
