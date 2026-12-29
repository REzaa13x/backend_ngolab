import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { buildPredictionInput, pickPotentialProducts, resolvePython, runPredictionModel } from '../src/lib/salesPrediction.js';
import { localMenuImage, renderProductPoster, wrapTitle } from '../src/lib/productBroadcast.js';

const menus = [
  { id: 'a', name: 'Ayam Bakar', outlet: 'ngolab', price: 20000 },
  { id: 'b', name: 'Es Teh', outlet: 'coworking', price: 5000 },
  { id: 'c', name: 'Es Teh', outlet: 'ngolab', price: 5000 },
];

let pythonReady = true;
try { resolvePython(); } catch { pythonReady = false; }
const needsPython = { skip: pythonReady ? false : 'Python ml/.venv belum terpasang' };

// Data BUATAN untuk menguji program saja, bukan data penjualan Gesture-Eats.
function syntheticSales(days: number) {
  const rows: any[] = [];
  const start = Date.UTC(2026, 0, 5);
  for (let i = 0; i < days; i++) {
    const day = new Date(start + i * 86_400_000);
    if (day.getUTCDay() === 0) continue;
    const date = day.toISOString().slice(0, 10);
    const friday = day.getUTCDay() === 5;
    rows.push({ menu_id: 'a', item_name: null, date, qty: friday ? 30 : 10 + (i % 3) });
    rows.push({ menu_id: 'b', item_name: null, date, qty: 3 + (i % 2) });
  }
  return { rows, asOf: new Date(start + (days - 1) * 86_400_000).toISOString().slice(0, 10) };
}

test('item tanpa menu_id dicocokkan lewat nama, kecuali nama ganda', () => {
  const input = buildPredictionInput(menus, [
    { menu_id: null, item_name: ' ayam bakar ', date: '2026-01-05', qty: '2' },
    { menu_id: null, item_name: 'Es Teh', date: '2026-01-05', qty: 1 },
    { menu_id: 'b', item_name: 'Es Teh', date: '2026-01-05', qty: 4 },
  ], '2026-01-06');
  assert.deepEqual(input.sales.map(row => [row.menu_id, row.qty]), [['a', 2], ['', 1], ['b', 4]]);
});

test('produk potensial dibatasi per tenant dan melewati menu yang tidak tersedia', () => {
  const product = (id: string, outlet: string, prediksi_unit: number, tersedia = true) => ({ id, outlet, prediksi_unit, tersedia });
  const picked = pickPotentialProducts([
    product('n1', 'ngolab', 5), product('n2', 'ngolab', 9, false), product('n3', 'ngolab', 7), product('n4', 'ngolab', 6),
    product('c1', 'coworking', 1), product('c2', 'coworking', 0),
  ], 2).filter(item => item.potensial).map(item => item.id);
  assert.deepEqual(picked, ['n3', 'n4', 'c1']);
});

test('model menolak data yang terlalu sedikit', needsPython, async () => {
  const { rows, asOf } = syntheticSales(12);
  const result = await runPredictionModel(buildPredictionInput(menus, rows, asOf));
  assert.equal(result.status, 'data_kurang');
  assert.equal(result.produk, undefined);
});

test('model mempelajari pola hari dan melewati hari tutup', needsPython, async () => {
  const { rows, asOf } = syntheticSales(112);
  const result = await runPredictionModel(buildPredictionInput(menus, rows, asOf));
  assert.equal(result.status, 'selesai');
  assert.deepEqual(result.produk!.map(item => item.menu_id), ['a', 'b']);
  assert.deepEqual(result.produk_dilewati, ['c']);
  assert.ok(result.metrik!.ensemble.mae < result.metrik!.pembanding_rata_rata.mae);
  const weekday = (value: string) => new Date(`${value}T00:00:00Z`).getUTCDay();
  const daily = result.produk![0].harian;
  assert.ok(daily.every(item => weekday(item.tanggal) !== 0 && item.tanggal > asOf));
  assert.ok(daily.find(item => weekday(item.tanggal) === 5)!.unit > 20);
});

test('poster aman untuk nama berisi karakter khusus dan berukuran layar penuh', async () => {
  const poster = await renderProductPoster({ name: 'Nasi & <Ayam> "Gila"', price: 14000, tenant: 'Coworking', image: null });
  const info = await sharp(poster).metadata();
  assert.deepEqual([info.format, info.width, info.height], ['jpeg', 1920, 1080]);
});

test('judul panjang dipotong dan foto hanya dibaca dari folder menu', () => {
  assert.deepEqual(wrapTitle('Nasi goreng Gila'), ['Nasi goreng Gila']);
  assert.equal(wrapTitle('satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas').length, 3);
  assert.equal(localMenuImage('https://contoh.test/a.jpg'), null);
  assert.equal(localMenuImage('/uploads/menus/../../../.env'), null);
});

test('migrasi 010 membuat ketiga tabel prediksi', () => {
  const sql = fs.readFileSync(path.join(process.cwd(), 'migrations', '010_sales_prediction.sql'), 'utf8');
  for (const table of ['sales_prediction_runs', 'product_recommendations', 'product_broadcasts']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS \`${table}\``));
  }
});
