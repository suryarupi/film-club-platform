-- One row per person attending (one per seat). This is what enforces "a roll number can attend a screening only once":
-- the unique index below covers the person who booked AND anyone they add for the other seats.
CREATE TABLE booking_attendees (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id   uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  screening_id uuid NOT NULL REFERENCES screenings(id),   -- denormalised so the index below can see it
  seat_id      uuid NOT NULL REFERENCES seats(id),
  roll_number  text NOT NULL,
  department   text NOT NULL,
  name         text,
  email        text,
  form_data    jsonb NOT NULL DEFAULT '{}',
  active       boolean NOT NULL DEFAULT true,
  UNIQUE (booking_id, seat_id)
);
-- A roll number can hold at most ONE active seat per screening. Cancelling sets active = false, which frees it.
CREATE UNIQUE INDEX booking_attendees_active_roll_uq ON booking_attendees (screening_id, roll_number) WHERE active;
CREATE INDEX booking_attendees_booking_idx ON booking_attendees (booking_id);

-- Bookings made before this change only recorded the person who booked: keep them as attendees on their first seat.
-- If the same roll number was (in test data) booked twice for one screening, only the earliest stays active.
INSERT INTO booking_attendees (booking_id, screening_id, seat_id, roll_number, department, name, email, form_data, active)
SELECT booking_id, screening_id, seat_id, roll_number, department, name, email, form_data,
       (status = 'ACTIVE' AND row_number() OVER (PARTITION BY screening_id, roll_number, status ORDER BY created_at) = 1)
  FROM (
    SELECT DISTINCT ON (b.id) b.id AS booking_id, b.screening_id, bs.seat_id, st.roll_number, st.department, st.name, st.email,
           b.form_data, b.status, b.created_at
      FROM bookings b
      JOIN students st ON st.id = b.student_id
      JOIN booking_seats bs ON bs.booking_id = b.id
     ORDER BY b.id, bs.id
  ) one;
