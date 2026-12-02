import { PoolConnection } from "mysql2/promise";

export type VoucherSource = "user_vouchers" | "redemptions";

export interface VoucherItemInput {
  id?: string | number;
  menu_id?: string | number;
  name?: string;
  category?: string;
}

export interface ResolvedVoucher {
  valid: true;
  source: VoucherSource;
  voucher_id: string;
  code: string;
  title: string;
  description: string | null;
  discount_type: "fixed" | "percentage" | "free_item" | "none";
  discount_value: number;
  min_order: number;
  computed_discount: number;
  final_price: number;
  is_free_item: boolean;
  free_item_name: string | null;
  expires_at: string | null;
  owner: {
    user_id: string;
    member_id: string | null;
    member_code: string | null;
    nama: string;
    phone: string | null;
    email: string | null;
    email_verified_at: string | null;
  };
}

export interface VoucherResolutionError extends Error {
  code?: string;
  statusCode?: number;
}

function makeVoucherError(message: string, code: string, statusCode: number): VoucherResolutionError {
  const err = new Error(message) as VoucherResolutionError;
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

export function normalizeDiscountType(
  rawType: unknown,
  discountValue: number,
  freeItemName?: string | null
): "fixed" | "percentage" | "free_item" | "none" {
  const t = String(rawType || "").trim().toLowerCase();
  if (t === "free_item" || t === "free") return "free_item";
  if (t === "percentage" || t === "percent") return "percentage";
  if (t === "fixed" || t === "nominal" || t === "amount") return "fixed";
  if (freeItemName && String(freeItemName).trim()) return "free_item";
  if (discountValue > 0) return "fixed";
  return "none";
}

export function computeVoucherDiscount({
  discountType,
  discountValue,
  subtotal,
}: {
  discountType: "fixed" | "percentage" | "free_item" | "none";
  discountValue: number;
  subtotal: number;
}): number {
  const cleanSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));
  const val = Math.max(0, Number(discountValue) || 0);
  if (cleanSubtotal <= 0) return 0;

  if (discountType === "percentage") {
    const pct = Math.min(100, val);
    return Math.min(cleanSubtotal, Math.round(cleanSubtotal * (pct / 100)));
  }
  if (discountType === "fixed") {
    return Math.min(cleanSubtotal, Math.round(val));
  }
  // free_item atau none tidak memotong subtotal uang kas secara otomatis
  return 0;
}

function validateItemRestrictions({
  productId,
  category,
  items,
}: {
  productId?: string | null;
  category?: string | null;
  items?: VoucherItemInput[];
}) {
  const normalizedCategory = String(category || "").trim();
  const hasCategoryLimit =
    normalizedCategory !== "" &&
    normalizedCategory.toLowerCase() !== "semua" &&
    normalizedCategory.toLowerCase() !== "all";

  if (!productId && !hasCategoryLimit) return;
  if (!Array.isArray(items) || items.length === 0) {
    throw makeVoucherError(
      "Voucher ini hanya berlaku untuk menu tertentu, tetapi keranjang belanja masih kosong.",
      "VOUCHER_CART_EMPTY",
      400
    );
  }

  if (productId) {
    const hasProduct = items.some(
      (item) =>
        String(item.id ?? "") === String(productId) ||
        String(item.menu_id ?? "") === String(productId)
    );
    if (!hasProduct) {
      throw makeVoucherError(
        "Keranjang tidak berisi produk yang sesuai untuk voucher ini.",
        "VOUCHER_PRODUCT_MISMATCH",
        400
      );
    }
  }

  if (hasCategoryLimit) {
    const hasMatchingCategory = items.some(
      (item) => String(item.category || "").trim().toLowerCase() === normalizedCategory.toLowerCase()
    );
    const itemsHaveCategory = items.every((item) => item.category !== undefined && item.category !== null);
    if (itemsHaveCategory && !hasMatchingCategory) {
      throw makeVoucherError(
        `Voucher ini hanya berlaku untuk kategori '${normalizedCategory}'.`,
        "VOUCHER_CATEGORY_MISMATCH",
        400
      );
    }
  }
}

export async function resolveMemberVoucherByCode(
  executor: any,
  {
    code,
    userId,
    items,
    subtotal,
    forUpdate = false,
  }: {
    code: string;
    userId?: string | null;
    items?: VoucherItemInput[];
    subtotal?: number;
    forUpdate?: boolean;
  }
): Promise<ResolvedVoucher> {
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode) {
    throw makeVoucherError("Kode voucher wajib diisi.", "VOUCHER_CODE_REQUIRED", 400);
  }

  const lockClause = forUpdate ? " FOR UPDATE" : "";
  const orderAmt = Math.max(0, Math.round(Number(subtotal) || 0));

  // 1. Cek jalur Coin Promos (`user_vouchers`)
  const [uvRows]: any = await executor.query(
    `SELECT uv.id AS voucher_id, uv.voucher_code, uv.status, uv.user_id,
            cp.id AS promo_id, cp.title, cp.description, cp.is_active, cp.valid_until,
            cp.min_order, cp.discount_type, cp.discount_value, cp.free_item_name,
            cp.product_id, cp.category_id, cp.category,
            u.nama AS owner_name, u.phone AS owner_phone, u.email AS owner_email, u.email_verified_at,
            m.id AS member_id, m.member_code
     FROM user_vouchers uv
     JOIN coin_promos cp ON cp.id = uv.promo_id
     JOIN users u ON u.id = uv.user_id
     LEFT JOIN members m ON m.user_id = u.id
     WHERE UPPER(uv.voucher_code) = ?
     LIMIT 1${lockClause}`,
    [cleanCode]
  );

  if (uvRows.length > 0) {
    const v = uvRows[0];

    if (userId && String(v.user_id) !== String(userId)) {
      throw makeVoucherError(
        `Voucher ini milik member lain (${v.owner_name}), tidak dapat dipakai untuk member yang dipilih.`,
        "VOUCHER_OWNER_MISMATCH",
        403
      );
    }
    if (v.email_verified_at === null) {
      throw makeVoucherError(
        "Email pemilik voucher belum terverifikasi. Harap verifikasi OTP email sebelum menukarkan voucher.",
        "EMAIL_NOT_VERIFIED",
        403
      );
    }
    if (String(v.status || "").toLowerCase() !== "unused") {
      throw makeVoucherError("Voucher ini sudah pernah digunakan.", "VOUCHER_ALREADY_USED", 409);
    }
    if (!v.is_active) {
      throw makeVoucherError("Promo terkait voucher ini sedang dinonaktifkan.", "VOUCHER_INACTIVE", 400);
    }
    if (v.valid_until && new Date(v.valid_until) < new Date()) {
      throw makeVoucherError("Voucher ini sudah kedaluwarsa.", "VOUCHER_EXPIRED", 400);
    }

    const minOrder = Math.max(0, Number(v.min_order || 0));
    if (subtotal !== undefined && orderAmt < minOrder) {
      throw makeVoucherError(
        `Minimal pembelian untuk voucher ini adalah Rp ${minOrder.toLocaleString("id-ID")}.`,
        "VOUCHER_MIN_ORDER",
        400
      );
    }

    if (items !== undefined) {
      validateItemRestrictions({
        productId: v.product_id,
        category: v.category,
        items,
      });
    }

    const discountValue = Number(v.discount_value || 0);
    const discountType = normalizeDiscountType(v.discount_type, discountValue, v.free_item_name);
    const isFreeItem = discountType === "free_item";
    const computedDiscount = computeVoucherDiscount({
      discountType,
      discountValue,
      subtotal: orderAmt,
    });

    return {
      valid: true,
      source: "user_vouchers",
      voucher_id: v.voucher_id,
      code: v.voucher_code,
      title: v.title,
      description: v.description || null,
      discount_type: discountType,
      discount_value: discountValue,
      min_order: minOrder,
      computed_discount: computedDiscount,
      final_price: Math.max(0, orderAmt - computedDiscount),
      is_free_item: isFreeItem,
      free_item_name: v.free_item_name || (isFreeItem ? v.title : null),
      expires_at: v.valid_until || null,
      owner: {
        user_id: v.user_id,
        member_id: v.member_id || null,
        member_code: v.member_code || null,
        nama: v.owner_name,
        phone: v.owner_phone || null,
        email: v.owner_email || null,
        email_verified_at: v.email_verified_at || null,
      },
    };
  }

  // 2. Cek jalur Loyalty Rewards (`redemptions`)
  const [redRows]: any = await executor.query(
    `SELECT r.id AS voucher_id, r.redemption_code, r.status, r.expires_at,
            rw.id AS reward_id, rw.name AS title, rw.description, rw.discount_type, rw.discount_value,
            m.id AS member_id, m.member_code,
            u.id AS user_id, u.nama AS owner_name, u.phone AS owner_phone, u.email AS owner_email, u.email_verified_at
     FROM redemptions r
     JOIN rewards rw ON rw.id = r.reward_id
     JOIN members m ON m.id = r.member_id
     JOIN users u ON u.id = m.user_id
     WHERE UPPER(r.redemption_code) = ?
     LIMIT 1${lockClause}`,
    [cleanCode]
  );

  if (redRows.length === 0) {
    throw makeVoucherError("Kode voucher atau reward tidak ditemukan.", "VOUCHER_NOT_FOUND", 404);
  }

  const r = redRows[0];

  if (userId && String(r.user_id) !== String(userId)) {
    throw makeVoucherError(
      `Voucher reward ini milik member lain (${r.owner_name}), tidak dapat dipakai untuk member yang dipilih.`,
      "VOUCHER_OWNER_MISMATCH",
      403
    );
  }
  if (r.email_verified_at === null) {
    throw makeVoucherError(
      "Email pemilik voucher belum terverifikasi. Harap verifikasi OTP email sebelum menukarkan voucher.",
      "EMAIL_NOT_VERIFIED",
      403
    );
  }

  const statusUpper = String(r.status || "").toUpperCase();
  if (statusUpper === "FULFILLED") {
    throw makeVoucherError("Voucher reward ini sudah pernah digunakan.", "VOUCHER_ALREADY_USED", 409);
  }
  if (statusUpper === "CANCELLED") {
    throw makeVoucherError("Voucher reward ini telah dibatalkan.", "VOUCHER_CANCELLED", 400);
  }
  if (statusUpper === "EXPIRED" || (r.expires_at && new Date(r.expires_at) < new Date())) {
    throw makeVoucherError("Voucher reward ini sudah kedaluwarsa.", "VOUCHER_EXPIRED", 400);
  }

  const discountValue = Number(r.discount_value || 0);
  const discountType = normalizeDiscountType(r.discount_type, discountValue, null);
  const isFreeItem = discountType === "free_item";
  const computedDiscount = computeVoucherDiscount({
    discountType,
    discountValue,
    subtotal: orderAmt,
  });

  return {
    valid: true,
    source: "redemptions",
    voucher_id: r.voucher_id,
    code: r.redemption_code,
    title: r.title,
    description: r.description || null,
    discount_type: discountType,
    discount_value: discountValue,
    min_order: 0,
    computed_discount: computedDiscount,
    final_price: Math.max(0, orderAmt - computedDiscount),
    is_free_item: isFreeItem,
    free_item_name: isFreeItem ? r.title : null,
    expires_at: r.expires_at || null,
    owner: {
      user_id: r.user_id,
      member_id: r.member_id,
      member_code: r.member_code,
      nama: r.owner_name,
      phone: r.owner_phone || null,
      email: r.owner_email || null,
      email_verified_at: r.email_verified_at || null,
    },
  };
}

export async function consumeResolvedVoucher(
  connection: PoolConnection | any,
  {
    source,
    voucherId,
    staffId,
  }: {
    source: VoucherSource;
    voucherId: string;
    staffId?: string | null;
  }
) {
  if (source === "user_vouchers") {
    const [result]: any = await connection.query(
      "UPDATE user_vouchers SET status = 'used' WHERE id = ? AND status = 'unused'",
      [voucherId]
    );
    if (!result?.affectedRows) {
      throw makeVoucherError("Voucher gagal dikunci karena sudah digunakan.", "VOUCHER_ALREADY_USED", 409);
    }
    return;
  }

  const [result]: any = await connection.query(
    `UPDATE redemptions
     SET status = 'FULFILLED', fulfilled_at = NOW(), fulfilled_by_staff_id = ?, updated_at = NOW()
     WHERE id = ? AND status = 'REDEEMED'`,
    [staffId || null, voucherId]
  );
  if (!result?.affectedRows) {
    throw makeVoucherError("Voucher reward gagal dikunci karena sudah digunakan.", "VOUCHER_ALREADY_USED", 409);
  }
}

export async function restoreOrderVoucher(
  connection: PoolConnection | any,
  {
    voucherSource,
    voucherId,
  }: {
    voucherSource: string | null | undefined;
    voucherId: string | null | undefined;
  }
): Promise<boolean> {
  if (!voucherSource || !voucherId) return false;
  if (voucherSource === "user_vouchers") {
    const [result]: any = await connection.query(
      "UPDATE user_vouchers SET status = 'unused' WHERE id = ? AND status = 'used'",
      [voucherId]
    );
    return Number(result?.affectedRows || 0) > 0;
  }
  if (voucherSource === "redemptions") {
    const [result]: any = await connection.query(
      "UPDATE redemptions SET status = 'REDEEMED', fulfilled_at = NULL, fulfilled_by_staff_id = NULL, updated_at = NOW() WHERE id = ? AND status = 'FULFILLED'",
      [voucherId]
    );
    return Number(result?.affectedRows || 0) > 0;
  }
  return false;
}
