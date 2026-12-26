export const config = {
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT ?? 3000),
  // The only browser origin allowed to make cookie-authenticated state-changing requests (CSRF defence).
  // Comma-separated list, e.g. ALLOWED_ORIGIN=http://localhost:5173,https://192.168.0.100:5173
  allowedOrigins: (process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === 'true',
  sessionHours: 12,
  cookieName: 'fc_session',
};
