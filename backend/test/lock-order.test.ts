import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
process.env.TICKET_HMAC_SECRET ??= 'test-secret-test-secret-test-secret-123';
const { pool } = await import('../src/db.js');
const { createBooking } = await import('../src/services/booking.js');
const migDir = new URL('../../database/migrations/', import.meta.url);
const sql = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, migDir), 'utf8')).join('\n');

it('overlapping groups booking the same seats in opposite orders never deadlock', async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await pool.query(sql);
  const venue = (await pool.query(`INSERT INTO venues (name) VALUES ('V') RETURNING id`)).rows[0].id;
  for (let c = 0; c < 6; c++) await pool.query(`INSERT INTO seats (venue_id,row_label,seat_label,grid_x,grid_y) VALUES ($1,'A',$2,$3,0)`, [venue, `A${c}`, c]);
  const sc = (await pool.query(`INSERT INTO screenings (film_name,venue_id,starts_at,ends_at,booking_opens_at,booking_closes_at,allowed_booking_sizes,status)
    VALUES ('F',$1,now()+interval '2 days',now()+interval '3 days',now()-interval '1 hour',now()+interval '1 day','{1,2,3}','SCHEDULED') RETURNING id`, [venue])).rows[0].id;
  const seats: string[] = (await pool.query(`SELECT id FROM seats ORDER BY seat_label`)).rows.map((r) => r.id);
  const bad: Record<string, number> = {};
  let ok = 0;
  for (let round = 0; round < 8; round++) {
    await pool.query(`DELETE FROM bookings`);
    const jobs = Array.from({ length: 60 }, (_, n) => {
      const pool3 = [...seats].sort(() => Math.random() - 0.5).slice(0, 2 + (n % 2)); // random seats, random ORDER
      const roll = `S${round}X${n}`;
      return createBooking({ screeningId: sc, seatIds: pool3, idempotencyKey: randomUUID(), student: { rollNumber: roll, department: 'CSE' },
        companions: pool3.slice(1).map((_, i) => ({ rollNumber: `${roll}C${i}`, department: 'CSE' })) })
        .then(() => { ok++; }, (e) => { const k = e.code === '40P01' ? 'DEADLOCK' : (e.code ?? 'ERR'); bad[k] = (bad[k] ?? 0) + 1; });
    });
    await Promise.all(jobs);
  }
  expect(bad).not.toHaveProperty('DEADLOCK');
  expect(Object.keys(bad).filter((k) => k !== 'SEAT_TAKEN')).toEqual([]);
  expect(ok).toBeGreaterThan(0);
}, 120000);
