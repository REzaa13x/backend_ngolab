import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { awardOrderPoints } from '../src/lib/loyaltyHelper.js';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('orders.ts tidak memanggil processLoyaltyPoints ganda bersama awardOrderPoints', async () => {
  const ordersSource = await read('../src/routes/orders.ts');
  assert.doesNotMatch(ordersSource, /processLoyaltyPoints\(/, 'orders.ts tidak boleh memanggil processLoyaltyPoints lagi untuk mencegah double-credit');
  assert.match(ordersSource, /awardOrderPoints\(/, 'orders.ts wajib memakai awardOrderPoints sebagai single source of truth');
});

test('preorders.ts mengikat user_id dan memanggil awardOrderPoints saat pelunasan PO', async () => {
  const preordersSource = await read('../src/routes/preorders.ts');
  assert.match(preordersSource, /resolvedUserId/, 'preorders.ts harus menyimpan user_id member');
  assert.match(preordersSource, /awardOrderPoints\(/, 'pelunasan PO harus memberikan poin loyalitas ke member');
});

test('awardOrderPoints menghitung poin dari net payable total dan menyinkronkan users.coin_balance sekali', async () => {
  const queries: Array<{ sql: string; params?: any[] }> = [];
  const connection: any = {
    query: async (sql: string, params?: any[]) => {
      queries.push({ sql, params });
      if (/FROM members WHERE/i.test(sql)) {
        return [[{ id: 'mem-new', user_id: 'usr-new', status: 'ACTIVE', current_tier_id: 'tier-gold' }]];
      }
      if (/FROM loyalty_accounts WHERE member_id/i.test(sql)) {
        return [[{ id: 'la-new', current_period_id: 'lp-1', current_points: 100, lifetime_earned_points: 100 }]];
      }
      if (/FROM app_settings WHERE `key` = 'coin_reward_rate'/i.test(sql)) {
        return [[{ value: '0.001' }]];
      }
      if (/FROM member_tiers WHERE id =/i.test(sql)) {
        return [[{ multiplier: 1.5 }]];
      }
      if (/FROM loyalty_transactions WHERE idempotency_key/i.test(sql)) return [[]];
      if (/FROM loyalty_transactions WHERE reference_type/i.test(sql)) return [[]];
      if (/SELECT \* FROM loyalty_periods WHERE status = 'ACTIVE'/i.test(sql)) {
        return [[{ id: 'lp-1', code: 'PERIOD-2026', start_date: '2026-01-01', end_date: '2026-12-31' }]];
      }
      if (/FROM orders/i.test(sql)) return [[{ total_spending: 20000 }]];
      if (/FROM member_tiers WHERE status = 'ACTIVE'/i.test(sql)) {
        return [[{ id: 'tier-gold', code: 'CAMPUS_STAR', min_spending: 0 }]];
      }
      return [{ affectedRows: 1 }];
    },
  };

  // Subtotal Rp 30.000, Diskon Rp 10.000 -> Net total Rp 20.000 -> 20 * 1.5 = 30 poin -> saldo 100 + 30 = 130
  const res = await awardOrderPoints(connection, {
    orderId: 'ord-net-1',
    userId: 'usr-new',
    userName: 'Andi',
    invoiceNumber: 'INV-NET-1',
    totalPrice: 20000,
  });

  assert.equal(res.earnedPoints, 30);
  const userSync = queries.find((q) => /UPDATE users u JOIN members m/i.test(q.sql));
  assert.ok(userSync, 'users.coin_balance harus disinkronkan oleh creditPoints');
  assert.equal(userSync.params?.[0], 130);
});

test('GET /api/loyalty/members memakai LEFT JOIN dari users dan mendukung pencarian id, nim, email, phone, member_code, rfid_tag_id', async () => {
  const membershipSource = await read('../src/routes/membership.ts');
  assert.match(membershipSource, /FROM users u\s+LEFT JOIN members m ON m\.user_id = u\.id/);
  assert.match(membershipSource, /u\.id LIKE \?/);
  assert.match(membershipSource, /u\.nim LIKE \?/);
  assert.match(membershipSource, /u\.email LIKE \?/);
  assert.match(membershipSource, /u\.phone LIKE \?/);
  assert.match(membershipSource, /u\.rfid_tag_id = \?/);
});

test('db.ts menyamakan kolasi member_tiers dan loyalty_periods ke utf8mb4_general_ci serta memisahkan migrasi email_otps', async () => {
  const dbSource = await read('../src/db/db.ts');
  assert.match(dbSource, /ALTER TABLE `loyalty_periods` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci/);
  assert.match(dbSource, /ALTER TABLE `member_tiers` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci/);
  assert.match(dbSource, /Email OTP Table migration warning/);
});
