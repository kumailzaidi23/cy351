export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  smtpHost: process.env.SMTP_HOST ?? 'localhost',
  smtpPort: Number(process.env.SMTP_PORT ?? 1025),
  mailFrom: process.env.MAIL_FROM ?? 'Finora <no-reply@finora.local>',

  // VULN: V01 — short, dictionary-word HS256 secret hard-coded in source instead of
  // a 256-bit random value from the environment. Crackable offline from any issued token.
  jwtSecret: 'secret123',
  accessTokenTtl: '15m',
  // VULN: V02 — refresh tokens are stateless 30-day JWTs; nothing is stored server-side.
  refreshTokenTtl: '30d',

  otpTtlSeconds: 300,
  // Transfers above this amount wait for compliance review after OTP confirmation.
  reviewThreshold: 100_000,

  // Public origin of the SPA; used to build links in e-mails.
  appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:8080',
  // KYC uploads (Docker volume in Compose).
  uploadDir: process.env.UPLOAD_DIR ?? '/app/uploads',
  // Daily merchant settlement interval; the admin console can also trigger a run.
  settlementIntervalMs: 24 * 3600 * 1000,
} as const;
