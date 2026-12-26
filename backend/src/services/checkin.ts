import { pool, withTx } from '../db.js';
import { verifyToken } from './qr.js';

export interface Attendee { seat: string; rollNumber: string; name: string | null }
export interface TicketInfo { ticketId: string; reference: string; film: string; startsAt: Date; venue: string; seats: string[]; attendees: Attendee[] }
type FailReason = 'INVALID_SIGNATURE' | 'NOT_FOUND' | 'WRONG_SCREENING' | 'CANCELLED' | 'SCREENING_CANCELLED' | 'ALREADY_USED';
export type ScanResult =
  | ({ ok: true; student: { rollNumber: string; name: string | null }; checkedInAt: Date | null } & TicketInfo)
  | { ok: false; reason: FailReason; firstScannedAt?: Date; ticket?: TicketInfo };

const DETAILS = `
  SELECT t.id, t.status, t.checked_in_at, b.screening_id, b.reference, s.status AS screening_status, s.film_name, s.starts_at,
         v.name AS venue_name, st.roll_number, st.name,
         (SELECT array_agg(se.seat_label ORDER BY se.seat_label) FROM booking_seats bs JOIN seats se ON se.id = bs.seat_id WHERE bs.booking_id = b.id) AS seats,
         COALESCE((SELECT json_agg(json_build_object('seat', se.seat_label, 'rollNumber', ba.roll_number, 'name', ba.name) ORDER BY se.seat_label)
                     FROM booking_attendees ba JOIN seats se ON se.id = ba.seat_id WHERE ba.booking_id = b.id), '[]'::json) AS attendees
    FROM tickets t JOIN bookings b ON b.id = t.booking_id JOIN screenings s ON s.id = b.screening_id
    JOIN venues v ON v.id = s.venue_id JOIN students st ON st.id = b.student_id`;

const info = (t: any): TicketInfo => ({
  ticketId: t.id, reference: t.reference, film: t.film_name, startsAt: t.starts_at, venue: t.venue_name, seats: t.seats, attendees: t.attendees,
});

/** Explains why a ticket was refused. screeningId is optional: only compared when staff chose a screening. */
async function diagnose(ticketId: string, screeningId?: string): Promise<ScanResult> {
  const { rows: [t] } = await pool.query(`${DETAILS} WHERE t.id = $1`, [ticketId]);
  if (!t) return { ok: false, reason: 'NOT_FOUND' };
  const ticket = info(t);
  if (screeningId && t.screening_id !== screeningId) return { ok: false, reason: 'WRONG_SCREENING', ticket };
  if (t.screening_status === 'CANCELLED') return { ok: false, reason: 'SCREENING_CANCELLED', ticket };
  if (t.status === 'CANCELLED') return { ok: false, reason: 'CANCELLED', ticket };
  if (t.status === 'USED') return { ok: false, reason: 'ALREADY_USED', firstScannedAt: t.checked_in_at, ticket };
  return { ok: false, reason: 'NOT_FOUND' };
}

/** Read-only preview shown before "Mark Entry". Never changes anything. */
export async function peekTicket(token: string, screeningId?: string): Promise<ScanResult> {
  const id = verifyToken(token);
  if (!id) return { ok: false, reason: 'INVALID_SIGNATURE' };
  const { rows: [t] } = await pool.query(
    `${DETAILS} WHERE t.id = $1 AND t.status = 'VALID' AND ($2::uuid IS NULL OR b.screening_id = $2) AND s.status <> 'CANCELLED'`,
    [id, screeningId ?? null]);
  if (!t) return diagnose(id, screeningId);
  return { ok: true, ...info(t), student: { rollNumber: t.roll_number, name: t.name }, checkedInAt: null };
}

/** Atomic check-in. The single conditional UPDATE is the lock: of N simultaneous scans, exactly one
 *  matches `status = 'VALID'`; the rest see 0 rows and get ALREADY_USED. */
export async function checkIn(token: string, screeningId: string | undefined, staffId: string): Promise<ScanResult> {
  const id = verifyToken(token);
  if (!id) return { ok: false, reason: 'INVALID_SIGNATURE' };
  const won = await withTx(async (c) => {
    const u = await c.query(
      `UPDATE tickets t SET status='USED', checked_in_at=now(), checked_in_by=$3
         FROM bookings b JOIN screenings s ON s.id = b.screening_id
        WHERE t.id=$1 AND t.status='VALID' AND b.id=t.booking_id AND ($2::uuid IS NULL OR b.screening_id=$2) AND s.status <> 'CANCELLED'
        RETURNING t.checked_in_at`, [id, screeningId ?? null, staffId]);
    if (u.rowCount !== 1) return null;
    await c.query(`INSERT INTO check_ins (ticket_id, scanned_by) VALUES ($1,$2)`, [id, staffId]);
    return u.rows[0].checked_in_at as Date;
  });
  if (!won) return diagnose(id, screeningId);
  const { rows: [t] } = await pool.query(`${DETAILS} WHERE t.id = $1`, [id]);
  return { ok: true, ...info(t), student: { rollNumber: t.roll_number, name: t.name }, checkedInAt: won };
}
