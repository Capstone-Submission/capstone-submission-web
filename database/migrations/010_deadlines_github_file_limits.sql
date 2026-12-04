-- 010: soft/hard deadlines (1-week default hard cutoff), project GitHub URL,
-- and extensible document-limit labels support.

ALTER TABLE form_stages
    ADD COLUMN IF NOT EXISTS hard_deadline TIMESTAMPTZ;

ALTER TABLE period_form_deadlines
    ADD COLUMN IF NOT EXISTS hard_deadline TIMESTAMPTZ;

ALTER TABLE deadline_extensions
    ADD COLUMN IF NOT EXISTS new_hard_deadline TIMESTAMPTZ;

ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS github_url TEXT;
