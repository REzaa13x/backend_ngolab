import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { addAuditLog, db } from '../db/db.js';
import { AuthenticatedRequest, requireRoles } from '../middleware/authSession.js';
import {
  PREDICTION_HORIZON_DAYS, PredictionResult, PredictionSetupError,
  buildPredictionInput, pickPotentialProducts, runPredictionModel,
} from '../lib/salesPrediction.js';
import { localMenuImage, renderProductPoster } from '../lib/productBroadcast.js';
import { reportDateInJakarta } from '../lib/reporting.js';

const router = Router();
router.use(requireRoles('Super Admin'));

const PLAYLIST_NAME = 'Produk Potensial (Prediksi AI)';
const MAX_BROADCAST = 10;
const TENANT_NAMES: Record<string, string> = { ngolab: 'Ngolab', coworking: 'Coworking' };
const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'digital-board');

let running = false;
let broadcasting = false;
let lastAutomaticDate = '';

const actorName = (req: Request) => (req as AuthenticatedRequest).auth?.name || 'Admin';
const sendError = (res: Response, error: any, message: string) => {
  if (error instanceof PredictionSetupError) return res.status(503).json({ message: error.message });
  console.error(message, error);
  return res.status(500).json({ message });
};

async function executePrediction(trigger: 'manual' | 'otomatis', actor: string): Promise<PredictionResult> {
  const yesterday = reportDateInJakarta(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const [menus]: any = await db.query('SELECT id, name, outlet, price FROM menus WHERE is_active = 1');
  // Pesanan simulasi (SIM-) tidak ikut dilatih karena bukan penjualan sungguhan.
  const [rows]: any = await db.query(
    `SELECT oi.menu_id, COALESCE(oi.item_name, oi.menu_name) AS item_name,
            DATE_FORMAT(o.created_at, '%Y-%m-%d') AS date, SUM(oi.quantity) AS qty
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE o.payment_status = 'lunas' AND LOWER(o.status) <> 'dibatalkan'
       AND COALESCE(o.external_id, '') NOT LIKE 'SIM-%'
       AND o.created_at >= DATE_SUB(CURDATE(), INTERVAL 365 DAY)
     GROUP BY 1, 2, 3`
  );
  const result = await runPredictionModel(buildPredictionInput(menus, rows, yesterday));
  if (result.status !== 'selesai') return result;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [run]: any = await connection.query(
      `INSERT INTO sales_prediction_runs
       (trigger_type, created_by, data_from, data_to, sales_days, metrics_json, forecast_from, forecast_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [trigger, actor, result.data_dari, result.data_sampai, result.hari_penjualan,
        JSON.stringify(result.metrik), result.prediksi_dari, result.prediksi_sampai]
    );
    if (result.produk!.length) {
      await connection.query(
        `INSERT INTO product_recommendations
         (run_id, menu_id, predicted_units, rf_units, xgb_units, predicted_revenue, last_week_units) VALUES ?`,
        [result.produk!.map(p => [run.insertId, p.menu_id, p.prediksi_unit, p.random_forest, p.xgboost, p.prediksi_pendapatan, p.unit_7_hari_terakhir])]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return result;
}

export async function runDailyPrediction() {
  const date = reportDateInJakarta(new Date());
  if (running || lastAutomaticDate === date) return;
  running = true;
  lastAutomaticDate = date;
  try {
    const [today]: any = await db.query("SELECT id FROM sales_prediction_runs WHERE trigger_type = 'otomatis' AND created_at >= CURDATE() LIMIT 1");
    if (!today.length) await executePrediction('otomatis', 'Sistem');
  } catch (error: any) {
    console.warn('Prediksi harian dilewati:', error.message);
  } finally {
    running = false;
  }
}

async function loadLatest() {
  const [runs]: any = await db.query(
    `SELECT id, trigger_type, created_by, sales_days, metrics_json, created_at,
            DATE_FORMAT(data_from, '%Y-%m-%d') AS data_from, DATE_FORMAT(data_to, '%Y-%m-%d') AS data_to,
            DATE_FORMAT(forecast_from, '%Y-%m-%d') AS forecast_from, DATE_FORMAT(forecast_to, '%Y-%m-%d') AS forecast_to
     FROM sales_prediction_runs ORDER BY id DESC LIMIT 1`
  );
  const [broadcasts]: any = await db.query(
    `SELECT pb.menu_id, pb.media_id, m.title, m.file_url, pb.ends_at, (bm.in_stock = 1 AND bm.is_active = 1 AND m.is_active = 1) AS tampil
     FROM product_broadcasts pb
     JOIN media_files m ON m.id = pb.media_id
     LEFT JOIN menus bm ON BINARY bm.id = BINARY pb.menu_id
     WHERE pb.is_active = 1 AND pb.ends_at >= NOW() ORDER BY pb.id`
  );
  const siaran = broadcasts.map((row: any) => ({ ...row, tampil: Boolean(row.tampil) }));
  if (!runs.length) return { run: null, produk: [], siaran };
  const { metrics_json, ...run } = runs[0];
  const [rows]: any = await db.query(
    `SELECT r.*, m.name, m.category, m.outlet, m.price, (m.in_stock = 1 AND m.is_active = 1) AS available
     FROM product_recommendations r JOIN menus m ON BINARY m.id = BINARY r.menu_id WHERE r.run_id = ?`,
    [run.id]
  );
  const produk = pickPotentialProducts(rows.map((row: any) => ({
    menu_id: row.menu_id, name: row.name, category: row.category, outlet: row.outlet, price: Number(row.price),
    tersedia: Boolean(row.available), prediksi_unit: Number(row.predicted_units), random_forest: Number(row.rf_units),
    xgboost: Number(row.xgb_units), prediksi_pendapatan: Number(row.predicted_revenue), unit_7_hari_terakhir: Number(row.last_week_units),
  })));
  return { run: { ...run, metrik: JSON.parse(metrics_json) }, produk, siaran };
}

router.get('/latest', async (_req, res) => {
  try {
    res.json(await loadLatest());
  } catch (error) {
    sendError(res, error, 'Gagal mengambil hasil prediksi');
  }
});

router.post('/run', async (req, res) => {
  if (running) return res.status(409).json({ message: 'Prediksi sedang berjalan. Tunggu sebentar.' });
  running = true;
  try {
    const result = await executePrediction('manual', actorName(req));
    if (result.status === 'data_kurang') {
      return res.status(422).json({
        code: 'DATA_KURANG', hari_penjualan: result.hari_penjualan, minimum_hari: result.minimum_hari,
        message: `Data penjualan belum cukup untuk melatih model: baru ${result.hari_penjualan} dari minimal ${result.minimum_hari} hari berjualan.`,
      });
    }
    await addAuditLog(actorName(req), 'RUN_SALES_PREDICTION', `${result.produk!.length} produk`, 'success', req.ip);
    res.json(await loadLatest());
  } catch (error) {
    sendError(res, error, 'Gagal menjalankan prediksi penjualan');
  } finally {
    running = false;
  }
});

// Menonaktifkan siaran prediksi yang sedang berjalan beserta jadwal dan medianya.
async function stopBroadcasts(connection: any) {
  await connection.query(
    `UPDATE media_files m JOIN product_broadcasts pb ON pb.media_id = m.id SET m.is_active = 0 WHERE pb.is_active = 1`
  );
  await connection.query(
    `UPDATE schedules s JOIN product_broadcasts pb ON pb.schedule_id = s.id SET s.is_active = 0 WHERE pb.is_active = 1`
  );
  const [result]: any = await connection.query('UPDATE product_broadcasts SET is_active = 0 WHERE is_active = 1');
  return result.affectedRows as number;
}

// Admin mengonfirmasi produk hasil prediksi, lalu poster dan jadwal tayangnya dibuat otomatis.
router.post('/broadcast', async (req, res) => {
  const ids: string[] = Array.isArray(req.body?.menu_ids) ? [...new Set<string>(req.body.menu_ids.map(String))] : [];
  if (!ids.length || ids.length > MAX_BROADCAST) return res.status(400).json({ message: `Pilih 1 sampai ${MAX_BROADCAST} produk.` });
  if (broadcasting) return res.status(409).json({ message: 'Siaran sedang diproses. Tunggu sebentar.' });
  broadcasting = true;
  const files: string[] = [];
  let connection: any;
  try {
    const [runs]: any = await db.query('SELECT MAX(id) AS id FROM sales_prediction_runs');
    const runId = runs[0]?.id;
    if (!runId) return res.status(409).json({ message: 'Jalankan prediksi terlebih dahulu.' });
    const [menus]: any = await db.query(
      `SELECT m.id, m.name, m.price, m.outlet, m.image_url FROM product_recommendations r
       JOIN menus m ON BINARY m.id = BINARY r.menu_id
       WHERE r.run_id = ? AND r.menu_id IN (?) AND m.is_active = 1 AND m.in_stock = 1
       ORDER BY r.predicted_units DESC`,
      [runId, ids]
    );
    if (menus.length !== ids.length) {
      return res.status(409).json({ message: 'Ada produk yang sudah tidak tersedia. Muat ulang halaman, lalu pilih kembali.' });
    }

    await fs.mkdir(uploadDir, { recursive: true });
    const posters: { menu: any; name: string; file: string; size: number }[] = [];
    for (const menu of menus) {
      const poster = await renderProductPoster({
        name: menu.name, price: Number(menu.price), tenant: TENANT_NAMES[menu.outlet] || menu.outlet, image: localMenuImage(menu.image_url),
      });
      const name = `prediksi-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
      const file = path.join(uploadDir, name);
      await fs.writeFile(file, poster);
      files.push(file);
      posters.push({ menu, name, file, size: poster.length });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    await stopBroadcasts(connection);
    const [playlists]: any = await connection.query('SELECT id FROM playlists WHERE name = ? ORDER BY id LIMIT 1', [PLAYLIST_NAME]);
    let playlistId = playlists[0]?.id;
    if (playlistId) {
      await connection.query('UPDATE playlists SET is_active = 1, total_duration = ? WHERE id = ?', [posters.length * 10, playlistId]);
      await connection.query('DELETE FROM playlist_items WHERE playlist_id = ?', [playlistId]);
    } else {
      const [created]: any = await connection.query(
        'INSERT INTO playlists (name, description, is_default, loop_mode, total_duration) VALUES (?, ?, 0, 1, ?)',
        [PLAYLIST_NAME, 'Dibuat otomatis dari hasil prediksi penjualan', posters.length * 10]
      );
      playlistId = created.insertId;
    }
    const [schedule]: any = await connection.query(
      `INSERT INTO schedules (name, playlist_id, start_time, end_time, end_date, priority)
       VALUES (?, ?, '00:00:00', '23:59:59', DATE_ADD(CURDATE(), INTERVAL ? DAY), 1)`,
      [PLAYLIST_NAME, playlistId, PREDICTION_HORIZON_DAYS]
    );
    for (const [index, poster] of posters.entries()) {
      const [media]: any = await connection.query(
        `INSERT INTO media_files (title, description, file_name, file_path, file_url, file_size, file_type, mime_type, duration, width, height, uploaded_by)
         VALUES (?, 'Produk potensial hasil prediksi penjualan', ?, ?, ?, ?, 'image', 'image/jpeg', 10, 1920, 1080, 'Prediksi AI')`,
        [poster.menu.name, poster.name, poster.file, `/uploads/digital-board/${poster.name}`, poster.size]
      );
      await connection.query('INSERT INTO playlist_items (playlist_id, media_id, order_index) VALUES (?, ?, ?)', [playlistId, media.insertId, index]);
      await connection.query(
        `INSERT INTO product_broadcasts (run_id, menu_id, media_id, schedule_id, ends_at, created_by)
         VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY), ?)`,
        [runId, poster.menu.id, media.insertId, schedule.insertId, PREDICTION_HORIZON_DAYS, actorName(req)]
      );
    }
    await connection.commit();
    files.length = 0;
    await addAuditLog(actorName(req), 'BROADCAST_PRODUCTS', menus.map((menu: any) => menu.name).join(', ').slice(0, 200), 'success', req.ip);
    res.status(201).json(await loadLatest());
  } catch (error) {
    await connection?.rollback().catch(() => {});
    sendError(res, error, 'Gagal menyiarkan produk');
  } finally {
    // Poster yang tidak jadi dipakai (transaksi gagal) dihapus agar tidak menumpuk.
    await Promise.all(files.map(file => fs.unlink(file).catch(() => {})));
    connection?.release();
    broadcasting = false;
  }
});

router.delete('/broadcast', async (req, res) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const stopped = await stopBroadcasts(connection);
    await connection.commit();
    if (stopped) await addAuditLog(actorName(req), 'STOP_PRODUCT_BROADCAST', `${stopped} produk`, 'info', req.ip);
    res.json(await loadLatest());
  } catch (error) {
    await connection.rollback().catch(() => {});
    sendError(res, error, 'Gagal menghentikan siaran');
  } finally {
    connection.release();
  }
});

export default router;
