UPDATE peer_review_questionnaires
SET is_active = FALSE
WHERE is_active = TRUE;

INSERT INTO peer_review_questionnaires (
    title,
    description,
    criteria,
    is_active,
    created_by
)
SELECT
    'Capstone Peer Review',
    'Required peer review to be completed by every group member before proceeding to the next form.',
    '[
      {
        "key": "communication",
        "label": "Do all of your capstone project members communicate actively and effectively in various capstone project professional contexts?",
        "type": "yes_no",
        "yes_label": "Yes",
        "no_label": "No, the following student did not communicate actively and effectively in various professional contexts.",
        "required": true
      },
      {
        "key": "professional_responsibility",
        "label": "Do all of your capstone project members fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles?",
        "type": "yes_no",
        "yes_label": "Yes",
        "no_label": "No, the following student did not fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles.",
        "required": true
      },
      {
        "key": "role_effectiveness",
        "label": "Do the capstone leader and/or capstone project members conduct capstone project activities effectively and efficiently according to their role?",
        "type": "yes_no",
        "yes_label": "Yes",
        "no_label": "No, the following student did not fulfil their duties in conducting capstone project activities effectively and efficiently according to their role.",
        "required": true
      }
    ]'::jsonb,
    TRUE,
    (SELECT id FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1)
WHERE NOT EXISTS (
    SELECT 1
    FROM peer_review_questionnaires
    WHERE title = 'Capstone Peer Review'
      AND criteria @> '[{"key": "communication"}]'::jsonb
);
