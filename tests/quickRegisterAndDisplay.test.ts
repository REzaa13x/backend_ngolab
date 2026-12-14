import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WELCOME_BONUS_POINTS,
  generateTemporaryPassword,
  buildVerifyEmailUrl,
  formatPublicQueueOrder,
} from '../src/lib/quickRegisterHelper.js';
import { sendOtpEmail } from '../src/lib/emailService.js';

test('WELCOME_BONUS_POINTS bernilai 100', () => {
  assert.equal(WELCOME_BONUS_POINTS, 100);
});

test('generateTemporaryPassword menghasilkan format NGLB-XXXX yang acak', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const pass = generateTemporaryPassword();
    assert.match(pass, /^NGLB-\d{4}$/);
    seen.add(pass);
  }
  assert.ok(seen.size >= 10, 'Temporary password harus bervariasi secara acak');
});

test('buildVerifyEmailUrl membentuk tautan PointLab /verify-email dengan query ter-encode', () => {
  const defaultUrl = buildVerifyEmailUrl('Udin+Test@Student.Telkom.ac.id', ' 123456 ', {});
  assert.equal(
    defaultUrl,
    'https://point.ngolab.online/verify-email?email=udin%2Btest%40student.telkom.ac.id&code=123456'
  );

  const localUrl = buildVerifyEmailUrl('user@example.com', '654321', {
    POINTLAB_URL: 'http://localhost:5174/',
  });
  assert.equal(
    localUrl,
    'http://localhost:5174/verify-email?email=user%40example.com&code=654321'
  );
});

test('formatPublicQueueOrder menyaring PII dan memotong nama pelanggan dengan aman', () => {
  const formatted = formatPublicQueueOrder({
    id: 42,
    invoice_number: 'INV-20261214-0108',
    customer_name: 'AlexanderSuperLongFirstName Putri',
    customer_phone: '081234567890',
    customer_email: 'rahasia@example.com',
    total_amount: 125000,
    status: 'PROSES',
    outlet: 'coworking',
    order_type: 'Dine In',
    created_at: '2026-12-14T10:00:00Z',
  });

  assert.deepEqual(formatted, {
    id: '42',
    invoice_number: 'INV-20261214-0108',
    queue_number: '0108',
    customer_label: 'AlexanderSuper…',
    status: 'proses',
    outlet: 'coworking',
    order_type: 'Dine In',
    created_at: '2026-12-14T10:00:00Z',
  });
  assert.equal('customer_phone' in formatted, false);
  assert.equal('customer_email' in formatted, false);
  assert.equal('total_amount' in formatted, false);
});

test('sendOtpEmail mengirim OTP, temporaryPassword, dan activationUrl lewat provider console', async () => {
  const originalLog = console.log;
  const captured: string[] = [];
  console.log = (...args: unknown[]) => {
    captured.push(args.map((a) => String(a)).join(' '));
  };

  try {
    const result = await sendOtpEmail(
      {
        to: 'udin@example.com',
        otp: '908172',
        purpose: 'VERIFY_EMAIL',
        recipientName: 'Udin Pratama',
        temporaryPassword: 'NGLB-4821',
        activationUrl: 'https://point.ngolab.online/verify-email?email=udin%40example.com&code=908172',
      },
      { EMAIL_PROVIDER: 'console', NODE_ENV: 'test' }
    );

    assert.equal(result.provider, 'console');
    assert.equal(result.delivered, false);
    assert.match(String(result.messageId || ''), /^dev-/);
    const logged = captured.join('\n');
    assert.match(logged, /908172/);
    assert.match(logged, /NGLB-4821/);
    assert.match(logged, /https:\/\/point\.ngolab\.online\/verify-email/);
  } finally {
    console.log = originalLog;
  }
});
