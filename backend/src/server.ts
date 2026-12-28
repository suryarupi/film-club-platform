import { buildApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { purgeStudentData } from './services/retention.js';

for (const k of ['DATABASE_URL', 'TICKET_HMAC_SECRET'])
  if (!process.env[k]) { console.error(`Missing required env var ${k} (see .env.example)`); process.exit(1); }

const app = await buildApp();
await app.listen({ port: config.port, host: '0.0.0.0' });

// Erase old student details: once at start-up, then every 6 hours. Safe to repeat: it only touches screenings that ended long enough ago.
const purge = () => purgeStudentData()
  .then((r) => { if (r.screenings || r.students) app.log.info(r, 'erased old student details'); })
  .catch((e) => app.log.error(e, 'erasing old student details failed'));
void purge();
setInterval(purge, 6 * 3_600_000).unref();

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, async () => { await app.close(); await pool.end(); process.exit(0); });
