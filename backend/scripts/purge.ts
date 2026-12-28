// Erases old student details right now (it also runs by itself every 6 hours while the server is on). Usage: npm run purge
import { pool } from '../src/db.js';
import { purgeStudentData } from '../src/services/retention.js';

const r = await purgeStudentData();
console.log(`Erased details for ${r.screenings} screening(s): ${r.attendees} attendee record(s), ${r.students} student record(s).`);
await pool.end();
