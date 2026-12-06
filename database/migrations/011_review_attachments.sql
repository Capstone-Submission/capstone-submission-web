ALTER TABLE comments
    ADD COLUMN IF NOT EXISTS status_history_id BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_comments_status_history'
          AND conrelid = 'comments'::regclass
    ) THEN
        ALTER TABLE comments
            ADD CONSTRAINT fk_comments_status_history
            FOREIGN KEY (status_history_id) REFERENCES status_history(id);
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_comments_status_history_id
    ON comments (status_history_id) WHERE status_history_id IS NOT NULL;
