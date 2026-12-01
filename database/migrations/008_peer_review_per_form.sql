ALTER TABLE peer_review_responses
    ADD COLUMN stage_no SMALLINT NOT NULL DEFAULT 1
        CHECK (stage_no BETWEEN 1 AND 5);

ALTER TABLE peer_review_responses
    DROP CONSTRAINT peer_review_unique_pair;

ALTER TABLE peer_review_responses
    ADD CONSTRAINT peer_review_unique_stage_pair
        UNIQUE (questionnaire_id, project_id, stage_no, reviewer_id, reviewed_user_id);

DROP INDEX IF EXISTS idx_peer_review_responses_project;
CREATE INDEX idx_peer_review_responses_project
    ON peer_review_responses (project_id, questionnaire_id, stage_no);
