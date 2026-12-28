import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { pool } from '../db.js';
import { AppError } from '../errors.js';
import { createBooking } from '../services/booking.js';
import { validateFormData } from '../services/formFields.js';
import { getScreening, getSeatMap, listScreenings } from '../services/screenings.js';
import { subscribe } from '../services/realtime.js';
import { cancelByToken, getTicketView } from '../services/tickets.js';

const Uuid = z.string().uuid();
const Roll = z.string().trim().min(3).max(20)
  .refine((v) => config.rollNumberRegex.test(v), { message: config.rollNumberHelp })
  .transform((x) => x.toUpperCase());
const Person = z.object({
  rollNumber: Roll,
  department: z.string().trim().min(1).max(50),
  name: z.string().trim().max(100).optional(),
  email: z.string().trim().email().max(200).optional(),
});
const BookingBody = z.object({
  screeningId: Uuid,
  seatIds: z.array(Uuid).min(1).max(10),
  student: Person, // the person booking: gets the first seat
  companions: z.array(Person.extend({ formData: z.record(z.unknown()).optional() })).max(9).default([]), // one per extra seat, in seat order
  formData: z.record(z.unknown()).optional(), // the booker's extra answers
});
const TokenBody = z.object({ token: z.string().min(10).max(200) });

export const publicRoutes: FastifyPluginAsync = async (app) => {
  // Settings the booking form needs (so the website and server always agree on the roll number rule).
  app.get('/api/config', async () => {
    const { rows: [r] } = await pool.query(`SELECT EXISTS (SELECT 1 FROM allowed_rolls) AS list_on`);
    return { rollNumberPattern: config.rollNumberPattern, rollNumberHelp: config.rollNumberHelp, rollListActive: r.list_on as boolean };
  });

  app.get('/api/screenings', async () => ({ screenings: await listScreenings() }));

  app.get('/api/screenings/:id', async (req) => {
    const { id } = z.object({ id: Uuid }).parse(req.params);
    const s = await getScreening(id);
    if (!s) throw new AppError('NOT_FOUND', 'Screening not found.', 404);
    return s;
  });

  app.get('/api/screenings/:id/seats', async (req) => {
    const { id } = z.object({ id: Uuid }).parse(req.params);
    const seats = await getSeatMap(id);
    if (seats.length === 0) throw new AppError('NOT_FOUND', 'Screening not found.', 404);
    return { seats };
  });

  // Live updates (Server-Sent Events). The message only says "something changed"; the browser then re-reads the seat map,
  // so the database stays the single source of truth and a missed message can never show wrong data for long.
  app.get('/api/screenings/:id/stream', async (req, reply) => {
    const { id } = z.object({ id: Uuid }).parse(req.params);
    const exists = await pool.query(`SELECT 1 FROM screenings WHERE id = $1 AND status <> 'DRAFT'`, [id]);
    if (!exists.rowCount) throw new AppError('NOT_FOUND', 'Screening not found.', 404);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    let timer: NodeJS.Timeout | undefined;
    const off = subscribe(id, () => { // a burst of bookings becomes one message per 250 ms
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; res.write('event: seats\ndata: changed\n\n'); }, 250);
    });
    const beat = setInterval(() => res.write(': ping\n\n'), 25_000); // keeps phones and proxies from closing an idle connection
    req.raw.on('close', () => { off(); clearInterval(beat); if (timer) clearTimeout(timer); });
  });

  // 60/min/IP: generous on purpose — a whole hostel can share one campus-wifi IP.
  app.post('/api/bookings', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const key = z.string().uuid().safeParse(req.headers['idempotency-key']);
    if (!key.success) throw new AppError('MISSING_IDEMPOTENCY_KEY', 'Something went wrong. Please refresh and try again.', 400);
    const body = BookingBody.parse(req.body);
    if (body.companions.length !== body.seatIds.length - 1)
      throw new AppError('ATTENDEES_MISMATCH', `Please enter details for all ${body.seatIds.length} ${body.seatIds.length === 1 ? 'person' : 'people'}.`, 400);
    const formData = await validateFormData(body.screeningId, body.formData ?? {});
    const companions = [];
    for (const c of body.companions) companions.push({ ...c, formData: await validateFormData(body.screeningId, c.formData ?? {}) });
    const result = await createBooking({
      screeningId: body.screeningId, seatIds: body.seatIds, idempotencyKey: key.data, student: body.student, companions, formData,
    });
    return reply.status(result.replayed ? 200 : 201).send(result);
  });

  app.get('/api/tickets/:token', async (req) => getTicketView(z.object({ token: z.string().max(200) }).parse(req.params).token));

  app.post('/api/tickets/cancel', async (req) => {
    await cancelByToken(TokenBody.parse(req.body).token);
    return { ok: true };
  });
};
