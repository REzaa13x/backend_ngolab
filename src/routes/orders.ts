import { normalizeOrderCreatedAt } from "../lib/orderTimestamp.js";
import { RETAIL_UNLIMITED_SQL } from '../lib/menuAvailability.js';
import { Router, Request, Response } from "express";
import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import multer from "multer";
import { db, addAuditLog } from "../db/db.js";
import { requireApiKeyScope } from "../middleware/authApiKey.js";
import { canUseGenericOrderStatus } from "../lib/preorderRules.js";
import { bulkCompleteMessage, normalizeBulkStatuses, planBulkComplete } from "../lib/bulkComplete.js";
import { getVerifiedActor, requireRoles } from "../middleware/authSession.js";
import { consumeInventoryForOrder, emitInventoryChanges, restoreInventoryForOrder } from "../lib/inventoryDb.js";
import { awardOrderPoints } from "../lib/loyaltyHelper.js";
import { consumeResolvedVoucher, resolveMemberVoucherByCode, restoreOrderVoucher } from "../lib/voucherResolver.js";
import { formatPublicQueueOrder } from "../lib/quickRegisterHelper.js";
import { buildOrderItemInsert, externalOrderPaymentState, normalizeExternalOrderItems, orderItemColumnNames } from "../lib/orderItems.js";
import {
  buildPaymentProofFile,
  buildPaymentProofSuccessResponse,
  paymentProofErrorResponse,
  paymentProofPathFromUrl,
  paymentProofStorageDir,
  paymentProofUrlCandidates,
  assertPaymentProofUploadAllowed,
  assertPaymentVerificationAllowed,
  apiClientOwnsOrder,
  persistPaymentProofReplacement,
  removePaymentProofFile,
} from "../lib/paymentProof.js";

const router = Router();
// Support = pramusaji/waiters: boleh lihat antrean dapur, buat pesanan manual, ubah status pesanan.
// Verifikasi pembayaran tetap hanya Super Admin & Kasir.
const requireOrderStaff = requireRoles('Super Admin', 'Kasir', 'Koki', 'Support');
const requirePaymentStaff = requireRoles('Super Admin', 'Kasir');

function notifyQueueDisplay(io: any, outlet?: string | null) {
  if (!io || typeof io.of !== 'function') return;
  io.of('/display').emit('queue:updated', {
    outlet: outlet === 'coworking' ? 'coworking' : outlet === 'ngolab' ? 'ngolab' : 'all',
    updatedAt: Date.now(),
  });
}
const paymentProofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
});

// ==========================================
// 1. ORDERS API
// ==========================================

// Foto menu untuk sebuah item pesanan. Sebagian pesanan menyimpan menu_id berprefiks 'ext-'
// (dari integrasi luar) sehingga pencocokan lewat id gagal; nama menu dipakai sebagai cadangan.
const ORDER_ITEM_IMAGE_SQL = `
  SELECT oi.*, COALESCE(
    (SELECT m.image_url FROM menus m WHERE m.id = oi.menu_id AND m.outlet = ? LIMIT 1),
    (SELECT m.image_url FROM menus m WHERE m.name = COALESCE(oi.item_name, oi.menu_name) AND m.outlet = ? LIMIT 1)
  ) AS menu_image
  FROM order_items oi
  WHERE oi.order_id = ?
`;

// GET /api/orders — Ambil semua pesanan
router.get("/", requireOrderStaff, async (_req: Request, res: Response) => {
  try {
    const [orders]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders ORDER BY created_at DESC");
    
    // Ambil item untuk setiap order
    for (const order of orders) {
      const outlet = order.outlet === 'coworking' ? 'coworking' : 'ngolab';
      const [items]: any = await db.query(ORDER_ITEM_IMAGE_SQL, [outlet, outlet, order.id]);
      order.items = items.map((i: any) => ({
        id: i.menu_id || i.id,
        name: i.item_name || i.menu_name,
        quantity: i.quantity,
        price: i.price,
        image: i.menu_image || null
      }));
    }
    
    res.json(orders.map(normalizeOrderCreatedAt));
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil pesanan", error: err.message });
  }
});

// GET /api/orders/smart-tag — Riwayat pesanan Ngolab dari Smart Tag, diproksikan server-side.
// ponytail: proxy ini ada supaya browser tidak lagi memanggil IP LAN (192.168.1.11) yang tidak
// bisa dijangkau dari internet. Tidak ada cache/retry; tambah kalau trafiknya sudah besar.
router.get('/smart-tag', requireOrderStaff, async (_req: Request, res: Response) => {
  const base = (process.env.SMART_TAG_API_URL || 'https://smarttag.ngolab.online').replace(/\/$/, '');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(`${base}/api/orders`, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 Tangolab-Ngolab-Integration' }
    });
    clearTimeout(timer);
    if (!response.ok) {
      return res.status(502).json({ message: 'Smart Tag tidak merespons', upstreamStatus: response.status });
    }
    const data: any = await response.json();
    res.json(Array.isArray(data) ? data : []);
  } catch (err: any) {
    res.status(502).json({ message: 'Gagal menghubungi Smart Tag', error: err.message });
  }
});

// GET /api/orders/kds — Ambil pesanan untuk Kitchen Display
router.get("/kds", requireOrderStaff, async (req: Request, res: Response) => {
  try {
    const outlet = String(req.query.outlet || 'ngolab');
    if (outlet !== 'ngolab' && outlet !== 'coworking') {
      return res.status(400).json({ message: 'Outlet tidak valid' });
    }
    const [orders]: any = await db.query(
      `SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders
       WHERE outlet = ?
         AND LOWER(status) IN ('menunggu', 'sedang_diproses', 'siap')
         AND (
           (order_type = 'regular')
           OR
           (order_type = 'preorder' AND fulfillment_at <= NOW())
         )
       ORDER BY COALESCE(fulfillment_at, created_at) ASC`,
      [outlet]
    );
    
    for (const order of orders) {
      const [items]: any = await db.query(ORDER_ITEM_IMAGE_SQL, [outlet, outlet, order.id]);
      order.items = items.map((i: any) => ({
        id: i.menu_id || i.id,
        name: i.item_name || i.menu_name,
        quantity: i.quantity,
        price: i.price,
        image: i.menu_image || null
      }));
    }
    
    res.json(orders.map(normalizeOrderCreatedAt));
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil pesanan KDS", error: err.message });
  }
});

// GET /api/orders/kds/pending-count — Badge pesanan baru pada sidebar.
router.get('/kds/pending-count', requireOrderStaff, async (_req: Request, res: Response) => {
  try {
    const [rows]: any = await db.query(
      `SELECT outlet, COUNT(*) AS total
       FROM orders
       WHERE LOWER(status) = 'menunggu'
         AND (
           order_type = 'regular'
           OR (order_type = 'preorder' AND fulfillment_at <= NOW())
         )
       GROUP BY outlet`
    );
    const byOutlet = { ngolab: 0, coworking: 0 };
    rows.forEach((row: any) => {
      if (row.outlet === 'ngolab' || row.outlet === 'coworking') byOutlet[row.outlet] = Number(row.total);
    });
    res.json({ total: byOutlet.ngolab + byOutlet.coworking, byOutlet });
  } catch (error: any) {
    res.status(500).json({ message: 'Gagal mengambil jumlah pesanan dapur', error: error.message });
  }
});

// GET /api/orders/queue-status — Estimasi waktu tunggu dapur
router.get("/queue-status", async (_req: Request, res: Response) => {
  try {
    const [rows]: any = await db.query(
      "SELECT COUNT(*) as active_orders FROM orders WHERE status IN ('menunggu', 'sedang_diproses')"
    );
    const activeOrders = rows[0].active_orders;
    
    // Asumsi: 1 order butuh waktu 3 menit. Base time: 5 menit.
    const estimatedMinutes = 5 + (activeOrders * 3);

    res.json({
      active_orders: activeOrders,
      estimated_wait_time_minutes: estimatedMinutes,
      message: activeOrders > 5 ? "Dapur Sedang Sibuk" : "Normal"
    });
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil status antrean", error: err.message });
  }
});

// GET /api/orders/public-queue — Papan antrean publik non-sensitif untuk /queue-board dan /customer-display
router.get("/public-queue", async (req: Request, res: Response) => {
  try {
    const rawOutlet = String(req.query.outlet || '').trim().toLowerCase();
    const outletFilter = rawOutlet === 'ngolab' || rawOutlet === 'coworking' ? rawOutlet : null;

    let sql = `
      SELECT id, invoice_number, customer_name, status, outlet, order_type, created_at
      FROM orders
      WHERE LOWER(status) IN ('menunggu', 'sedang_diproses', 'siap')
        AND (order_type = 'regular' OR (order_type = 'preorder' AND fulfillment_at <= NOW()))
    `;
    const params: any[] = [];
    if (outletFilter) {
      sql += ` AND outlet = ?`;
      params.push(outletFilter);
    }
    sql += ` ORDER BY COALESCE(fulfillment_at, created_at) ASC LIMIT 40`;

    const [rows]: any = await db.query(sql, params);
    const formatted = (rows || []).map(formatPublicQueueOrder);

    res.json({
      outlet: outletFilter || 'all',
      preparing: formatted.filter((o: any) => o.status === 'menunggu' || o.status === 'sedang_diproses'),
      ready: formatted.filter((o: any) => o.status === 'siap'),
      updatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil papan antrean publik", error: err.message });
  }
});

// POST /api/orders/manual — Buat pesanan baru (dari admin/telp/kiosk)
router.post("/manual", requireOrderStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const { customer_name, items, payment_method, payment_status, source, user_id, voucher_code, amount_received } = req.body;

    if (!customer_name || !items || items.length === 0) {
      await connection.rollback();
      return res.status(400).json({ message: "Data pesanan tidak lengkap" });
    }

    let subtotalPrice = 0;
    const orderItems = items.map((item: any) => {
      subtotalPrice += (Number(item.price) * Number(item.quantity));
      return {
        menu_id: item.id || null,
        item_name: item.name,
        quantity: Number(item.quantity),
        price: Number(item.price),
        category: item.category || undefined,
      };
    });

    const auth = (req as any).auth;
    const createdByStaffId = auth?.id ? String(auth.id) : null;
    let effectiveUserId: string | null = user_id ? String(user_id) : null;
    let discountAmount = 0;
    let appliedVoucherCode: string | null = null;
    let appliedVoucherSource: 'user_vouchers' | 'redemptions' | null = null;
    let appliedVoucherId: string | null = null;

    if (voucher_code && String(voucher_code).trim()) {
      const itemsWithCategories = await Promise.all(
        orderItems.map(async (item: any) => {
          if (item.category !== undefined || !item.menu_id) {
            return { id: item.menu_id, menu_id: item.menu_id, name: item.item_name, category: item.category };
          }
          const [mRows]: any = await connection.query("SELECT category FROM menus WHERE id = ? LIMIT 1", [item.menu_id]);
          return {
            id: item.menu_id,
            menu_id: item.menu_id,
            name: item.item_name,
            category: mRows[0]?.category || undefined,
          };
        })
      );

      const resolvedVoucher = await resolveMemberVoucherByCode(connection, {
        code: String(voucher_code),
        userId: effectiveUserId || undefined,
        items: itemsWithCategories,
        subtotal: subtotalPrice,
        forUpdate: true,
      });

      if (!effectiveUserId) {
        effectiveUserId = resolvedVoucher.owner.user_id;
      }

      discountAmount = resolvedVoucher.computed_discount;
      appliedVoucherCode = resolvedVoucher.code;
      appliedVoucherSource = resolvedVoucher.source;
      appliedVoucherId = resolvedVoucher.voucher_id;

      await consumeResolvedVoucher(connection, {
        source: resolvedVoucher.source,
        voucherId: resolvedVoucher.voucher_id,
        staffId: createdByStaffId,
      });
    }

    const totalPrice = Math.max(0, subtotalPrice - discountAmount);
    const orderId = Date.now().toString();
    const invoiceNumber = `INV-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
    // Status 'menunggu' agar masuk ke KDS kolom "Pesanan Masuk" — koki yang akan memulai
    const status = 'menunggu';
    const finalPaymentStatus = payment_status || 'belum_bayar';
    const received = amount_received == null ? totalPrice : Number(amount_received);
    if (!Number.isFinite(received) || received < 0) { await connection.rollback(); return res.status(400).json({ message: 'Nominal uang diterima tidak valid.' }); }
    if (finalPaymentStatus === 'lunas' && payment_method === 'Tunai' && received < totalPrice) { await connection.rollback(); return res.status(400).json({ message: 'Uang diterima kurang dari total pembayaran.' }); }
    const amountPaid = finalPaymentStatus === 'lunas' ? received : 0;

    const finalOutlet = source === 'coworking' ? 'coworking' : 'ngolab';
    const finalSource = 'manual';

    await connection.query(
      `INSERT INTO orders (id, user_id, customer_name, invoice_number, total_price, subtotal_price, discount_amount, voucher_code, voucher_source, voucher_id, created_by_staff_id, status, payment_status, payment_method, amount_paid, external_id, source, outlet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        effectiveUserId,
        customer_name,
        invoiceNumber,
        totalPrice,
        subtotalPrice,
        discountAmount,
        appliedVoucherCode,
        appliedVoucherSource,
        appliedVoucherId,
        createdByStaffId,
        status,
        finalPaymentStatus,
        payment_method || 'Tunai',
        amountPaid,
        "MANUAL",
        finalSource,
        finalOutlet
      ]
    );

    const [orderItemColumns]: any = await connection.query('SHOW COLUMNS FROM order_items');
    const orderItemColumnSet = orderItemColumnNames(orderItemColumns);
    for (const item of orderItems) {
      const insert = buildOrderItemInsert(orderItemColumnSet, {
        orderId,
        menuId: item.menu_id,
        name: item.item_name,
        quantity: item.quantity,
        price: item.price,
      });
      await connection.query(insert.sql, insert.params);

      if (item.menu_id) {
        await connection.query(
          `UPDATE menus SET stock = GREATEST(stock - ?, 0) WHERE id = ? AND NOT ${RETAIL_UNLIMITED_SQL}`,
          [item.quantity, item.menu_id]
        );
        await connection.query(
          `UPDATE menus SET in_stock = 0 WHERE id = ? AND stock <= 0 AND NOT ${RETAIL_UNLIMITED_SQL}`,
          [item.menu_id]
        );
      }
    }

    const actor = getVerifiedActor(req);
    const inventoryChanges = await consumeInventoryForOrder(
      connection,
      orderId,
      orderItems.map((item: any) => ({ name: item.item_name, quantity: Number(item.quantity) })),
      finalOutlet,
      actor
    );
    
    let pointsEarned = 0;
    if (finalPaymentStatus === 'lunas' && effectiveUserId) {
      const awardResult = await awardOrderPoints(connection, { orderId, userId: effectiveUserId, userName: customer_name, invoiceNumber, totalPrice });
      pointsEarned = awardResult.earnedPoints;
    }
    
    await connection.commit();

    // Fetch the inserted order to return
    const [insertedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [orderId]);
    insertedOrder.forEach((row: any, index: number) => { insertedOrder[index] = normalizeOrderCreatedAt(row); });
    insertedOrder[0].items = orderItems.map((i: any) => ({
      id: i.menu_id, name: i.item_name, quantity: i.quantity, price: i.price
    }));

    // Log to security audit
    await addAuditLog(actor, "Buat Pesanan Manual", `${invoiceNumber} (${customer_name})`);

    const io = req.app.get('io');
    if (io) {
      io.emit("new_order", insertedOrder[0]);
      if (finalPaymentStatus === 'lunas') io.emit("order_updated", insertedOrder[0]);
      io.emit("stats_updated");
      emitInventoryChanges(io, inventoryChanges);
      notifyQueueDisplay(io, insertedOrder[0]?.outlet);
    }

    res.status(201).json({ ...insertedOrder[0], points_earned: pointsEarned, amount_received: amountPaid, change_amount: Math.max(0, amountPaid - totalPrice) });
  } catch (err: any) {
    await connection.rollback();
    res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : "Gagal membuat pesanan", ...(err.statusCode ? {} : { error: err.message }) });
  } finally {
    connection.release();
  }
});

// POST /api/orders/external — Endpoint Master untuk Aplikasi Eksternal (contoh: Smart Tag QR)
router.post("/external", requireApiKeyScope('orders:write'), async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const { customer_name, items, payment_method, total_price, external_id, source, payment_status } = req.body;

    if (!String(customer_name || '').trim()) {
      await connection.rollback();
      return res.status(400).json({ message: "Nama pelanggan wajib diisi" });
    }
    // Pesanan eksternal tidak boleh mengaku sudah dibayar. Menolak eksplisit lebih jelas bagi mitra
    // daripada diam-diam mengabaikan nilainya.
    const claimedPaymentStatus = String(payment_status || '').toLowerCase();
    if (claimedPaymentStatus && claimedPaymentStatus !== 'belum_bayar') {
      await connection.rollback();
      return res.status(400).json({
        message: "Pesanan eksternal selalu dimulai sebagai belum_bayar. Kirim bukti transfer melalui endpoint payment-proof.",
      });
    }
    let normalizedItems: ReturnType<typeof normalizeExternalOrderItems>;
    try {
      normalizedItems = normalizeExternalOrderItems(items);
    } catch (validationError: any) {
      await connection.rollback();
      return res.status(400).json({ message: validationError.message });
    }
    const normalizedTotalPrice = Number(total_price);
    if (!Number.isFinite(normalizedTotalPrice) || normalizedTotalPrice < 0) {
      await connection.rollback();
      return res.status(400).json({ message: 'Total harga harus berupa angka 0 atau lebih.' });
    }
    if (external_id) {
      const [existing]: any = await connection.query(
        'SELECT id, invoice_number FROM orders WHERE external_id = ? AND source = ? LIMIT 1',
        [external_id, source || 'ngolab']
      );
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ message: 'Pesanan external_id tersebut sudah pernah diterima', order_id: existing[0].id, invoice_number: existing[0].invoice_number });
      }
    }

    const orderId = Date.now().toString();
    const invoiceNumber = external_id || `EXT-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
    const paymentState = externalOrderPaymentState();
    const finalPaymentStatus = paymentState.paymentStatus;
    const status = paymentState.orderStatus;
    const amountPaid = paymentState.amountPaid;
    const finalSource = source || 'ngolab';
    const finalOutlet = source === 'coworking' ? 'coworking' : 'ngolab';
    const externalApiClientId = String((req as any).apiClient?.id ?? '');

    await connection.query(
      `INSERT INTO orders (id, user_id, customer_name, invoice_number, total_price, status, payment_status, payment_method, amount_paid, external_id, source, external_api_client_id, outlet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        paymentState.userId,
        String(customer_name).trim(), invoiceNumber, normalizedTotalPrice, status, finalPaymentStatus,
        payment_method || 'QRIS', amountPaid, external_id || "EXTERNAL", finalSource, externalApiClientId, finalOutlet
      ]
    );

    const [externalOrderItemColumns]: any = await connection.query('SHOW COLUMNS FROM order_items');
    const externalOrderItemColumnSet = orderItemColumnNames(externalOrderItemColumns);
    for (const item of normalizedItems) {
      const insert = buildOrderItemInsert(externalOrderItemColumnSet, {
        orderId,
        menuId: item.menuId,
        name: item.name,
        quantity: item.quantity,
        price: item.price,
      });
      await connection.query(insert.sql, insert.params);

      if (item.menuId) {
        await connection.query(
          `UPDATE menus SET stock = GREATEST(stock - ?, 0) WHERE id = ? AND outlet = ? AND NOT ${RETAIL_UNLIMITED_SQL}`,
          [item.quantity, item.menuId, finalOutlet]
        );
        await connection.query(
          `UPDATE menus SET in_stock = 0 WHERE id = ? AND outlet = ? AND stock <= 0 AND NOT ${RETAIL_UNLIMITED_SQL}`,
          [item.menuId, finalOutlet]
        );
      }
    }

    const inventoryActor = (req as any).apiClient?.name || 'Integrasi eksternal';
    const inventoryChanges = await consumeInventoryForOrder(
      connection,
      orderId,
      normalizedItems.map(item => ({ name: item.name, quantity: item.quantity })),
      finalOutlet,
      inventoryActor
    );
    
    await connection.commit();

    // Fetch the inserted order to return
    const [insertedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [orderId]);
    insertedOrder.forEach((row: any, index: number) => { insertedOrder[index] = normalizeOrderCreatedAt(row); });
    insertedOrder[0].items = normalizedItems.map(item => ({
      id: item.menuId,
      name: item.name,
      quantity: item.quantity,
      price: item.price,
    }));

    const io = req.app.get('io');
    if (io) {
      io.emit("new_order", insertedOrder[0]);
      io.emit("stats_updated");
      emitInventoryChanges(io, inventoryChanges);
      notifyQueueDisplay(io, insertedOrder[0]?.outlet);
    }

    res.status(201).json({ message: "Pesanan berhasil diterima", order: insertedOrder[0] });
  } catch (err: any) {
    await connection.rollback();
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    const reference = randomUUID();
    console.error(`External order failed [${reference}]`, err);
    res.status(500).json({ message: "Gagal memproses pesanan eksternal", reference });
  } finally {
    connection.release();
  }
});

// POST /api/orders/external/:id/payment-proof — Unggah bukti pembayaran dari aplikasi mitra.
router.post(
  "/external/:id/payment-proof",
  requireApiKeyScope('orders:write'),
  (req: Request, res: Response, next) => {
    paymentProofUpload.single('payment_proof')(req, res, error => {
      if (error instanceof multer.MulterError) {
        const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const message = error.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran bukti pembayaran maksimal 5 MB.'
          : 'Upload bukti pembayaran tidak valid.';
        return res.status(status).json({ message });
      }
      if (error) {
        console.error('Payment proof upload middleware failed', error);
        return res.status(500).json({ message: 'Gagal mengunggah bukti pembayaran.' });
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "File wajib dikirim pada field 'payment_proof'." });
      }

      const [orders]: any = await db.query(
        `SELECT id, invoice_number, payment_status, status, order_type, external_api_client_id,
                payment_proof_url, payment_proof
         FROM orders WHERE id = ? LIMIT 1`,
        [req.params.id]
      );
      if (!orders.length) return res.status(404).json({ message: 'Pesanan tidak ditemukan.' });
      const apiClientId = (req as any).apiClient?.id;
      if (orders[0].external_api_client_id === null || orders[0].external_api_client_id === undefined) {
        // Pesanan lama tanpa pencatat pemilik. Menebak pemiliknya akan membuka celah lintas mitra,
        // jadi permintaan ditolak dengan sebab yang eksplisit, bukan pesan kepemilikan yang menyesatkan.
        return res.status(409).json({
          message: 'Pesanan ini tidak memiliki pemilik API Key terdaftar. Bukti pembayaran harus diverifikasi melalui panel staf dengan bukti transfer manual.',
        });
      }
      if (!apiClientOwnsOrder(apiClientId, orders[0].external_api_client_id)) {
        return res.status(403).json({ message: 'API Key ini tidak memiliki pesanan tersebut.' });
      }
      let nextPaymentStatus: 'pending_verifikasi';
      try {
        nextPaymentStatus = assertPaymentProofUploadAllowed(orders[0]);
      } catch (statusError: any) {
        return res.status(409).json({ message: statusError.message });
      }

      const proof = await buildPaymentProofFile(req.file.buffer, randomUUID());
      const uploadDir = paymentProofStorageDir();
      await fs.mkdir(uploadDir, { recursive: true });
      const savedPath = path.join(uploadDir, proof.filename);
      const previousUrl = typeof orders[0].payment_proof_url === 'string' && orders[0].payment_proof_url
        ? orders[0].payment_proof_url
        : typeof orders[0].payment_proof === 'string' && orders[0].payment_proof
          ? orders[0].payment_proof
          : null;

      await persistPaymentProofReplacement({
        orderId: req.params.id,
        previousUrl,
        nextUrl: proof.publicUrl,
        nextPath: savedPath,
        previousPath: paymentProofPathFromUrl(previousUrl),
        buffer: req.file.buffer,
        writeFile: fs.writeFile,
        compareAndSwap: async (orderId, expectedUrl, nextUrl) => {
          const [result]: any = await db.query(
            `UPDATE orders
             SET payment_proof_url = ?, payment_proof = ?, payment_proof_uploaded_at = NOW(), payment_status = ?
             WHERE id = ?
               AND COALESCE(NULLIF(payment_proof_url, ''), NULLIF(payment_proof, '')) <=> ?
               AND external_api_client_id = ?
               AND order_type = 'regular'
               AND payment_status IN ('belum_bayar', 'pending_verifikasi')
               AND LOWER(status) <> 'dibatalkan'`,
            [nextUrl, nextUrl, nextPaymentStatus, orderId, expectedUrl, String(apiClientId)]
          );
          return result.affectedRows === 1;
        },
        deleteFile: fs.unlink,
        log: (message, error) => console.error(message, error),
      });

      const [updatedOrders]: any = await db.query('SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?', [req.params.id]);
      updatedOrders.forEach((row: any, index: number) => { updatedOrders[index] = normalizeOrderCreatedAt(row); });
      const updatedOrder = updatedOrders[0];
      const io = req.app.get('io');
      if (io) io.emit('order_updated', updatedOrder);

      res.json(buildPaymentProofSuccessResponse(updatedOrder));
    } catch (error: unknown) {
      const response = paymentProofErrorResponse(error);
      if (response.status === 500) {
        console.error(`Payment proof upload failed for order ${req.params.id}`, error);
      }
      res.status(response.status).json(response.body);
    }
  }
);

// GET /api/orders/external/history — Endpoint Riwayat untuk Aplikasi Eksternal (contoh: Smart Tag QR)
router.get("/external/history", requireApiKeyScope('orders:read'), async (req: Request, res: Response) => {
  try {
    const [orders]: any = await db.query(
      `SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE source IN ('ngolab', 'smart_tag_qr') ORDER BY created_at DESC LIMIT 100`
    );
    
    // Ambil item untuk setiap order
    for (const order of orders) {
      const [items]: any = await db.query("SELECT * FROM order_items WHERE order_id = ?", [order.id]);
      order.items = items.map((i: any) => ({
        id: i.menu_id || i.id,
        name: i.item_name || i.menu_name,
        quantity: i.quantity,
        price: i.price
      }));
    }
    
    res.json(orders.map(normalizeOrderCreatedAt));
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil riwayat transaksi", error: err.message });
  }
});

// GET /api/orders/external/incoming — Endpoint Pesanan Masuk untuk Aplikasi Eksternal (contoh: Smart Tag QR)
router.get("/external/incoming", requireApiKeyScope('orders:read'), async (req: Request, res: Response) => {
  try {
    const [orders]: any = await db.query(
      `SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE status IN ('menunggu', 'sedang_diproses', 'siap') ORDER BY created_at DESC`
    );
    
    // Ambil item untuk setiap order
    for (const order of orders) {
      const [items]: any = await db.query("SELECT * FROM order_items WHERE order_id = ?", [order.id]);
      order.items = items.map((i: any) => ({
        id: i.menu_id || i.id,
        name: i.item_name || i.menu_name,
        quantity: i.quantity,
        price: i.price
      }));
    }
    
    res.json(orders.map(normalizeOrderCreatedAt));
  } catch (err: any) {
    res.status(500).json({ message: "Gagal mengambil data pesanan masuk", error: err.message });
  }
});

// POST /api/orders/:id/verify — Verifikasi Pembayaran & Beri Cashback
router.post("/:id/verify", requirePaymentStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const { id } = req.params;

    const [orders]: any = await connection.query("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    if (!orders.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Pesanan tidak ditemukan" });
    }

    const order = orders[0];
    try {
      assertPaymentVerificationAllowed(order);
    } catch (statusError: any) {
      await connection.rollback();
      return res.status(409).json({ message: statusError.message });
    }

    const amountPaid = req.body.amount_paid || order.total_price;
    const paymentMethod = req.body.payment_method || order.payment_method || 'QRIS';

    // Status kembali ke 'menunggu' agar koki bisa melihat di kolom "Pesanan Masuk" KDS
    // Koki yang akan menggeser ke 'sedang_diproses' ketika mulai memasak
    await connection.query(
      "UPDATE orders SET payment_status = 'lunas', status = 'menunggu', amount_paid = ?, payment_method = ? WHERE id = ?",
      [amountPaid, paymentMethod, id]
    );

    // Koin Cashback Logic terpusat & Poin Loyalty (single source of truth via awardOrderPoints)
    let cashback = 0;
    if (order.user_id) {
      const [users]: any = await connection.query("SELECT nama FROM users WHERE id = ?", [order.user_id]);
      const userName = users && users.length > 0 ? users[0].nama : "Pelanggan";
      const awardResult = await awardOrderPoints(connection, { orderId: order.id, userId: order.user_id, userName, invoiceNumber: order.invoice_number, totalPrice: order.total_price });
      cashback = awardResult.earnedPoints;
    }

    await connection.commit();

    const [updatedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [id]);
    updatedOrder.forEach((row: any, index: number) => { updatedOrder[index] = normalizeOrderCreatedAt(row); });
    
    // Log to security audit
    const actor = getVerifiedActor(req);
    await addAuditLog(actor, "Verifikasi Pembayaran", `${order.invoice_number} (Lunas)`);

    const io = req.app.get('io');
    if (io) {
      io.emit("order_updated", updatedOrder[0]);
      io.emit("stats_updated");
      notifyQueueDisplay(io, updatedOrder[0]?.outlet);
    }

    res.json({ message: "Pesanan telah diverifikasi", order: updatedOrder[0], cashback });
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal verifikasi pesanan", error: err.message });
  } finally {
    connection.release();
  }
});

// POST /api/orders/:id/reject
router.post("/:id/reject", requirePaymentStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [orders]: any = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!orders.length) { await connection.rollback(); return res.status(404).json({ message: 'Pesanan tidak ditemukan' }); }
    try {
      assertPaymentVerificationAllowed(orders[0]);
    } catch (statusError: any) {
      await connection.rollback();
      return res.status(409).json({ message: statusError.message });
    }
    const actor = getVerifiedActor(req);
    const inventoryChanges = await restoreInventoryForOrder(connection, req.params.id, actor);
    if (orders[0].voucher_source && orders[0].voucher_id) {
      await restoreOrderVoucher(connection, {
        voucherSource: orders[0].voucher_source,
        voucherId: orders[0].voucher_id,
      });
    }
    await connection.query("UPDATE orders SET payment_status = 'ditolak', status = 'dibatalkan' WHERE id = ?", [req.params.id]);
    await connection.commit();
    const [updatedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [req.params.id]);
    updatedOrder.forEach((row: any, index: number) => { updatedOrder[index] = normalizeOrderCreatedAt(row); });
    await addAuditLog(actor, "Tolak Pesanan", `${updatedOrder[0].invoice_number} (Dibatalkan)`, "warning");

    const io = req.app.get('io');
    if (io) {
      io.emit("order_updated", updatedOrder[0]);
      io.emit("stats_updated");
      emitInventoryChanges(io, inventoryChanges);
      notifyQueueDisplay(io, updatedOrder[0]?.outlet);
    }
    res.json({ message: "Pesanan telah ditolak dan stok dikembalikan", order: updatedOrder[0] });
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal menolak pesanan", error: err.message });
  } finally {
    connection.release();
  }
});

// PATCH /api/orders/:id/payment-status — Ubah Status Pembayaran (belum_bayar, lunas)
router.patch("/:id/payment-status", requirePaymentStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const { id } = req.params;
    const { payment_status } = req.body;

    if (payment_status !== 'belum_bayar' && payment_status !== 'lunas') {
      await connection.rollback();
      return res.status(400).json({ message: "Status pembayaran tidak valid" });
    }

    const [orders]: any = await connection.query("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    if (!orders.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Pesanan tidak ditemukan" });
    }
    const order = orders[0];
    if (order.order_type === 'preorder') {
      await connection.rollback();
      return res.status(409).json({ message: 'Status pembayaran PO harus diubah melalui halaman Pesanan Pre-order' });
    }

    // Saat lunas: status 'menunggu' agar masuk ke kolom "Pesanan Masuk" di KDS
    // Koki yang akan menggeser ke 'sedang_diproses' lewat tombol "Mulai Masak"
    const status = payment_status === 'lunas' ? 'menunggu' : 'menunggu';
    const amountPaid = payment_status === 'lunas' ? order.total_price : 0;

    await connection.query(
      "UPDATE orders SET payment_status = ?, status = ?, amount_paid = ? WHERE id = ?",
      [payment_status, status, amountPaid, id]
    );

    let cashback = 0;
    if (payment_status === 'lunas' && order.payment_status !== 'lunas' && order.user_id) {
      const [users]: any = await connection.query("SELECT nama FROM users WHERE id = ?", [order.user_id]);
      const userName = users && users.length > 0 ? users[0].nama : "Pelanggan";
      const awardResult = await awardOrderPoints(connection, { orderId: order.id, userId: order.user_id, userName, invoiceNumber: order.invoice_number, totalPrice: order.total_price });
      cashback = awardResult.earnedPoints;
    }

    await connection.commit();

    const [updatedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [id]);
    updatedOrder.forEach((row: any, index: number) => { updatedOrder[index] = normalizeOrderCreatedAt(row); });
    
    // Log to security audit
    const actor = getVerifiedActor(req);
    await addAuditLog(actor, "Ubah Status Bayar", `${order.invoice_number} (${payment_status})`);

    const io = req.app.get('io');
    if (io && updatedOrder.length > 0) {
      io.emit("order_updated", updatedOrder[0]);
      io.emit("stats_updated");
      notifyQueueDisplay(io, updatedOrder[0]?.outlet);
    }

    res.json(updatedOrder[0]);
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal merubah status pembayaran", error: err.message });
  } finally {
    connection.release();
  }
});

// POST /api/orders/complete-all — tutup semua pesanan aktif yang sudah lunas.
// Dipakai tombol "Selesaikan Semua" di Verifikasi & Transaksi dan di layar
// dapur (KDS). Layar dapur mengirim `statuses` agar hanya kolom yang dipilih
// (mis. Sedang Dimasak + Siap Diambil) yang ditutup, bukan seluruh antrean.
// Dibatasi pada status berjalan, bukan pesanan batal/pre-order, dan baris
// dikunci FOR UPDATE supaya klik ganda tidak menyelesaikan pesanan baru yang
// masuk di tengah proses.
router.post("/complete-all", requireOrderStaff, async (req: Request, res: Response) => {
  const requestedOutlet = req.body?.outlet;
  const outlet = requestedOutlet === 'ngolab' || requestedOutlet === 'coworking' ? requestedOutlet : undefined;
  const paidOnly = req.body?.paid_only === false ? false : true;
  const requestedStatuses: string[] | undefined = Array.isArray(req.body?.statuses)
    ? req.body.statuses.map((status: any) => String(status))
    : undefined;
  const statuses = normalizeBulkStatuses(requestedStatuses);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const params: any[] = [];
    let query = `SELECT id, status, payment_status, order_type, preorder_status, outlet, invoice_number
                 FROM orders WHERE LOWER(status) IN ('menunggu', 'sedang_diproses', 'siap')`;
    if (outlet) { query += ' AND outlet = ?'; params.push(outlet); }
    query += ' FOR UPDATE';
    const [rows]: any = await connection.query(query, params);

    const plan = planBulkComplete(rows, { outlet, paidOnly, statuses });
    const ids = plan.completable.map(order => String(order.id));
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(', ');
      await connection.query(
        `UPDATE orders SET status = 'selesai' WHERE id IN (${placeholders}) AND LOWER(status) IN ('menunggu', 'sedang_diproses', 'siap')`,
        ids
      );
    }
    await connection.commit();

    const actor = getVerifiedActor(req);
    const message = bulkCompleteMessage(plan);
    if (ids.length) await addAuditLog(actor, "Selesaikan Semua Pesanan", message);

    const io = req.app.get('io');
    if (io) {
      if (ids.length) {
        const [updated]: any = await db.query(
          `SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id IN (${ids.map(() => '?').join(', ')})`,
          ids
        );
        updated.forEach((row: any) => io.emit("order_updated", normalizeOrderCreatedAt(row)));
      }
      io.emit("stats_updated");
      notifyQueueDisplay(io, outlet);
    }

    res.json({
      message,
      completed: ids.length,
      completed_ids: ids,
      skipped: plan.skipped,
      outlet: outlet ?? 'semua',
    });
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal menyelesaikan semua pesanan", error: err.message });
  } finally {
    connection.release();
  }
});

// PATCH /api/orders/:id/status — Ubah status pesanan
router.patch("/:id/status", requireOrderStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    const { status } = req.body;
    if (!['menunggu', 'sedang_diproses', 'siap', 'selesai', 'dibatalkan'].includes(status)) {
      return res.status(400).json({ message: 'Status pesanan tidak valid' });
    }
    await connection.beginTransaction();
    const [orders]: any = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!orders.length) { await connection.rollback(); return res.status(404).json({ message: 'Pesanan tidak ditemukan' }); }
    const identity = orders[0];
    if (!canUseGenericOrderStatus(identity, status)) {
      await connection.rollback();
      return res.status(409).json({ message: 'Status PO terminal atau pembatalan hanya dapat diubah melalui halaman Pesanan Pre-order' });
    }
    let inventoryChanges: any[] = [];
    if (identity.order_type === 'preorder') {
      const [result]: any = await connection.query(
        "UPDATE orders SET status = ? WHERE id = ? AND preorder_status = 'reserved'",
        [status, req.params.id]
      );
      if (!result.affectedRows) { await connection.rollback(); return res.status(409).json({ message: 'Status PO berubah; muat ulang sebelum mencoba lagi' }); }
    } else {
      if (status === 'dibatalkan') {
        inventoryChanges = await restoreInventoryForOrder(connection, req.params.id, getVerifiedActor(req));
        if (identity.voucher_source && identity.voucher_id && String(identity.payment_status || '').toLowerCase() !== 'lunas' && String(identity.status || '').toLowerCase() !== 'dibatalkan') {
          await restoreOrderVoucher(connection, {
            voucherSource: identity.voucher_source,
            voucherId: identity.voucher_id,
          });
        }
      }
      await connection.query("UPDATE orders SET status = ? WHERE id = ?", [status, req.params.id]);
    }
    await connection.commit();
    const [updatedOrder]: any = await db.query("SELECT *, UNIX_TIMESTAMP(created_at) AS created_at_epoch FROM orders WHERE id = ?", [req.params.id]);
    updatedOrder.forEach((row: any, index: number) => { updatedOrder[index] = normalizeOrderCreatedAt(row); });
    const actor = getVerifiedActor(req);
    await addAuditLog(actor, "Update Status Pesanan", `${updatedOrder[0].invoice_number} (${status})`);

    const io = req.app.get('io');
    if (io) {
      io.emit("order_updated", updatedOrder[0]);
      io.emit("stats_updated");
      emitInventoryChanges(io, inventoryChanges);
      notifyQueueDisplay(io, updatedOrder[0]?.outlet);
    }
    res.json(updatedOrder[0]);
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal merubah status pesanan", error: err.message });
  } finally {
    connection.release();
  }
});




// DELETE /api/orders/:id — Hapus Pesanan
router.delete("/:id", requirePaymentStaff, async (req: Request, res: Response) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    await connection.beginTransaction();
    const [orders]: any = await connection.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!orders.length) { await connection.rollback(); return res.status(404).json({ message: 'Pesanan tidak ditemukan' }); }
    if (orders[0].order_type === 'preorder') {
      await connection.rollback();
      return res.status(409).json({ message: 'Transaksi PO tidak boleh dihapus melalui endpoint pesanan umum' });
    }
    const actor = getVerifiedActor(req);
    const proofPaths = [...new Set(
      paymentProofUrlCandidates(orders[0])
        .map(url => paymentProofPathFromUrl(url))
        .filter((value): value is string => Boolean(value)),
    )];
    const inventoryChanges = await restoreInventoryForOrder(connection, id, actor);
    await connection.query("DELETE FROM order_items WHERE order_id = ?", [id]);
    await connection.query("DELETE FROM orders WHERE id = ?", [id]);
    await connection.commit();
    // Penghapusan file bersifat ireversibel, jadi dijalankan setelah commit berhasil. Bukti yang
    // gagal dihapus tetap tidak dapat diunduh karena server hanya menyajikan file yang masih
    // direferensikan pesanan; kegagalannya dicatat sebagai peringatan audit.
    const failedProofPaths: string[] = [];
    for (const proofPath of proofPaths) {
      const removed = await removePaymentProofFile(proofPath, (message, error) => console.error(message, error));
      if (!removed) failedProofPaths.push(proofPath);
    }
    if (failedProofPaths.length) {
      await addAuditLog(actor, "Bukti Pembayaran Yatim", `${orders[0].invoice_number} — gagal hapus: ${failedProofPaths.join(', ')}`, "warning");
    }
    await addAuditLog(actor, "Hapus Pesanan", `${orders[0].invoice_number}`, "warning");

    const io = req.app.get('io');
    if (io) {
      io.emit("stats_updated");
      emitInventoryChanges(io, inventoryChanges);
    }
    res.json({ message: "Pesanan dihapus dan stok dikembalikan" });
  } catch (err: any) {
    await connection.rollback();
    res.status(500).json({ message: "Gagal menghapus pesanan", error: err.message });
  } finally {
    connection.release();
  }
});

export default router;
