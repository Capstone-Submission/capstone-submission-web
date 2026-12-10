ALTER TABLE period_form_deadlines
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS form_fields JSONB;

UPDATE period_form_deadlines pfd
SET description = COALESCE(pfd.description, CASE fs.stage_no
        WHEN 1 THEN 'Problem formulation, problem analysis, solution selection, scenarios, and development effort.'
        WHEN 2 THEN 'Existing and proposed systems, product description, requirements analysis, use case/activity/class diagrams, and alternative solutions.'
        WHEN 3 THEN 'Software architecture, ERD and data design, interface design, and hardware and software interfaces.'
        WHEN 4 THEN 'Implementation, black-box testing, component cost analysis, and the manual or user guide.'
        WHEN 5 THEN 'Conclusion and future work, client feedback, and promotional video. The final document checklist is required.'
        WHEN 6 THEN 'Submit the configured Group Report and an Individual Report from every team member.'
        ELSE ''
    END),
    form_fields = COALESCE(pfd.form_fields, CASE fs.stage_no
        WHEN 1 THEN '[
            {"key":"team_name","label":"Team name","type":"short_text","required":true,"placeholder":"","options":[]},
            {"key":"overview","label":"Project overview","type":"long_text","required":true,"placeholder":"","options":[]},
            {"key":"summary","label":"Form notes","type":"long_text","required":false,"placeholder":"Summarize the document or project progress.","options":[]}
        ]'::jsonb
        WHEN 4 THEN '[
            {"key":"summary","label":"Form notes","type":"long_text","required":false,"placeholder":"Summarize the document or project progress.","options":[]},
            {"key":"form4_video_url","label":"Form 4 video URL","type":"url","required":false,"placeholder":"https://","options":[]},
            {"key":"youtube_url","label":"YouTube URL","type":"url","required":false,"placeholder":"https://www.youtube.com/","options":[]}
        ]'::jsonb
        WHEN 5 THEN '[
            {"key":"summary","label":"Form notes","type":"long_text","required":false,"placeholder":"Summarize the document or project progress.","options":[]},
            {"key":"github_url","label":"GitHub / Source Code URL","type":"url","required":true,"placeholder":"https://github.com/","options":[]}
        ]'::jsonb
        ELSE '[
            {"key":"summary","label":"Form notes","type":"long_text","required":false,"placeholder":"Summarize the document or project progress.","options":[]}
        ]'::jsonb
    END)
FROM form_stages fs
WHERE fs.id = pfd.stage_id;

ALTER TABLE period_form_deadlines
    ALTER COLUMN description SET DEFAULT '',
    ALTER COLUMN description SET NOT NULL,
    ALTER COLUMN form_fields SET DEFAULT '[]'::jsonb,
    ALTER COLUMN form_fields SET NOT NULL;
