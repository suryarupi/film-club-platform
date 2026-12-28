import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.TICKET_HMAC_SECRET ??= 'test-secret-test-secret-test-secret-123';
process.env.ALLOWED_ORIGIN = 'http://localhost:5173, http://192.168.0.100:5173'; // two allowed origins, as when testing from a phone
if (!/test/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL must contain "test" (schema is wiped).');

const { pool } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/auth/password.js');
const migDir = new URL('../../database/migrations/', import.meta.url);
const migrations = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, migDir), 'utf8'));
const PW = 'correct-horse-battery';
const O1 = 'http://localhost:5173', O2 = 'http://192.168.0.100:5173';
let app: Awaited<ReturnType<typeof buildApp>>;
let screening: string, other: string, seatIds: string[], staff = '';

async function login(origin = O1) {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'gate', password: PW }, headers: { origin } });
  return `${r.cookies[0]!.name}=${r.cookies[0]!.value}`;
}
const scan = (path: 'validate' | 'check-in', payload: object, cookie = staff, origin = O1) =>
  app.inject({ method: 'POST', url: `/api/tickets/${path}`, payload, headers: { cookie, origin } });
const book = (seats: number[], roll: string, names: string[] = []) =>
  app.inject({ method: 'POST', url: '/api/bookings', headers: { 'idempotency-key': randomUUID() }, payload: {
    screeningId: screening, seatIds: seats.map((i) => seatIds[i]),
    student: { rollNumber: roll, department: 'CSE', name: names[0] },
    companions: seats.slice(1).map((_, i) => ({ rollNumber: `${roll}C${i}`, department: 'IT', name: names[i + 1] })) } });

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  for (const m of migrations) await pool.query(m);
  app = await buildApp({ logger: false, rateLimits: false });
  await pool.query(`INSERT INTO admins (username,password_hash,role) VALUES ('gate',$1,'STAFF')`, [await hashPassword(PW)]);
  const venue = (await pool.query(`INSERT INTO venues (name) VALUES ('Hall') RETURNING id`)).rows[0].id;
  for (let c = 0; c < 8; c++) await pool.query(`INSERT INTO seats (venue_id,row_label,seat_label,grid_x,grid_y) VALUES ($1,'A',$2,$3,0)`, [venue, `A${c + 1}`, c]);
  const mk = async (film: string) => (await pool.query(
    `INSERT INTO screenings (film_name,venue_id,starts_at,ends_at,booking_opens_at,booking_closes_at,allowed_booking_sizes,status,cancellations_enabled)
     VALUES ($2,$1, now()+interval '2 days', now()+interval '2 days 3 hours', now()-interval '1 hour', now()+interval '1 day','{1,2,3}','SCHEDULED',true) RETURNING id`, [venue, film])).rows[0].id as string;
  screening = await mk('Interstellar'); other = await mk('Parasite');
  seatIds = (await pool.query(`SELECT id FROM seats ORDER BY seat_label`)).rows.map((r) => r.id);
  staff = await login();
});
afterAll(async () => { await app.close(); await pool.end(); });

describe('staff scanning', () => {
  it('reads the screening from the ticket when staff have not chosen one, and lists everyone', async () => {
    const t = (await book([0, 1], 'SCAN1', ['Asha', 'Ravi'])).json().ticketToken;
    const peek = (await scan('validate', { token: t })).json();
    expect(peek).toMatchObject({ ok: true, film: 'Interstellar', venue: 'Hall', seats: ['A1', 'A2'] });
    expect(peek.attendees).toEqual([
      { seat: 'A1', rollNumber: 'SCAN1', name: 'Asha' }, { seat: 'A2', rollNumber: 'SCAN1C0', name: 'Ravi' },
    ]);
    expect((await scan('check-in', { token: t })).json()).toMatchObject({ ok: true, seats: ['A1', 'A2'] });
    const again = (await scan('check-in', { token: t })).json();
    expect(again).toMatchObject({ ok: false, reason: 'ALREADY_USED', ticket: { film: 'Interstellar' } });
    expect(again.firstScannedAt).toBeTruthy();
  });

  it('refuses a ticket for a different screening when staff chose one', async () => {
    const t = (await book([2], 'SCAN2')).json().ticketToken;
    const r = (await scan('validate', { token: t, screeningId: other })).json();
    expect(r).toMatchObject({ ok: false, reason: 'WRONG_SCREENING', ticket: { film: 'Interstellar' } });
    expect((await scan('validate', { token: t, screeningId: screening })).json().ok).toBe(true);
  });

  it('refuses garbage and tampered codes', async () => {
    const t = (await book([3], 'SCAN3')).json().ticketToken;
    expect((await scan('validate', { token: 'not-a-ticket' })).json()).toMatchObject({ ok: false, reason: 'INVALID_SIGNATURE' });
    expect((await scan('validate', { token: t.slice(0, -2) + 'xx' })).json()).toMatchObject({ ok: false, reason: 'INVALID_SIGNATURE' });
  });

  it('only staff can scan', async () => {
    const t = (await book([4], 'SCAN4')).json().ticketToken;
    expect((await app.inject({ method: 'POST', url: '/api/tickets/validate', payload: { token: t } })).statusCode).toBe(401);
  });

  it('accepts every configured origin and rejects others', async () => {
    const t = (await book([5], 'SCAN5')).json().ticketToken;
    const phone = await login(O2);
    expect((await scan('validate', { token: t }, phone, O2)).statusCode).toBe(200);
    expect((await scan('validate', { token: t }, phone, 'https://evil.example')).statusCode).toBe(403);
  });
});

describe('live seat updates', () => {
  it('pushes a "seats" event when a booking or a cancellation happens', async () => {
    const addr = await app.listen({ port: 0, host: '127.0.0.1' });
    const ctrl = new AbortController();
    const res = await fetch(`${addr}/api/screenings/${screening}/stream`, { signal: ctrl.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const waitFor = async (text: string, ms = 3000) => {
      const end = Date.now() + ms;
      while (!buf.includes(text)) {
        const left = end - Date.now();
        if (left <= 0) throw new Error(`timed out waiting for "${text}", got: ${JSON.stringify(buf)}`);
        const r = await Promise.race([reader.read(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`timed out waiting for "${text}"`)), left))]);
        if (r.done) break;
        buf += dec.decode(r.value);
      }
    };
    await waitFor('retry:');
    const b = (await book([6], 'LIVE1')).json();
    await waitFor('event: seats');
    buf = '';
    await app.inject({ method: 'POST', url: '/api/tickets/cancel', payload: { token: b.ticketToken } });
    await waitFor('event: seats');
    ctrl.abort();
  });

  it('returns 404 for an unknown screening stream', async () => {
    expect((await app.inject(`/api/screenings/${randomUUID()}/stream`)).statusCode).toBe(404);
  });
});
