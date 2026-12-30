import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

export const PREDICTION_HORIZON_DAYS = 7;
export const RECOMMENDATIONS_PER_TENANT = 3;

export interface PredictionMenu { id: string; name: string; outlet: string; price: number }
export interface SalesItemRow { menu_id: string | null; item_name: string | null; date: string; qty: number | string }

export interface ModelScore { mae: number; rmse: number; wape: number | null; r2: number | null }
export interface PredictedProduct {
  menu_id: string;
  prediksi_unit: number;
  random_forest: number;
  xgboost: number;
  prediksi_pendapatan: number;
  unit_7_hari_terakhir: number;
  harian: { tanggal: string; unit: number }[];
}
export interface PredictionResult {
  status: 'selesai' | 'data_kurang';
  hari_penjualan: number;
  minimum_hari: number;
  data_dari: string | null;
  data_sampai: string | null;
  prediksi_dari?: string | null;
  prediksi_sampai?: string | null;
  metrik?: {
    random_forest: ModelScore; xgboost: ModelScore; ensemble: ModelScore; pembanding_rata_rata: ModelScore;
    baris_latih: number; baris_uji: number; uji_dari: string; uji_sampai: string; lebih_baik_dari_rata_rata: boolean;
  };
  produk?: PredictedProduct[];
  produk_dilewati?: string[];
}

const normalizeName = (value: unknown) => String(value ?? '').trim().toLowerCase();

// Item lama bisa tidak punya menu_id; dicocokkan lewat nama hanya bila nama itu dimiliki satu menu,
// agar penjualan tidak masuk ke tenant yang salah.
export function buildPredictionInput(menus: PredictionMenu[], rows: SalesItemRow[], asOf: string) {
  const ids = new Set(menus.map(menu => String(menu.id)));
  const byName = new Map<string, string | null>();
  for (const menu of menus) {
    const name = normalizeName(menu.name);
    byName.set(name, byName.has(name) ? null : String(menu.id));
  }
  return {
    as_of: asOf,
    horizon: PREDICTION_HORIZON_DAYS,
    menus: menus.map(menu => ({ id: String(menu.id), outlet: menu.outlet, price: Number(menu.price) || 0 })),
    sales: rows.map(row => {
      const direct = row.menu_id !== null && ids.has(String(row.menu_id)) ? String(row.menu_id) : null;
      return { menu_id: direct ?? byName.get(normalizeName(row.item_name)) ?? '', date: row.date, qty: Number(row.qty) || 0 };
    }),
  };
}

// Produk potensial = prediksi unit tertinggi pada tiap tenant, hanya dari menu yang sedang tersedia.
export function pickPotentialProducts<T extends { outlet: string; prediksi_unit: number; tersedia: boolean }>(
  products: T[], perTenant = RECOMMENDATIONS_PER_TENANT,
): (T & { potensial: boolean })[] {
  const used = new Map<string, number>();
  return [...products].sort((a, b) => b.prediksi_unit - a.prediksi_unit).map(product => {
    const count = used.get(product.outlet) ?? 0;
    const potensial = product.tersedia && product.prediksi_unit > 0 && count < perTenant;
    if (potensial) used.set(product.outlet, count + 1);
    return { ...product, potensial };
  });
}

export class PredictionSetupError extends Error {}

export function resolvePython(root = process.cwd()): string {
  if (process.env.PREDICTION_PYTHON) return process.env.PREDICTION_PYTHON;
  const local = process.platform === 'win32'
    ? path.join(root, 'ml', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'ml', '.venv', 'bin', 'python');
  if (fs.existsSync(local)) return local;
  throw new PredictionSetupError('Python untuk prediksi belum terpasang. Ikuti langkah di ml/README.md.');
}

export function runPredictionModel(input: unknown, timeoutMs = 120_000): Promise<PredictionResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(resolvePython(), [path.join(process.cwd(), 'ml', 'predict_sales.py')], { windowsHide: true, timeout: timeoutMs });
    let output = '';
    let errors = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { errors += chunk; });
    child.on('error', error => reject(new PredictionSetupError(`Python tidak dapat dijalankan: ${error.message}`)));
    child.on('close', code => {
      if (code !== 0) {
        console.error('Model prediksi gagal:', errors.slice(-2000));
        return reject(errors.includes('ModuleNotFoundError')
          ? new PredictionSetupError('Pustaka Python belum lengkap. Ikuti langkah di ml/README.md.')
          : new Error('Model prediksi gagal dijalankan. Lihat log server.'));
      }
      try { resolve(JSON.parse(output)); } catch { reject(new Error('Keluaran model prediksi tidak valid.')); }
    });
    // Proses bisa mati sebelum stdin selesai ditulis; penyebabnya sudah dilaporkan lewat 'close'.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
