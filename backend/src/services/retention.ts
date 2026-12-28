import { withTx } from '../db.js';
import { config } from '../config.js';

export interface PurgeResult { screenings: number; attendees: number; students: number }

/** Erases personal details (roll number, department, name, email, form answers) for every screening that ended more than
 *  `days` days ago. Counts stay, so attendance numbers still work. Safe to run repeatedly. */
export async function purgeStudentData(days = config.retentionDays): Promise<PurgeResult> {
  return withTx(async (c) => {
    // Only one erase at a time, even if a manual run overlaps the scheduled one.
    const lock = await c.query(`SELECT pg_try_advisory_xact_lock(727001) AS ok`);
    if (!lock.rows[0].ok) return { screenings: 0, attendees: 0, students: 0 };

    const due = await c.query(
      `UPDATE screenings SET erased_at = now() WHERE erased_at IS NULL AND ends_at < now() - make_interval(days => $1) RETURNING id`, [days]);
    const ids: string[] = due.rows.map((r) => r.id);

    let attendees = 0;
    if (ids.length) {
      // active = false also frees the roll numbers; the screening is over, so nobody can book it anymore.
      const a = await c.query(
        `UPDATE booking_attendees SET roll_number = 'ERASED', department = 'ERASED', name = NULL, email = NULL, form_data = '{}', active = false
          WHERE screening_id = ANY($1::uuid[])`, [ids]);
      attendees = a.rowCount ?? 0;
      await c.query(`UPDATE bookings SET form_data = '{}' WHERE screening_id = ANY($1::uuid[])`, [ids]);
    }

    // A student record is shared across screenings, so only erase students who have no booking left in a screening that is not yet erased.
    const st = await c.query(
      `UPDATE students st SET roll_number = 'ERASED-' || st.id::text, department = 'ERASED', name = NULL, email = NULL
        WHERE st.roll_number NOT LIKE 'ERASED-%'
          AND NOT EXISTS (SELECT 1 FROM bookings b JOIN screenings s ON s.id = b.screening_id WHERE b.student_id = st.id AND s.erased_at IS NULL)`);
    return { screenings: ids.length, attendees, students: st.rowCount ?? 0 };
  });
}
