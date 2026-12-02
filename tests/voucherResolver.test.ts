import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVoucherDiscount,
  consumeResolvedVoucher,
  resolveMemberVoucherByCode,
  restoreOrderVoucher,
} from '../src/lib/voucherResolver.js';

test('computeVoucherDiscount menghitung fixed, percentage, free_item dan membatasi diskon maksimal subtotal', () => {
  assert.equal(computeVoucherDiscount({ discountType: 'fixed', discountValue: 10000, subtotal: 25000 }), 10000);
  assert.equal(computeVoucherDiscount({ discountType: 'fixed', discountValue: 50000, subtotal: 20000 }), 20000);
  assert.equal(computeVoucherDiscount({ discountType: 'percentage', discountValue: 20, subtotal: 35000 }), 7000);
  assert.equal(computeVoucherDiscount({ discountType: 'free_item', discountValue: 7000, subtotal: 25000 }), 0);
});

test('resolveMemberVoucherByCode mencari di user_vouchers dan menolak kepemilikan member berbeda', async () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const executor = {
    query: async (sql: string) => {
      if (/FROM user_vouchers/i.test(sql)) {
        return [[{
          voucher_id: 'uv-101',
          voucher_code: 'VCH-AB12CD',
          status: 'unused',
          user_id: 'u-owner',
          promo_id: 'cp-1',
          title: 'Diskon 10K',
          description: 'Potongan Rp 10.000',
          is_active: 1,
          valid_until: futureDate,
          min_order: 20000,
          discount_type: 'fixed',
          discount_value: 10000,
          free_item_name: null,
          product_id: null,
          category_id: null,
          category: 'Semua',
          owner_name: 'Andi',
          owner_phone: '08123456789',
          owner_email: 'andi@ngolab.online',
          email_verified_at: '2026-12-01T00:00:00Z',
          member_id: 'mem-1',
          member_code: 'PL-AA11BB',
        }]];
      }
      return [[]];
    },
  };

  // Validasi tanpa userId -> auto-resolve owner & hitung diskon
  const resolved = await resolveMemberVoucherByCode(executor, {
    code: 'vch-ab12cd',
    subtotal: 30000,
  });
  assert.equal(resolved.source, 'user_vouchers');
  assert.equal(resolved.computed_discount, 10000);
  assert.equal(resolved.final_price, 20000);
  assert.equal(resolved.owner.user_id, 'u-owner');

  // Validasi dengan member lain -> ditolak
  await assert.rejects(
    () => resolveMemberVoucherByCode(executor, { code: 'VCH-AB12CD', userId: 'u-other', subtotal: 30000 }),
    (err: any) => err.code === 'VOUCHER_OWNER_MISMATCH' && err.statusCode === 403
  );
});

test('resolveMemberVoucherByCode fallback ke tabel redemptions untuk kode NGLB-...', async () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const executor = {
    query: async (sql: string) => {
      if (/FROM user_vouchers/i.test(sql)) return [[]];
      if (/FROM redemptions/i.test(sql)) {
        return [[{
          voucher_id: 'red-501',
          redemption_code: 'NGLB-8F3A1120',
          status: 'REDEEMED',
          expires_at: futureDate,
          reward_id: 'rw-esteh-free',
          title: 'Gratis Es Teh Manis Segar',
          description: 'Reward 100 poin',
          discount_type: 'FREE_ITEM',
          discount_value: 7000,
          member_id: 'mem-2',
          member_code: 'PL-998877',
          user_id: 'u-2',
          owner_name: 'Siti',
          owner_phone: '08987654321',
          owner_email: 'siti@ngolab.online',
          email_verified_at: '2026-12-01T00:00:00Z',
        }]];
      }
      return [[]];
    },
  };

  const resolved = await resolveMemberVoucherByCode(executor, {
    code: 'NGLB-8F3A1120',
    subtotal: 25000,
  });
  assert.equal(resolved.source, 'redemptions');
  assert.equal(resolved.is_free_item, true);
  assert.equal(resolved.computed_discount, 0);
  assert.equal(resolved.final_price, 25000);
  assert.equal(resolved.owner.member_code, 'PL-998877');
});

test('consumeResolvedVoucher dan restoreOrderVoucher memperbarui status atomik dan rollback pada pembatalan', async () => {
  const executed: Array<{ sql: string; params?: any[] }> = [];
  const conn: any = {
    query: async (sql: string, params?: any[]) => {
      executed.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  await consumeResolvedVoucher(conn, { source: 'user_vouchers', voucherId: 'uv-1', staffId: 'S001' });
  await consumeResolvedVoucher(conn, { source: 'redemptions', voucherId: 'red-1', staffId: 'S001' });

  const restoredUv = await restoreOrderVoucher(conn, { voucherSource: 'user_vouchers', voucherId: 'uv-1' });
  const restoredRed = await restoreOrderVoucher(conn, { voucherSource: 'redemptions', voucherId: 'red-1' });

  assert.equal(restoredUv, true);
  assert.equal(restoredRed, true);
  assert.match(executed[0].sql, /UPDATE user_vouchers SET status = 'used'/);
  assert.match(executed[1].sql, /UPDATE redemptions[\s\S]*SET status = 'FULFILLED'/);
  assert.match(executed[2].sql, /UPDATE user_vouchers SET status = 'unused'/);
  assert.match(executed[3].sql, /UPDATE redemptions SET status = 'REDEEMED'/);
});
