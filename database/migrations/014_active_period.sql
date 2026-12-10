ALTER TABLE periods
    ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX periods_single_active_idx
    ON periods (is_active)
    WHERE is_active = TRUE;
