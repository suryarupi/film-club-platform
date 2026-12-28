// Limits booking to a list of valid roll numbers.
//   npm run import-rolls -- rolls.csv    one roll number per line (extra columns and a header line are ignored)
//   npm run import-rolls -- --clear      removes the list, so anyone with a correctly formatted roll number can book again
import { readFileSync } from 'node:fs';
import { config } from '../src/config.js';
import { pool, withTx } from '../src/db.js';

const arg = process.argv[2];
if (!arg) { console.error('Usage: npm run import-rolls -- rolls.csv   (or --clear)'); process.exit(1); }

if (arg === '--clear') {
  await pool.query('DELETE FROM allowed_rolls');
  console.log('The list was removed. Anyone with a correctly formatted roll number can book.');
} else {
  const rolls = new Set<string>(), skipped: string[] = [];
  for (const line of readFileSync(arg, 'utf8').split(/\r?\n/)) {
    const cell = (line.split(',')[0] ?? '').trim().replace(/^"|"$/g, '').toUpperCase();
    if (!cell) continue;
    (config.rollNumberRegex.test(cell) ? rolls : { add: (x: string) => skipped.push(x) }).add(cell);
  }
  if (rolls.size === 0) { console.error('No valid roll numbers found in that file. Nothing was changed.'); process.exit(1); }
  await withTx(async (c) => {
    await c.query('DELETE FROM allowed_rolls');
    await c.query('INSERT INTO allowed_rolls (roll_number) SELECT unnest($1::text[])', [[...rolls]]);
  });
  console.log(`The list now has ${rolls.size} roll numbers. Only these can book.`);
  if (skipped.length) console.log(`Skipped ${skipped.length} line(s) that do not match the roll number format, e.g. ${skipped.slice(0, 3).join(', ')}`);
}
await pool.end();
