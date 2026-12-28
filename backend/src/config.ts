// Roll numbers must match this pattern (case does not matter). Set ROLL_NUMBER_PATTERN to your college's format.
const rollNumberPattern = process.env.ROLL_NUMBER_PATTERN ?? '^[A-Za-z0-9-]{3,20}$';
let rollNumberRegex: RegExp;
try { rollNumberRegex = new RegExp(rollNumberPattern, 'i'); }
catch { throw new Error(`ROLL_NUMBER_PATTERN is not a valid pattern: ${rollNumberPattern}`); }

export const config = {
  rollNumberPattern,
  rollNumberRegex,
  rollNumberHelp: process.env.ROLL_NUMBER_HELP ?? 'Use letters, numbers and dashes (3 to 20 characters).',
  // Student details are erased this many days after a screening ends.
  retentionDays: Math.max(1, Number(process.env.DATA_RETENTION_DAYS) || 3),
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT ?? 3000),
  // The only browser origin allowed to make cookie-authenticated state-changing requests (CSRF defence).
  // Comma-separated list, e.g. ALLOWED_ORIGIN=http://localhost:5173,https://192.168.0.100:5173
  allowedOrigins: (process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === 'true',
  sessionHours: 12,
  cookieName: 'fc_session',
};
