// Fail fast at start-up rather than run with a guessable signing key (fix for V01).
function jwtSecret(): string {
  const s = process.env.JWT_SECRET ?? '';
  if (Buffer.byteLength(s) < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 random bytes (see README: "Run locally").');
  }
  return s;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  smtpHost: process.env.SMTP_HOST ?? 'localhost',
  smtpPort: Number(process.env.SMTP_PORT ?? 1025),
  mailFrom: process.env.MAIL_FROM ?? 'Finora <no-reply@finora.local>',

  // HS256 key from the environment, at least 256 bits. Tokens are bound to issuer/audience.
  jwtSecret: jwtSecret(),
  jwtIssuer: 'finora',
  jwtAudience: 'finora-api',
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
