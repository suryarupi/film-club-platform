import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

process.env.TICKET_HMAC_SECRET ??= 'test-secret-test-secret-test-secret-123';
if (!/test/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL must contain "test" (schema is wiped).');

const { pool } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const migDir = new URL('../../database/migrations/', import.meta.url);
const migrations = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, migDir), 'utf8'));
let app: Awaited<ReturnType<typeof buildApp>>;
let screening: string, seatIds: string[];

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  for (const m of migrations) await pool.query(m);
  app = await buildApp({ logger: false, rateLimits: false });
});
beforeEach(async () => {
  await pool.query('TRUNCATE venues, students, admins, audit_log CASCADE');
  const venue = (await pool.query(`INSERT INTO venues (name) VALUES ('Hall') RETURNING id`)).rows[0]!.id;
  for (let c = 0; c < 8; c++)
    await pool.query(`INSERT INTO seats (venue_id,row_label,seat_label,grid_x,grid_y) VALUES ($1,'A',$2,$3,0)`, [venue, `A${c + 1}`, c]);
  screening = (await pool.query(
    `INSERT INTO screenings (film_name,venue_id,starts_at,ends_at,booking_opens_at,booking_closes_at,allowed_booking_sizes,status,cancellations_enabled)
     VALUES ('Film',$1, now()+interval '2 days', now()+interval '2 days 3 hours', now()-interval '1 hour', now()+interval '1 day','{1,2,3}','SCHEDULED',true) RETURNING id`, [venue])).rows[0]!.id;
  seatIds = (await pool.query(`SELECT id FROM seats WHERE venue_id=$1 ORDER BY seat_label`, [venue])).rows.map((r) => r.id);
});
afterAll(async () => { await app.close(); await pool.end(); });

const P = (roll: string, extra: object = {}) => ({ rollNumber: roll, department: 'CSE', ...extra });
const book = (seats: number[], roll: string, companions: object[] = [], key = randomUUID()) =>
  app.inject({ method: 'POST', url: '/api/bookings', headers: { 'idempotency-key': key },
    payload: { screeningId: screening, seatIds: seats.map((i) => seatIds[i]), student: P(roll), companions } });

describe('one booking per roll number per screening', () => {
  it('a roll number cannot book twice', async () => {
    expect((await book([0], 'r100')).statusCode).toBe(201);
    const again = await book([1], 'R100');
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ROLL_ALREADY_BOOKED');
    expect(again.json().error.message).toContain('R100');
  });

  it('a person added for an extra seat also uses up their roll number', async () => {
    expect((await book([0, 1], 'ROLL1', [P('ROLL2')])).statusCode).toBe(201);
    expect((await book([2], 'ROLL2')).json().error.code).toBe('ROLL_ALREADY_BOOKED');
    expect((await book([2, 3], 'ROLL3', [P('ROLL1')])).json().error.code).toBe('ROLL_ALREADY_BOOKED');
    const taken = (await pool.query(`SELECT count(*)::int n FROM booking_seats WHERE active`)).rows[0].n;
    expect(taken).toBe(2); // the failed attempts left nothing behind
  });

  it('a different screening is unaffected', async () => {
    await book([0], 'ROLL1');
    const other = (await pool.query(
      `INSERT INTO screenings (film_name,venue_id,starts_at,ends_at,booking_opens_at,booking_closes_at,status)
       SELECT 'Other', venue_id, starts_at, ends_at, booking_opens_at, booking_closes_at, 'SCHEDULED' FROM screenings WHERE id=$1 RETURNING id`, [screening])).rows[0].id;
    const r = await app.inject({ method: 'POST', url: '/api/bookings', headers: { 'idempotency-key': randomUUID() },
      payload: { screeningId: other, seatIds: [seatIds[0]], student: P('ROLL1') } });
    expect(r.statusCode).toBe(201);
  });

  it('cancelling frees every roll number in the booking', async () => {
    const b = (await book([0, 1], 'ROLL1', [P('ROLL2')])).json();
    expect((await app.inject({ method: 'POST', url: '/api/tickets/cancel', payload: { token: b.ticketToken } })).statusCode).toBe(200);
    expect((await book([2], 'ROLL1')).statusCode).toBe(201);
    expect((await book([3], 'ROLL2')).statusCode).toBe(201);
  });

  it('simultaneous bookings by one roll number: exactly one wins', async () => {
    const res = await Promise.all(Array.from({ length: 12 }, (_, i) => book([i % 8], 'RACE1')));
    const codes = res.map((r) => (r.statusCode === 201 ? 'OK' : r.json().error.code));
    expect(codes.filter((c) => c === 'OK')).toHaveLength(1);
    expect(codes.filter((c) => c !== 'OK' && c !== 'ROLL_ALREADY_BOOKED' && c !== 'SEAT_TAKEN')).toEqual([]);
    expect((await pool.query(`SELECT count(*)::int n FROM booking_attendees WHERE active`)).rows[0].n).toBe(1);
  });
});

describe('one person per seat', () => {
  it('needs details for every seat', async () => {
    const few = await book([0, 1], 'ROLL1', []);
    expect(few.statusCode).toBe(400);
    expect(few.json().error.code).toBe('ATTENDEES_MISMATCH');
    expect((await book([0], 'ROLL1', [P('ROLL2')])).json().error.code).toBe('ATTENDEES_MISMATCH');
  });

  it('rejects the same roll number twice in one booking', async () => {
    const r = await book([0, 1], 'ROLL1', [P('roll1')]);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('DUPLICATE_ROLL');
  });

  it('the ticket lists every person with their seat', async () => {
    const b = (await book([1, 0, 2], 'ROLL1', [P('ROLL2', { name: 'Asha' }), P('ROLL3')])).json();
    const t = (await app.inject(`/api/tickets/${b.ticketToken}`)).json();
    expect(t.attendees).toEqual([
      { seat: 'A1', rollNumber: 'ROLL2', name: 'Asha' }, // the 2nd person was given seatIds[1] = A1
      { seat: 'A2', rollNumber: 'ROLL1', name: null },
      { seat: 'A3', rollNumber: 'ROLL3', name: null },
    ]);
    expect(t.rollNumber).toBe('ROLL1');
  });
});
