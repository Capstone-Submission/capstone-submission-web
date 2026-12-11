-- 016: optional file/image attachment metadata for peer review responses.

ALTER TABLE peer_review_responses
    ADD COLUMN IF NOT EXISTS attachment_path TEXT,
    ADD COLUMN IF NOT EXISTS attachment_original_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS attachment_mime_type VARCHAR(120),
    ADD COLUMN IF NOT EXISTS attachment_size_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS attachment_sha256 CHAR(64);

ALTER TABLE peer_review_responses
    ADD CONSTRAINT peer_review_attachment_size_check
    CHECK (attachment_size_bytes IS NULL OR attachment_size_bytes > 0)
    NOT VALID;

CREATE INDEX IF NOT EXISTS idx_peer_review_responses_attachment
    ON peer_review_responses (id) WHERE attachment_path IS NOT NULL;
