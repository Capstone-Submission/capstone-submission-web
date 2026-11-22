ALTER TABLE users
    ADD COLUMN email VARCHAR(254),
    ADD COLUMN password_hash TEXT,
    ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX users_student_staff_id_unique ON users (student_staff_id);
CREATE UNIQUE INDEX study_programs_name_unique ON study_programs (LOWER(name));
CREATE UNIQUE INDEX categories_name_unique ON categories (LOWER(name));
CREATE UNIQUE INDEX periods_year_semester_unique ON periods (academic_year, semester);

ALTER TABLE projects
    ADD COLUMN overview TEXT NOT NULL DEFAULT '',
    ADD COLUMN team_name VARCHAR(150),
    ADD COLUMN thumbnail_url TEXT,
    ADD COLUMN youtube_url TEXT,
    ADD COLUMN form4_video_url TEXT,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE audit_logs
    ADD COLUMN details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at DESC, id DESC);
CREATE INDEX idx_projects_public ON projects (created_at DESC, id DESC) WHERE is_published;

CREATE TABLE system_settings (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id, value) VALUES (1, '{
  "total_project_mb": 300,
  "document_limits": {
    "individual_report": {"extensions": ["pdf"], "max_mb": 20},
    "group_report": {"extensions": ["pdf"], "max_mb": 30},
    "defense_clearance": {"extensions": ["pdf", "jpg", "png"], "max_mb": 5},
    "turnitin_result": {"extensions": ["pdf"], "max_mb": 10},
    "validated_consultation_sheet": {"extensions": ["pdf", "jpg", "png"], "max_mb": 10},
    "chatgpt_zero_result": {"extensions": ["pdf", "png"], "max_mb": 10},
    "ppt_defense": {"extensions": ["pptx", "pdf"], "max_mb": 50},
    "poster": {"extensions": ["pdf", "png", "jpg"], "max_mb": 20},
    "installation_guide": {"extensions": ["pdf"], "max_mb": 20},
    "user_guide_manual": {"extensions": ["pdf"], "max_mb": 20}
  }
}');
