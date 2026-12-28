import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.TICKET_HMAC_SECRET ??= 'test-secret-test-secret-test-secret-123';
process.env.ROLL_NUMBER_PATTERN = '^[0-9]{3}[A-Z]{2}[0-9]{3}$'; // e.g. 160AB123: stands in for a college's real format
process.env.ROLL_NUMBER_HELP = 'Use the format 160AB123.';
if (!/test/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL must contain "test" (schema is wiped).');

const { pool } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { purgeStudentData } = await import('../src/services/retention.js');
const migDir = new URL('../../database/migrations/', import.meta.url);
const migrations = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, migDir), 'utf8'));
let app: Awaited<ReturnType<typeof buildApp>>;
let venue: string, seatIds: string[];

const makeScreening = async (film: string, endedDaysAgo?: number) => {
  const id = (await pool.query(
    `INSERT INTO screenings (film_name,venue_id,starts_at,ends_at,booking_opens_at,booking_closes_at,allowed_booking_sizes,status,cancellations_enabled)
     VALUES ($2,$1, now()+interval '2 days', now()+interval '2 days 3 hours', now()-interval '1 hour', now()+interval '1 day','{1,2}','SCHEDULED',true) RETURNING id`, [venue, film])).rows[0].id as string;
  return id;
};
// Moves a screening into the past once its bookings exist, as if it had already happened.
const makePast = (id: string, daysAgo: number) => pool.query(
  `UPDATE screenings SET starts_at = now() - make_interval(days => $2) - interval '3 hours', ends_at = now() - make_interval(days => $2),
     booking_opens_at = now() - make_interval(days => $2 + 2), booking_closes_at = now() - make_interval(days => $2) - interval '4 hours' WHERE id = $1`, [id, daysAgo]);
const book = (screeningId: string, seat: number, roll: string, companions: object[] = [], extra: number[] = []) =>
  app.inject({ method: 'POST', url: '/api/bookings', headers: { 'idempotency-key': randomUUID() }, payload: {
    screeningId, seatIds: [seat, ...extra].map((i) => seatIds[i]), student: { rollNumber: roll, department: 'CSE', name: 'Name ' + roll }, companions } });

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  for (const m of migrations) await pool.query(m);
  app = await buildApp({ logger: false, rateLimits: false });
});
beforeEach(async () => {
  await pool.query('TRUNCATE venues, students, admins, audit_log, allowed_rolls CASCADE');
  venue = (await pool.query(`INSERT INTO venues (name) VALUES ('Hall') RETURNING id`)).rows[0].id;
  for (let c = 0; c < 8; c++) await pool.query(`INSERT INTO seats (venue_id,row_label,seat_label,grid_x,grid_y) VALUES ($1,'A',$2,$3,0)`, [venue, `A${c + 1}`, c]);
  seatIds = (await pool.query(`SELECT id FROM seats ORDER BY seat_label`)).rows.map((r) => r.id);
});
afterAll(async () => { await app.close(); await pool.end(); });

describe('roll number format and list', () => {
  it('shares the college format with the website', async () => {
    const cfg = (await app.inject('/api/config')).json();
    expect(cfg).toEqual({ rollNumberPattern: '^[0-9]{3}[A-Z]{2}[0-9]{3}$', rollNumberHelp: 'Use the format 160AB123.', rollListActive: false });
  });

  it('rejects a roll number in the wrong format and accepts one in the right format (any letter case)', async () => {
    const sc = await makeScreening('F');
    expect((await book(sc, 0, 'ABC123')).statusCode).toBe(400);
    expect((await book(sc, 0, '160ab123')).statusCode).toBe(201);
  });

  it('with a list uploaded, only listed roll numbers can book, companions included, and nothing is half-saved', async () => {
    const sc = await makeScreening('F');
    await pool.query(`INSERT INTO allowed_rolls VALUES ('160AB001'), ('160AB002')`);
    expect((await app.inject('/api/config')).json().rollListActive).toBe(true);

    const notListed = await book(sc, 0, '160AB003');
    expect(notListed.statusCode).toBe(400);
    expect(notListed.json().error).toMatchObject({ code: 'ROLL_NOT_ELIGIBLE' });
    expect(notListed.json().error.message).toContain('160AB003');

    const withGuest = await book(sc, 0, '160AB001', [{ rollNumber: '160AB009', department: 'IT' }], [1]);
    expect(withGuest.json().error.code).toBe('ROLL_NOT_ELIGIBLE');
    expect((await pool.query(`SELECT count(*)::int n FROM bookings`)).rows[0].n).toBe(0);

    expect((await book(sc, 0, '160AB001', [{ rollNumber: '160AB002', department: 'IT' }], [1])).statusCode).toBe(201);
  });
});

describe('erasing student details after a screening', () => {
  it('erases a screening that ended long enough ago, and only that one', async () => {
    const old = await makeScreening('Old'), recent = await makeScreening('Recent');
    const a = (await book(old, 0, '160AB001', [{ rollNumber: '160AB002', department: 'IT' }], [1])).json();
    const b = (await book(recent, 2, '160AB003')).json();
    await makePast(old, 5);   // ended 5 days ago: erased (limit 3)
    await makePast(recent, 1); // ended yesterday: kept

    const r = await purgeStudentData(3);
    expect(r).toMatchObject({ screenings: 1, attendees: 2, students: 1 });

    const oldView = (await app.inject(`/api/tickets/${a.ticketToken}`)).json();
    expect(oldView.detailsErased).toBe(true);
    expect(oldView.attendees.map((x: any) => x.rollNumber)).toEqual(['ERASED', 'ERASED']);
    expect(oldView.attendees.map((x: any) => x.name)).toEqual([null, null]);
    expect(oldView.seats).toEqual(['A1', 'A2']); // the booking itself stays, for the counts

    const recentView = (await app.inject(`/api/tickets/${b.ticketToken}`)).json();
    expect(recentView).toMatchObject({ detailsErased: false, rollNumber: '160AB003' });
    expect((await pool.query(`SELECT count(*)::int n FROM students WHERE roll_number ~ '^[0-9]'`)).rows[0].n).toBe(1);
    expect((await pool.query(`SELECT count(*)::int n FROM bookings WHERE screening_id = $1 AND form_data = '{}'`, [old])).rows[0].n).toBe(1);
  });

  it('is safe to run again and finds nothing more to do', async () => {
    const sc = await makeScreening('Old');
    await book(sc, 0, '160AB001');
    await makePast(sc, 5);
    expect((await purgeStudentData(3)).screenings).toBe(1);
    expect(await purgeStudentData(3)).toEqual({ screenings: 0, attendees: 0, students: 0 });
  });

  it('keeps the details of a student who still has an upcoming booking, but erases the old screening', async () => {
    const old = await makeScreening('Old'), next = await makeScreening('Next');
    await book(old, 0, '160AB001');
    await book(next, 1, '160AB001');
    await makePast(old, 5);
    const r = await purgeStudentData(3);
    expect(r).toMatchObject({ screenings: 1, attendees: 1, students: 0 });
    const left = await pool.query(`SELECT roll_number FROM booking_attendees WHERE screening_id = $1`, [next]);
    expect(left.rows).toEqual([{ roll_number: '160AB001' }]);
    expect((await pool.query(`SELECT roll_number FROM students`)).rows).toEqual([{ roll_number: '160AB001' }]);
  });

  it('lets an erased roll number book a new screening again', async () => {
    const old = await makeScreening('Old'), next = await makeScreening('Next');
    await book(old, 0, '160AB001');
    await makePast(old, 5);
    await purgeStudentData(3);
    expect((await book(next, 0, '160AB001')).statusCode).toBe(201);
  });
});
