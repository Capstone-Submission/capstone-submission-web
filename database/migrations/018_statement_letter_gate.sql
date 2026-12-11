-- 018: admin-configurable statement letter gate.
-- Students may only work on forms up to this number until their statement
-- letter is approved. 0 blocks every form; 20 effectively disables the gate.
UPDATE system_settings
SET value = jsonb_set(value, '{statement_letter_max_stage_no}', '2'::jsonb, true),
    updated_at = NOW()
WHERE id = 1
  AND NOT (value ? 'statement_letter_max_stage_no');
