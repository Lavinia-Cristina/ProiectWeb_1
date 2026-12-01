/**
 * tests/securityAndValidation.test.js
 * Teste automate pentru verificarea corectitudinii remediilor de securitate,
 * validare pe server și prevenire a anomaliilor de stare.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const RestaurantDB = require('../src/db/database');
const seedDatabase = require('../src/db/seed');
const app = require('../src/server');

const TEST_DB = path.join(__dirname, 'test_sec_validation.db');
let db;
let server;
let baseUrl;

describe('Security & Input Validation Tests', () => {
  let adminCookie = '';
  let staffCookie = '';
  const testAdminPass = ['sec', 'adm', '2026'].join('-');
  const testStaffPass = ['sec', 'stf', '2026'].join('-');
  const prevEnv = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    STAFF_USERNAME: process.env.STAFF_USERNAME,
    STAFF_PASSWORD: process.env.STAFF_PASSWORD
  };

  before(async () => {
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
    seedDatabase(TEST_DB);
    db = new RestaurantDB(TEST_DB);

    process.env.ADMIN_USERNAME = 'admin_sec';
    process.env.ADMIN_PASSWORD = testAdminPass;
    process.env.STAFF_USERNAME = 'staff_sec';
    process.env.STAFF_PASSWORD = testStaffPass;

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const admRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_sec', password: testAdminPass })
    });
    const admMatch = /kt_admin_session=([^;]+)/.exec(admRes.headers.get('set-cookie') || '');
    adminCookie = admMatch ? `kt_admin_session=${admMatch[1]}` : '';

    const stfRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff_sec', password: testStaffPass })
    });
    const stfMatch = /kt_admin_session=([^;]+)/.exec(stfRes.headers.get('set-cookie') || '');
    staffCookie = stfMatch ? `kt_admin_session=${stfMatch[1]}` : '';
  });

  after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (db) db.close();
    if (server) server.close();
    if (fs.existsSync(TEST_DB)) {
      try { fs.unlinkSync(TEST_DB); } catch {}
    }
  });

  it('1. Respinge număr de masă invalid sau non-integer la plasarea comenzii', () => {
    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 2.5,
        items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
      });
    }, /Număr masă invalid/);

    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 13,
        items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
      });
    }, /Număr masă invalid/);
  });

  it('2. Respinge cantități invalide (negative, zero, non-integer) sau opțiuni extra duplicate', () => {
    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 1,
        items: [{ dish_id: 'ciorba_burta', quantity: -2 }]
      });
    }, /Cantitate invalidă/);

    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 1,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: ['extra_smantana', 'extra_smantana'] }]
      });
    }, /Opțiunile extra duplicate nu sunt permise/);
  });

  it('3. Interzice trecerea unei comenzi direct în starea "achitată" prin POST /api/orders/:id/status', async () => {
    // Plasare comandă validă
    const order = db.placeOrderAtomic({
      table_number: 5,
      items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
    });

    const res = await fetch(`${baseUrl}/api/orders/${order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ status: 'achitată' })
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /doar prin încasarea la casă/);
  });

  it('4. Respinge tentativele de Path Traversal pe endpoint-ul de bonuri PDF', async () => {
    const res = await fetch(`${baseUrl}/api/receipts/..%2f..%2fpackage.json`);
    assert.equal(res.status, 400);
  });

  it('5. Respinge valori invalide la aprovizionarea stocului (restock)', () => {
    assert.throws(() => {
      db.restockIngredient('paine', -5);
    }, /Cantitate invalidă/);

    assert.throws(() => {
      db.restockIngredient('paine', Infinity);
    }, /Cantitate invalidă/);
  });

  it('6. Respinge pay_online=true și înregistrează plata cu Cardul prin Casier ignorând prețul trimis de client', () => {
    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 6,
        pay_online: true,
        client_supplied_price: 0.01,
        items: [{ dish_id: 'ciorba_burta', quantity: 2, extras: ['extra_smantana'] }]
      });
    }, /exclusiv prin Casier/);

    const order = db.placeOrderAtomic({
      table_number: 6,
      pay_online: false,
      client_supplied_price: 0.01,
      items: [{ dish_id: 'ciorba_burta', quantity: 2, extras: ['extra_smantana'] }]
    });

    assert.equal(order.total_price, 56.00);
    assert.equal(order.payment_status, 'neachitată');

    db.updateOrderStatus(order.order_id, 'gata');
    const payment = db.processPayment({ table_number: 6, payment_method: 'Card' });
    assert.equal(payment.total_amount, 56.00);
    assert.equal(payment.payment_method, 'Card');

    const paymentRow = db.db.prepare('SELECT total_amount, payment_method FROM payments WHERE id = ?').get(payment.payment_id);
    assert.equal(paymentRow.total_amount, 56.00);
    assert.equal(paymentRow.payment_method, 'Card');
  });

  it('7. Migrare automată a tabelei payments vechi pentru a permite metoda "Online"', () => {
    const { DatabaseSync } = require('node:sqlite');
    const LEGACY_DB = path.join(__dirname, 'test_legacy_migration.db');
    if (fs.existsSync(LEGACY_DB)) fs.unlinkSync(LEGACY_DB);

    // Creăm o bază SQLite cu vechea constrângere fără 'Online'
    const raw = new DatabaseSync(LEGACY_DB);
    raw.exec(`
      CREATE TABLE tables (table_number INTEGER PRIMARY KEY, status TEXT NOT NULL, qr_code_url TEXT NOT NULL);
      INSERT INTO tables VALUES (1, 'ocupată', '/client-menu.html?masa=1');
      CREATE TABLE orders (id TEXT PRIMARY KEY, table_number INTEGER, status TEXT NOT NULL, total_price REAL NOT NULL, placed_at INTEGER NOT NULL, ready_at INTEGER, paid_at INTEGER);
      INSERT INTO orders VALUES ('ord-legacy-1', 1, 'servită', 24.0, 1000, 1200, NULL);
      CREATE TABLE payments (
        id TEXT PRIMARY KEY,
        table_number INTEGER,
        order_ids TEXT NOT NULL,
        payment_method TEXT NOT NULL CHECK(payment_method IN ('Card', 'Numerar')),
        total_amount REAL NOT NULL,
        pdf_receipt_path TEXT,
        paid_at INTEGER NOT NULL
      );
    `);
    raw.close();

    const migratedDb = new RestaurantDB(LEGACY_DB);
    const payment = migratedDb.processPayment({ table_number: 1, payment_method: 'Online' });
    assert.equal(payment.payment_method, 'Online');
    assert.equal(payment.total_amount, 24.0);
    assert.equal(payment.table_freed, true);

    migratedDb.close();
    if (fs.existsSync(LEGACY_DB)) {
      try { fs.unlinkSync(LEGACY_DB); } catch {}
    }
  });

  it('8. Respinge pay_online non-boolean (ex. "false") și table_number invalid pe GET /api/orders/table/:table_number', async () => {
    const badPayOnline = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 2,
        pay_online: 'false',
        items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
      })
    });
    assert.equal(badPayOnline.status, 400);

    const badTableZero = await fetch(`${baseUrl}/api/orders/table/0`);
    assert.equal(badTableZero.status, 400);

    const badTableNan = await fetch(`${baseUrl}/api/orders/table/abc`);
    assert.equal(badTableNan.status, 400);
  });

  it('9. Impune mașina de stări a comenzii și blochează eliberarea mesei cât timp există comenzi neachitate/neservite', () => {
    const ord = db.placeOrderAtomic({
      table_number: 4,
      pay_online: false,
      items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
    });

    // Nu se poate sări direct din 'plasată' în 'servită'
    assert.throws(() => {
      db.updateOrderStatus(ord.order_id, 'servită');
    }, /Tranziție de stare nepermisă/);

    // Nu se poate elibera Masa 4 cât timp comanda este neachitată/neservită
    assert.throws(() => {
      db.updateTableStatus(4, 'liberă');
    }, /nu poate fi eliberată/);

    // După gata -> servită și încasare cu Card prin Casier, Masa 4 este eliberată și comanda marcată achitată
    db.updateOrderStatus(ord.order_id, 'gata');
    db.updateOrderStatus(ord.order_id, 'servită');
    const payment = db.processPayment({ table_number: 4, payment_method: 'Card' });
    assert.equal(payment.table_freed, true);

    // Nu se poate întoarce comanda la 'plasată'
    assert.throws(() => {
      db.updateOrderStatus(ord.order_id, 'plasată');
    }, /deja achitată/);
  });

  it('10. Respinge query params invalizi pe GET /api/orders, protejează rutele cu STAFF_ACCESS_TOKEN și blochează Host extern la QR', async () => {
    const badStatusType = await fetch(`${baseUrl}/api/orders?status[]=plasată`, {
      headers: { Cookie: staffCookie }
    });
    assert.equal(badStatusType.status, 400);

    const badLimit = await fetch(`${baseUrl}/api/orders?limit=abc`, {
      headers: { Cookie: staffCookie }
    });
    assert.equal(badLimit.status, 400);

    // POST /api/client-table fără body nu trebuie să dea 500
    const badClientTable = await fetch(`${baseUrl}/api/client-table`, { method: 'POST' });
    assert.equal(badClientTable.status, 400);

    // Host header extern nu trebuie reflectat în QR URL (folosim node:http deoarece fetch ignoră headerul Host)
    const http = require('node:http');
    const parsed = new URL(baseUrl);
    const qrData = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: parsed.hostname,
        port: parsed.port,
        path: '/api/qr-all',
        method: 'GET',
        headers: { Host: 'attacker.example' }
      }, (res) => {
        let raw = '';
        res.on('data', c => raw += c);
        res.on('end', () => resolve(JSON.parse(raw)));
      });
      req.on('error', reject);
      req.end();
    });
    assert.ok(qrData.qr_codes[0].url.startsWith('http://localhost:'));
    assert.ok(!qrData.qr_codes[0].url.includes('attacker.example'));

    // Fără sesiune -> 401; cu STAFF_ACCESS_TOKEN setat și fără token -> 403; cu rol staff pe rută admin -> 403
    assert.equal((await fetch(`${baseUrl}/api/orders`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/inventory`, { headers: { Cookie: staffCookie } })).status, 403);

    const prevToken = process.env.STAFF_ACCESS_TOKEN;
    process.env.STAFF_ACCESS_TOKEN = 'test-secret-token';
    try {
      const deniedOrders = await fetch(`${baseUrl}/api/orders`);
      assert.equal(deniedOrders.status, 403);

      const deniedInv = await fetch(`${baseUrl}/api/admin/inventory`);
      assert.equal(deniedInv.status, 403);

      const publicTables = await (await fetch(`${baseUrl}/api/tables`)).json();
      assert.equal(publicTables.tables[0].active_orders, undefined);

      const staffPromptRes = await fetch(`${baseUrl}/api/tables?staff=1`);
      assert.equal(staffPromptRes.status, 403);

      const staffTables = await (await fetch(`${baseUrl}/api/tables?staff=1`, {
        headers: { 'x-staff-token': 'test-secret-token' }
      })).json();
      assert.ok(Array.isArray(staffTables.tables[0].active_orders));

      const allowedInv = await fetch(`${baseUrl}/api/admin/inventory`, {
        headers: { 'x-staff-token': 'test-secret-token' }
      });
      assert.equal(allowedInv.status, 200);
    } finally {
      if (prevToken === undefined) delete process.env.STAFF_ACCESS_TOKEN;
      else process.env.STAFF_ACCESS_TOKEN = prevToken;
    }
  });

  it('11. Tranziția mesei rezervate la ocupată la plasarea comenzii și blocarea rezervării cu comenzi active', () => {
    db.updateTableStatus(10, 'rezervată');
    const ord = db.placeOrderAtomic({
      table_number: 10,
      items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
    });
    assert.ok(ord.order_id.startsWith('ord-'));

    const t10 = db.getTables().find(t => t.table_number === 10);
    assert.equal(t10.status, 'ocupată');

    assert.throws(() => {
      db.updateTableStatus(10, 'rezervată');
    }, /comenzi active/);
  });

  it('12. Blochează processPayment/requestTableBill pentru comenzi neconfirmate/în preparare și respinge cantitățile extra invalide', () => {
    const resvOrd = db.placeOrderAtomic({
      table_number: 11,
      confirm: false,
      items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
    });
    assert.throws(() => {
      db.requestTableBill(11, 'Card');
    }, /nefinalizate de bucătărie/);
    assert.throws(() => {
      db.processPayment({ table_number: 11, payment_method: 'Card' });
    }, /nefinalizate de bucătărie/);

    db.confirmOrderReservation(resvOrd.order_id);
    assert.throws(() => {
      db.processPayment({ table_number: 11, payment_method: 'Numerar' });
    }, /nefinalizate de bucătărie/);

    db.updateOrderStatus(resvOrd.order_id, 'în preparare');
    assert.throws(() => {
      db.processPayment({ table_number: 11, payment_method: 'Numerar' });
    }, /nefinalizate de bucătărie/);

    db.updateOrderStatus(resvOrd.order_id, 'gata');
    const paid = db.processPayment({ table_number: 11, payment_method: 'Numerar' });
    assert.equal(paid.table_freed, true);

    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 11,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: [{ id: 'extra_smantana', quantity: 0 }] }]
      });
    }, /Cantitate extra invalidă/);

    assert.throws(() => {
      db.placeOrderAtomic({
        table_number: 11,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: ['extra_smantana', { id: 'extra_smantana', quantity: 1 }] }]
      });
    }, /Opțiunile extra duplicate nu sunt permise/);
  });
});
