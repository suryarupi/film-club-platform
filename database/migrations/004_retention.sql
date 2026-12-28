-- Student privacy. Personal details are erased a few days after each screening, and booking can optionally be
-- limited to a list of real roll numbers.

-- Set when a screening's personal details have been erased.
ALTER TABLE screenings ADD COLUMN erased_at timestamptz;
CREATE INDEX screenings_due_for_erasure_idx ON screenings (ends_at) WHERE erased_at IS NULL;

-- Optional list of roll numbers that may book. EMPTY means "anyone with a correctly formatted roll number".
-- It holds roll numbers only: no names, and nothing about who booked or attended what.
CREATE TABLE allowed_rolls (roll_number text PRIMARY KEY);
