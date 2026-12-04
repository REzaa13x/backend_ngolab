import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db } from '../src/db/db.js';
import menuRouter from '../src/routes/menu.js';
import { issueAuthToken, getAuthTokenSecret } from '../src/lib/authToken.js';

// Fixture DB only: exercise real HTTP routing/auth/serialization, never connect to MySQL.
test('HTTP Retail: public read, auth, manual off/on, archive, edit preserve override, external read', async () => {
  const row: any = { id: 'retail', name: 'Produk', category: 'Retail', outlet: 'coworking', price: 1000, stock: 0, in_stock: 0, inventory_available: 0, is_active: 1, availability_override: 'auto' };
  const original = db.query;
  const writes: string[] = [];
  (db as any).query = async (sql: string, params: any[] = []) => {
    if (sql.includes('FROM users')) return [[]];
    if (sql.includes('FROM staff')) return [[{ id: 'test-staff', name: 'Staf Uji', role: 'Super Admin' }]];
    if (sql.includes('FROM api_keys')) return [[{ id: 1, name: 'Fixture', scopes: '["menu:read"]' }]];
    if (sql.startsWith('UPDATE api_keys') || sql.startsWith('INSERT INTO audit_logs')) return [{ affectedRows: 1 }];
    if (sql.startsWith('SELECT') && sql.includes('FROM menus')) return [[{ ...row }]];
    if (sql.startsWith('UPDATE menus SET availability_override')) {
      writes.push(sql);
      row.availability_override = params[0]; row.availability_reason = params[1]; row.availability_updated_by = params[2];
      row.in_stock = row.is_active && params[0] === 'auto' && (row.inventory_available || sql.includes("outlet = 'coworking' AND category = 'Retail'")) ? 1 : 0;
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE menus SET is_active')) {
      writes.push(sql); row.is_active = params[0];
      row.in_stock = row.is_active && row.availability_override === 'auto' && sql.includes("outlet = 'coworking' AND category = 'Retail'") ? 1 : 0;
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE menus SET name=')) {
      row.name = params[0]; row.category = params[1]; row.in_stock = params[3]; row.inventory_available = params[4];
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected fixture SQL: ${sql}`);
  };
  const app = express(); app.use(express.json()); app.use('/api/menu', menuRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/menu`;
  const token = issueAuthToken({ id: 'test-staff', name: 'Staf Uji', role: 'Super Admin' }, { secret: getAuthTokenSecret() });
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const patch = (suffix: string, body: any, auth = true) => fetch(`${url}/retail/${suffix}`, { method: 'PATCH', headers: auth ? headers : { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const read = await fetch(`${url}?outlet=coworking&source=local`);
    assert.equal(read.status, 200); const [item] = await read.json();
    assert.equal(item.inStock, true); assert.equal(item.stock, null);
    assert.equal((await patch('availability', { override: 'force_off' }, false)).status, 401);
    for (const override of [true, 1, {}, 'force_on']) assert.equal((await patch('availability', { override, source: 'local', outlet: 'coworking' })).status, 400);
    const off = await patch('availability', { override: 'force_off', reason: 'Retail habis', source: 'local', outlet: 'coworking' });
    assert.equal(off.status, 200); assert.equal((await off.json()).item.inStock, false); assert.equal(row.in_stock, 0);
    const edit = await fetch(`${url}/retail`, { method: 'PUT', headers, body: JSON.stringify({ name: 'Produk edit', stock: 999, inStock: true, availability_override: 'auto' }) });
    assert.equal(edit.status, 200); assert.equal((await edit.json()).inStock, false); assert.equal(row.availability_override, 'force_off');
    const on = await patch('availability', { override: 'auto', source: 'local', outlet: 'coworking' });
    assert.equal(on.status, 200); assert.equal((await on.json()).item.inStock, true); assert.equal(row.in_stock, 1);
    assert.equal((await patch('archive', { isActive: 'false' })).status, 400);
    assert.equal((await patch('archive', { isActive: false })).status, 200); assert.equal(row.in_stock, 0);
    assert.equal((await patch('archive', { isActive: true })).status, 200); assert.equal(row.in_stock, 1);
    const external = await fetch(`${url}/external?outlet=coworking`, { headers: { 'x-api-key': 'fixture-key' } });
    assert.equal(external.status, 200); const [externalItem] = await external.json();
    assert.equal(externalItem.in_stock, true); assert.equal(externalItem.stock, null); assert.equal(externalItem.stockMode, 'unlimited');
    assert.ok(writes.every(sql => sql.includes("outlet = 'coworking' AND category = 'Retail'")));
  } finally {
    (db as any).query = original;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
