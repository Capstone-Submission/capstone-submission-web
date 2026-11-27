-- 002: stage engine (5 sequential forms), deadlines, late penalty, and file metadata.
-- Safe to run on a fresh database or on one that already contains data:
-- new CHECK constraints are added as NOT VALID, so they apply to new and updated rows
-- without failing on legacy rows. Run VALIDATE CONSTRAINT after cleaning legacy data.

-- documents: group-level files (group report, poster, forms 1-4) have no member.
ALTER TABLE documents ALTER COLUMN member_id DROP NOT NULL;

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS original_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS size_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS mime_type VARCHAR(100),
    ADD COLUMN IF NOT EXISTS sha256 CHAR(64),
    ADD COLUMN IF NOT EXISTS scan_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS uploaded_by BIGINT REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE documents
    ADD CONSTRAINT documents_scan_status_check
        CHECK (scan_status IN ('pending', 'clean', 'infected')) NOT VALID,
    ADD CONSTRAINT documents_status_check
        CHECK (status IN ('active', 'archived', 'pending')) NOT VALID,
    ADD CONSTRAINT documents_size_check
        CHECK (size_bytes IS NULL OR size_bytes >= 0) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_documents_submission
    ON documents (stage_submission_id, doc_type, status);

-- form_stages: one row per form number, configurable penalty (default 5%).
CREATE UNIQUE INDEX IF NOT EXISTS form_stages_stage_no_unique ON form_stages (stage_no);

ALTER TABLE form_stages
    ADD COLUMN IF NOT EXISTS late_penalty_percent NUMERIC(5, 2) NOT NULL DEFAULT 5;

ALTER TABLE form_stages
    ADD CONSTRAINT form_stages_penalty_check
        CHECK (late_penalty_percent >= 0 AND late_penalty_percent <= 100) NOT VALID;

-- stage_submissions: one per (project, form), review fields, deadline snapshot, penalty.
CREATE UNIQUE INDEX IF NOT EXISTS stage_submissions_project_stage_unique
    ON stage_submissions (project_id, stage_id);

ALTER TABLE stage_submissions
    ADD COLUMN IF NOT EXISTS reviewed_by BIGINT REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_late BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS penalty_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 'resubmitted' and 'published' are kept because the admin status override still writes them.
ALTER TABLE stage_submissions
    ADD CONSTRAINT stage_submissions_status_check
        CHECK (status IN ('not_started', 'draft', 'submitted', 'under_review',
                          'revision_needed', 'resubmitted', 'approved', 'published')) NOT VALID,
    ADD CONSTRAINT stage_submissions_penalty_check
        CHECK (penalty_percent >= 0 AND penalty_percent <= 100) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_stage_submissions_project ON stage_submissions (project_id);

-- deadline_extensions: history per (project, form).
ALTER TABLE deadline_extensions
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_deadline_extensions_lookup
    ON deadline_extensions (project_id, stage_id, created_at DESC);

-- status_history: when each change happened.
ALTER TABLE status_history
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_status_history_submission
    ON status_history (stage_submission_id, created_at DESC);

-- projects: restrict status to the known values.
ALTER TABLE projects
    ADD CONSTRAINT projects_status_check
        CHECK (status IN ('draft', 'submitted', 'under_review', 'revision_needed',
                          'resubmitted', 'approved', 'published')) NOT VALID;
