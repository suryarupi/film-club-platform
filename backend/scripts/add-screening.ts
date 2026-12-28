// Adds one screening by asking you questions. Usage:  npm run add-screening
import { createInterface } from 'node:readline/promises';
import { pool } from '../src/db.js';

const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q: string, def = '') => {
  process.stdout.write(def ? `${q} [${def}]: ` : `${q}: `);
  const { value, done } = await lines.next();
  if (done) throw new Error('Input ended before all questions were answered.');
  return String(value).trim() || def;
};
const pad = (n: number) => String(n).padStart(2, '0');
const show = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

async function when(q: string, def = ''): Promise<Date> {
  for (;;) {
    const a = await ask(q, def);
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(a)) { const d = new Date(a.replace(' ', 'T')); if (!Number.isNaN(d.getTime())) return d; }
    console.log('  Please use the format YYYY-MM-DD HH:MM, for example 2027-01-15 18:00');
  }
}

try {
  const { rows: venues } = await pool.query(
    `SELECT v.id, v.name, count(*) FILTER (WHERE s.kind = 'STANDARD')::int AS seats
       FROM venues v LEFT JOIN seats s ON s.venue_id = v.id WHERE v.active GROUP BY v.id ORDER BY v.name`);
  if (!venues.some((v) => v.seats > 0)) { console.log('No venue with seats exists yet. Run "npm run seed:demo" first, or create a venue.'); process.exit(1); }
  console.log('\nVenues:');
  venues.forEach((v, i) => console.log(`  ${i + 1}. ${v.name} (${v.seats} bookable seats)`));
  let venue = venues[Number(await ask('Choose a venue number', '1')) - 1];
  while (!venue || venue.seats === 0) venue = venues[Number(await ask('That venue is not available. Choose another number')) - 1];

  let film = await ask('\nFilm name');
  while (!film) film = await ask('Film name is required');
  const description = await ask('Short description (optional)');
  const starts = await when('Starts at (YYYY-MM-DD HH:MM, your local time)');
  const minutes = Number(await ask('Length in minutes', '150')) || 150;
  const ends = new Date(starts.getTime() + minutes * 60_000);
  const opens = await when('Booking opens at', show(new Date()));
  let closes = await when('Booking closes at', show(starts));
  while (closes <= opens) closes = await when('Closing time must be after the opening time. Booking closes at', show(starts));
  const sizes = [...new Set((await ask('Allowed group sizes, separated by commas', '1,2')).split(',').map((n) => Number(n.trim())))]
    .filter((n) => [1, 2, 3, 4, 5, 6, 8, 10].includes(n)).sort((a, b) => a - b);
  const publish = (await ask('Show it to students now? (y/n)', 'y')).toLowerCase().startsWith('y');

  const { rows: [s] } = await pool.query(
    `INSERT INTO screenings (film_name, description, venue_id, starts_at, ends_at, booking_opens_at, booking_closes_at,
       allowed_booking_sizes, cancellations_enabled, cancellation_deadline, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10) RETURNING id`,
    [film, description, venue.id, starts, ends, opens, closes, sizes.length ? sizes : [1, 2],
     new Date(starts.getTime() - 6 * 3_600_000), publish ? 'SCHEDULED' : 'DRAFT']);
  console.log(`\nCreated "${film}" at ${venue.name}, ${show(starts)}. ${publish ? 'It is visible on the website now.' : 'It is saved as a draft (hidden).'}`);
  console.log(`Screening id: ${s.id}`);
} finally {
  rl.close();
  await pool.end();
}