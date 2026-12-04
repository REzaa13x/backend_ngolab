import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { RETAIL_UNLIMITED_SQL } from '../src/lib/menuAvailability.js';
import { readFileSync } from 'node:fs';
import { consumeInventoryForOrder } from '../src/lib/inventoryDb.js';
import assert from 'node:assert/strict';
import { serializeMenu } from '../src/lib/menuAvailability.js';

test('penjualan dan sinkronisasi tidak boleh mengurangi stok Retail atau menonaktifkannya', () => {
  for (const path of ['../src/routes/orders.ts', '../src/lib/inventoryDb.ts']) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    const updates = source.match(/UPDATE menus[\s\S]*?(?=["`])/g) || [];
    assert.ok(updates.length);
    for (const update of updates) assert.match(update, /NOT \$\{RETAIL_UNLIMITED_SQL\}/);
  }
});

test('SQL penjualan aktual mempertahankan stok/status Retail; menu lain tetap berkurang', () => {
  const db = new DatabaseSync(':memory:');
  db.function('GREATEST', (a: number, b: number) => Math.max(a, b));
  db.exec(`CREATE TABLE menus (id TEXT, outlet TEXT, category TEXT, stock INTEGER, in_stock INTEGER);
    INSERT INTO menus VALUES ('retail', 'coworking', 'Retail', 0, 1), ('food', 'coworking', 'Ready Meal', 1, 1), ('ngolab', 'ngolab', 'Retail', 1, 1);`);
  try {
    const source = readFileSync(new URL('../src/routes/orders.ts', import.meta.url), 'utf8');
    const updates = [...source.matchAll(/`(UPDATE menus[^`]+)`/g)].map(match => match[1].replace('${RETAIL_UNLIMITED_SQL}', RETAIL_UNLIMITED_SQL));
    assert.equal(updates.length, 4);
    for (const id of ['retail', 'food', 'ngolab']) {
      for (const sql of updates) {
        const params = sql.includes('stock - ?') ? [2, id] : [id];
        if (sql.includes('AND outlet = ?')) params.push(id === 'ngolab' ? 'ngolab' : 'coworking');
        db.prepare(sql).run(...params);
      }
    }
    assert.deepEqual({ ...db.prepare('SELECT stock, in_stock FROM menus WHERE id = ?').get('retail') }, { stock: 0, in_stock: 1 });
    for (const id of ['food', 'ngolab']) assert.deepEqual({ ...db.prepare('SELECT stock, in_stock FROM menus WHERE id = ?').get(id) }, { stock: 0, in_stock: 0 });
    const startup = readFileSync(new URL('../src/db/db.ts', import.meta.url), 'utf8');
    assert.match(startup, /inventory_available = 1 OR \$\{RETAIL_UNLIMITED_SQL\}/);
  } finally { db.close(); }
});

test('resep Retail tidak dikonsumsi walaupun resep lama masih tersimpan', async () => {
  const calls: string[] = [];
  const connection = { query: async (sql: string) => {
    calls.push(sql);
    if (sql.includes('inventory_movements')) return [[]];
    if (sql.includes('FROM menus')) return [[{ name: 'Produk', outlet: 'coworking', category: 'Retail' }]];
    if (sql.includes('recipe_ingredients')) return [[{ menu_name: 'Produk', ingredient_id: 'barang', amount: 1 }]];
    throw new Error('Retail tidak boleh membaca/mengubah bahan');
  }};
  assert.deepEqual(await consumeInventoryForOrder(connection, 'sale', [{ name: 'Produk', quantity: 2 }], 'coworking', 'Kasir'), []);
  assert.equal(calls.some(sql => sql.includes('recipe_ingredients')), false);
});

test('manajemen Retail terpisah memakai toggle Tersedia/Habis tanpa jumlah stok', () => {
  const management = readFileSync(new URL('../src/components/MenuManagement.tsx', import.meta.url), 'utf8');
  assert.match(management, /Manajemen Retail/);
  assert.match(management, /Stok unlimited/);
  assert.match(management, /toggleRetail/);
  const availability = readFileSync(new URL('../src/components/MenuAvailability.tsx', import.meta.url), 'utf8');
  assert.match(availability, /stockMode === 'unlimited'/);
});

const retail = { id: 'retail', name: 'Produk', category: 'Retail', outlet: 'coworking', is_active: 1, inventory_available: 0, in_stock: 0, stock: 0, availability_override: 'auto', price: 10000 };

test('Retail Coworking tersedia tanpa inventori, stok null, status manual tetap berlaku', () => {
  const item = serializeMenu(retail);
  assert.equal(item.inStock, true);
  assert.equal(item.stock, null);
  assert.equal(item.stockMode, 'unlimited');
  assert.equal(item.inventoryAvailable, true);
  assert.equal(item.unavailableReason, 'available');
  assert.equal(serializeMenu({ ...retail, availability_override: 'force_off' }).inStock, false);
  assert.equal(serializeMenu({ ...retail, is_active: 0 }).inStock, false);
  assert.equal(serializeMenu({ ...retail, availability_override: 'invalid' }).inStock, false);
});

test('kategori lain dan Retail Ngolab tetap mengikuti inventori', () => {
  for (const menu of [{ ...retail, outlet: 'ngolab' }, { ...retail, category: 'Ready Meal' }]) {
    assert.equal(serializeMenu(menu).inStock, false);
    assert.equal(serializeMenu(menu).stock, 0);
    assert.equal(serializeMenu(menu).stockMode, 'finite');
  }
});
