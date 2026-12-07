ALTER TABLE project_members
    ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_members_active_project_user
    ON project_members(project_id, user_id)
    WHERE removed_at IS NULL;
