import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmailOtp,
  generateOtpCode,
  hashOtpCode,
  maskEmail,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  verifyEmailOtp,
  verifyOtpHash,
} from '../src/lib/emailOtpService.js';
import { resolveEmailProvider } from '../src/lib/emailService.js';

const TEST_SECRET = 'unit-test-secret-key-for-otp-hashing';

test('generateOtpCode menghasilkan 6 digit numerik dan hash HMAC-SHA256 tidak menyimpan plaintext', () => {
  const otp = generateOtpCode();
  assert.match(otp, /^\d{6}$/);

  const hashed = hashOtpCode(otp, TEST_SECRET);
  assert.notEqual(hashed, otp);
  assert.equal(hashed.length, 64);
  assert.equal(verifyOtpHash(otp, hashed, TEST_SECRET), true);
  assert.equal(verifyOtpHash('000000', hashed, TEST_SECRET), false);
});

test('maskEmail menyamarkan bagian lokal email dengan aman', () => {
  assert.equal(maskEmail('andi.pratama@telkom.ac.id'), 'an*****@telkom.ac.id');
  assert.equal(maskEmail('ab@gmail.com'), 'a***@gmail.com');
});

test('resolveEmailProvider memilih Brevo, Resend, SMTP, atau fallback console sesuai env', () => {
  assert.equal(resolveEmailProvider({ BREVO_API_KEY: 'xkeysib-123' } as any), 'brevo');
  assert.equal(resolveEmailProvider({ RESEND_API_KEY: 're_123' } as any), 'resend');
  assert.equal(
    resolveEmailProvider({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@gmail.com', SMTP_PASS: 'apppass' } as any),
    'smtp'
  );
  assert.equal(resolveEmailProvider({} as any), 'console');
  assert.equal(resolveEmailProvider({ EMAIL_PROVIDER: 'smtp', BREVO_API_KEY: 'x' } as any), 'smtp');
});

test('createEmailOtp memberlakukan cooldown resend 60 detik dan batas 5/jam', async () => {
  const now = new Date('2026-12-02T10:00:00.000Z');
  const recentCreated = new Date(now.getTime() - 25 * 1000); // 25s ago -> still in 60s cooldown

  const cooldownExecutor = {
    query: async (sql: string) => {
      if (/ORDER BY created_at DESC/i.test(sql)) {
        return [[{ id: 'otp-prev', created_at: recentCreated }]];
      }
      return [[]];
    },
  };

  await assert.rejects(
    () => createEmailOtp({ email: 'mhs@ngolab.online', purpose: 'REGISTER', secret: TEST_SECRET, executor: cooldownExecutor, now }),
    (err: any) => {
      assert.equal(err.code, 'OTP_COOLDOWN');
      assert.equal(err.statusCode, 429);
      assert.equal(err.retryAfterSeconds, OTP_RESEND_COOLDOWN_SECONDS - 25);
      return true;
    }
  );

  // Hourly rate limit check
  const hourlyExecutor = {
    query: async (sql: string) => {
      if (/ORDER BY created_at DESC/i.test(sql)) return [[]];
      if (/COUNT\(\*\) AS total/i.test(sql)) return [[{ total: 5 }]];
      return [[]];
    },
  };

  await assert.rejects(
    () => createEmailOtp({ email: 'mhs@ngolab.online', purpose: 'REGISTER', secret: TEST_SECRET, executor: hourlyExecutor, now }),
    (err: any) => {
      assert.equal(err.code, 'OTP_RATE_LIMITED');
      assert.equal(err.statusCode, 429);
      return true;
    }
  );
});

test('verifyEmailOtp berhasil pada kode valid, menolak kode expired, dan menghanguskan OTP setelah 5 kali salah', async () => {
  const now = new Date('2026-12-02T10:00:00.000Z');
  const validOtp = '654321';
  const validHash = hashOtpCode(validOtp, TEST_SECRET);
  const queries: Array<{ sql: string; params?: any[] }> = [];

  const successExecutor = {
    query: async (sql: string, params?: any[]) => {
      queries.push({ sql, params });
      if (/SELECT \*/i.test(sql)) {
        return [[{
          id: 'otp-1',
          email: 'mhs@ngolab.online',
          purpose: 'REGISTER',
          otp_hash: validHash,
          payload_json: JSON.stringify({ nama: 'Budi' }),
          attempts: 0,
          max_attempts: OTP_MAX_ATTEMPTS,
          expires_at: new Date(now.getTime() + 5 * 60 * 1000),
          consumed_at: null,
        }]];
      }
      return [{ affectedRows: 1 }];
    },
  };

  const verified = await verifyEmailOtp({
    email: 'mhs@ngolab.online',
    purpose: 'REGISTER',
    otp: validOtp,
    secret: TEST_SECRET,
    executor: successExecutor,
    now,
  });
  assert.equal(verified.payload?.nama, 'Budi');
  assert.ok(queries.some((q) => /UPDATE email_otps SET consumed_at/i.test(q.sql)));

  // Expired OTP
  const expiredExecutor = {
    query: async (sql: string) => {
      if (/SELECT \*/i.test(sql)) {
        return [[{
          id: 'otp-exp',
          email: 'mhs@ngolab.online',
          purpose: 'REGISTER',
          otp_hash: validHash,
          payload_json: null,
          attempts: 0,
          max_attempts: 5,
          expires_at: new Date(now.getTime() - 1000),
          consumed_at: null,
        }]];
      }
      return [{ affectedRows: 1 }];
    },
  };
  await assert.rejects(
    () => verifyEmailOtp({ email: 'mhs@ngolab.online', purpose: 'REGISTER', otp: validOtp, secret: TEST_SECRET, executor: expiredExecutor, now }),
    (err: any) => err.code === 'OTP_EXPIRED'
  );

  // 5th failed attempt consumes OTP
  const mismatchQueries: Array<{ sql: string; params?: any[] }> = [];
  const fifthFailExecutor = {
    query: async (sql: string, params?: any[]) => {
      mismatchQueries.push({ sql, params });
      if (/SELECT \*/i.test(sql)) {
        return [[{
          id: 'otp-5',
          email: 'mhs@ngolab.online',
          purpose: 'REGISTER',
          otp_hash: validHash,
          payload_json: null,
          attempts: 4,
          max_attempts: 5,
          expires_at: new Date(now.getTime() + 5 * 60 * 1000),
          consumed_at: null,
        }]];
      }
      return [{ affectedRows: 1 }];
    },
  };
  await assert.rejects(
    () => verifyEmailOtp({ email: 'mhs@ngolab.online', purpose: 'REGISTER', otp: '111111', secret: TEST_SECRET, executor: fifthFailExecutor, now }),
    (err: any) => err.code === 'OTP_MAX_ATTEMPTS'
  );
  const updateMismatch = mismatchQueries.find((q) => /UPDATE email_otps/i.test(q.sql));
  assert.equal(updateMismatch?.params?.[0], 5);
  assert.ok(updateMismatch?.params?.[1] instanceof Date);
});
