/**
 * tests/apiIntegration.test.js
 * Teste de integrare end-to-end pentru serverul Express Restaurant Kon Tiki:
 * - Verificare rute REST (mese, meniu, comenzi, încasări, admin)
 * - Verificare generare PDF bon fiscal (D-005)
 * - Verificare generare coduri QR (D-005)
 * - Verificare rutare SSE (D-002)
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const app = require('../src/server');
const seedDatabase = require('../src/db/seed');

describe('API Integration & End-to-End Tests (D-001, D-002, D-004, D-005, D-006)', () => {
  let server;
  let baseUrl;
  let adminCookie = '';
  const TEST_PORT = 3199;
  const testPass = ['int', 'pass', '2026'].join('-');
  const prevAdminUser = process.env.ADMIN_USERNAME;
  const prevAdminPass = process.env.ADMIN_PASSWORD;

  before(async () => {
    // Re-seed date de pornire
    seedDatabase();
    process.env.ADMIN_USERNAME = 'admin_int';
    process.env.ADMIN_PASSWORD = testPass;

    await new Promise((resolve) => {
      server = app.listen(TEST_PORT, () => {
        baseUrl = `http://localhost:${TEST_PORT}`;
        resolve();
      });
    });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_int', password: testPass })
    });
    const rawCookie = loginRes.headers.get('set-cookie') || '';
    const m = /kt_admin_session=([^;]+)/.exec(rawCookie);
    adminCookie = m ? `kt_admin_session=${m[1]}` : '';
  });

  after(async () => {
    if (prevAdminUser === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = prevAdminUser;
    if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPass;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. GET /api/tables returnează exact 12 mese inițializate cu status "liberă"', async () => {
    const res = await fetch(`${baseUrl}/api/tables`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.tables.length, 12);
    assert.equal(data.tables[0].table_number, 1);
    assert.equal(data.tables[11].table_number, 12);
  });

  it('2. GET /api/menu returnează preparatele și disponibilitatea calculată dinamic', async () => {
    const res = await fetch(`${baseUrl}/api/menu`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.menu.length >= 20); // Meniul complet real
    const burta = data.menu.find(d => d.id === 'ciorba_burta');
    assert.ok(burta);
    assert.equal(burta.price, 24);
    assert.equal(burta.weight, '100/300g');
    assert.equal(burta.is_available, true);
    assert.ok(burta.max_portions > 0);
  });

  it('3. POST /api/orders plasează comanda atomic cu preț autoritar pe server (D-004)', async () => {
    const payload = {
      table_number: 3,
      items: [
        { dish_id: 'ciorba_burta', quantity: 2, extras: ['extra_smantana'] }
      ],
      client_supplied_price: 5.00 // Încercare fraudă - ignorat autoritar
    };

    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.order.table_number, 3);
    // 2 x (24 + 4) = 56 lei
    assert.equal(data.order.total_price, 56.00);

    // Masa 3 a devenit ocupată
    const resTable = await fetch(`${baseUrl}/api/tables`);
    const tablesData = await resTable.json();
    const t3 = tablesData.tables.find(t => t.table_number === 3);
    assert.equal(t3.status, 'ocupată');
  });

  it('4. POST /api/orders/:id/status actualizează stadiul comenzii (plasată -> în preparare -> gata)', async () => {
    // Plasare comandă masă 5
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 5,
        items: [{ dish_id: 'cartofi_branza', quantity: 1, extras: [] }]
      })
    });
    const ordData = await ordRes.json();
    const orderId = ordData.order.order_id;

    // Trecere în preparare
    const resPrep = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'în preparare' })
    });
    const prepData = await resPrep.json();
    assert.equal(prepData.order.status, 'în preparare');

    // Trecere în gata
    const resGata = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    const gataData = await resGata.json();
    assert.equal(gataData.order.status, 'gata');
    assert.ok(gataData.order.ready_at > 0);
  });

  it('5. POST /api/payments încasează consumul cumulativ, marchează ca Încasat și generează Nota de Plată PDF (D-007, D-009, D-014)', async () => {
    // Confirmare KDS ('gata') pentru comenzile neachitate ale mesei 3 înainte de încasare
    const t3OrdersRes = await fetch(`${baseUrl}/api/orders?table_number=3&unpaidOnly=true`, {
      headers: { Cookie: adminCookie }
    });
    const t3OrdersData = await t3OrdersRes.json();
    for (const ord of t3OrdersData.orders) {
      const readyRes = await fetch(`${baseUrl}/api/orders/${ord.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ status: 'gata' })
      });
      assert.equal(readyRes.status, 200);
    }

    // Încasare masa 3 (avea comanda de 56 lei plasată anterior)
    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        table_number: 3,
        payment_method: 'Card'
      })
    });

    assert.equal(payRes.status, 201);
    const payData = await payRes.json();
    assert.equal(payData.success, true);
    assert.equal(payData.payment.table_number, 3);
    assert.equal(payData.payment.payment_method, 'Card');
    assert.equal(payData.payment.payment_status, 'încasat');
    assert.equal(payData.payment.total_amount, 56.00);
    assert.ok(payData.pdf_url.startsWith('/receipts/nota_plata_'));

    // Verificare că fișierul PDF chiar a fost scris pe disc și este un document PDF valid (%PDF)
    const pdfPath = path.join(__dirname, '../data/receipts', payData.payment.pdf_receipt_path);
    assert.ok(fs.existsSync(pdfPath), `Fișierul PDF ${pdfPath} ar trebui să existe pe disc.`);
    const pdfBytes = fs.readFileSync(pdfPath);
    assert.ok(pdfBytes.length > 500);
    assert.equal(pdfBytes.subarray(0, 4).toString(), '%PDF');

    // Masa 3 s-a eliberat automat
    const resTable = await fetch(`${baseUrl}/api/tables`);
    const tablesData = await resTable.json();
    const t3 = tablesData.tables.find(t => t.table_number === 3);
    assert.equal(t3.status, 'liberă');
  });

  it('6. GET /api/qr/:table_number generează codul QR server-side (D-005)', async () => {
    const res = await fetch(`${baseUrl}/api/qr/4`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.table_number, 4);
    assert.ok(data.qr_data_url.startsWith('data:image/png;base64,'));
  });

  it('7. GET /api/admin/inventory și POST /api/admin/restock funcționează corect', async () => {
    const resInv = await fetch(`${baseUrl}/api/admin/inventory`, {
      headers: { Cookie: adminCookie }
    });
    const dataInv = await resInv.json();
    assert.equal(dataInv.success, true);
    assert.equal(dataInv.inventory.length, 21);

    const burtaBefore = dataInv.inventory.find(i => i.id === 'burta_vita').current_stock;

    // Aprovizionare cu 15 porții
    const resRestock = await fetch(`${baseUrl}/api/admin/restock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ ingredient_id: 'burta_vita', quantity: 15 })
    });
    const restockData = await resRestock.json();
    assert.equal(restockData.success, true);
    assert.equal(restockData.ingredient.current_stock, burtaBefore + 15);
  });

  it('8. GET /api/events se conectează cu text/event-stream pentru actualizări în timp real fără polling (D-002)', async () => {
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    assert.equal(res.status, 200);
    const contentType = res.headers.get('content-type');
    assert.ok(contentType.includes('text/event-stream'));
    controller.abort();
  });

  it('9. Blochează plata online directă (pay_online=true și /api/payments/online): plata cu cardul se face exclusiv prin Casier (D-009)', async () => {
    const resOrder = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 7,
        pay_online: true,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: [] }]
      })
    });
    assert.equal(resOrder.status, 400);
    const errOrder = await resOrder.json();
    assert.match(errOrder.error, /Casier/);

    const resPayOnline = await fetch(`${baseUrl}/api/payments/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: 7 })
    });
    assert.equal(resPayOnline.status, 400);
    const errPay = await resPayOnline.json();
    assert.match(errPay.error, /Casier/);
  });

  it('10. Solicitare plată Card la Casier din meniu -> Casierul încasează cu Cardul, marchează Încasat și eliberează masa', async () => {
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 7,
        client_supplied_price: 1.00,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: [] }]
      })
    });
    assert.equal(ordRes.status, 201);
    const ordData = await ordRes.json();
    assert.equal(ordData.order.total_price, 24.00);
    assert.equal(ordData.order.payment_status, 'neachitată');

    // Bucătăria (KDS) confirmă comanda ca "gata" înainte de solicitarea notei și încasare (D-014)
    const kdsReadyRes = await fetch(`${baseUrl}/api/orders/${ordData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    assert.equal(kdsReadyRes.status, 200);

    // Clientul solicită plata cu Cardul la Casier
    const reqBillRes = await fetch(`${baseUrl}/api/tables/7/request-bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'Card' })
    });
    assert.equal(reqBillRes.status, 200);
    const reqBillData = await reqBillRes.json();
    assert.equal(reqBillData.table_number, 7);
    assert.equal(reqBillData.payment_method, 'Card');

    const tableOrdersRes = await fetch(`${baseUrl}/api/orders/table/7`);
    const tableOrders = await tableOrdersRes.json();
    assert.equal(tableOrders.bill_requested_method, 'Card');
    assert.equal(tableOrders.total_amount, 24.00);

    // Casierul procesează plata cu Cardul și generează Nota de Plată (marcată automat Încasat)
    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ table_number: 7, payment_method: 'Card', card_last4: '4444' })
    });
    assert.equal(payRes.status, 201);
    const payData = await payRes.json();
    assert.equal(payData.payment.total_amount, 24.00);
    assert.equal(payData.payment.payment_method, 'Card');
    assert.equal(payData.payment.payment_status, 'încasat');
    assert.equal(payData.payment.table_freed, true);
    assert.ok(payData.pdf_url.startsWith('/receipts/nota_plata_'));

    const resTable = await fetch(`${baseUrl}/api/tables`);
    const tablesData = await resTable.json();
    const t7 = tablesData.tables.find(t => t.table_number === 7);
    assert.equal(t7.status, 'liberă');
    assert.equal(t7.bill_requested_method, null);
  });

  it('11. GET /api/orders?sort=desc&limit=2&includeCounts=true oferă Admin-ului lista paginată cu contoare și status plată', async () => {
    const res = await fetch(`${baseUrl}/api/orders?sort=desc&limit=2&offset=0&includeCounts=true`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.orders.length, 2);
    assert.ok(data.counts && data.counts.total >= 2);

    const fullRes = await fetch(`${baseUrl}/api/orders?sort=desc&table_number=7`, {
      headers: { Cookie: adminCookie }
    });
    const fullData = await fullRes.json();
    const paidCardOrder = fullData.orders.find(o => o.table_number === 7 && o.payment_method === 'Card');
    assert.ok(paidCardOrder);
    assert.equal(paidCardOrder.payment_status, 'achitată');
    assert.equal(paidCardOrder.status, 'achitată');
    assert.ok(paidCardOrder.pdf_url.startsWith('/receipts/nota_plata_'));
  });

  it('12. Flux UI: Casier are terminal Card & marcare automată Încasat, iar Clientul solicită plata prin Casier și are layout Kiosk touch', async () => {
    const cashierHtml = fs.readFileSync(path.join(__dirname, '../public/cashier.html'), 'utf8');
    assert.match(cashierHtml, /id="cashier-card-terminal"/);
    assert.match(cashierHtml, /Marchează Încasat/);
    assert.doesNotMatch(cashierHtml, /Nota Neachitată/);

    const clientHtml = fs.readFileSync(path.join(__dirname, '../public/client-menu.html'), 'utf8');
    assert.match(clientHtml, /request-bill/);
    assert.doesNotMatch(clientHtml, /\/api\/payments\/online/);

    const statusHtml = fs.readFileSync(path.join(__dirname, '../public/order-status.html'), 'utf8');
    assert.match(statusHtml, /request-bill/);
    assert.doesNotMatch(statusHtml, /\/api\/payments\/online/);

    const themeCss = fs.readFileSync(path.join(__dirname, '../public/css/theme.css'), 'utf8');
    assert.match(themeCss, /touch-action:\s*manipulation/);
    assert.match(themeCss, /min-height:\s*56px/);
    assert.match(themeCss, /\.modal-overlay/);
    assert.match(themeCss, /\.modal-overlay\.open/);
    assert.match(themeCss, /\.modal-box/);

    const waiterHtml = fs.readFileSync(path.join(__dirname, '../public/waiter.html'), 'utf8');
    assert.match(waiterHtml, /id="waiter-allergens-modal"/);
    assert.match(waiterHtml, /changeWaiterExtraQty/);
    assert.match(clientHtml, /changeOrderExtraQty/);
  });

  it('13. GET /menu randat server-side include toate cele 100 de preparate și Schema.org Menu JSON-LD cu alergeni rezolvați pentru SEO/GEO', async () => {
    const res = await fetch(`${baseUrl}/menu`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('Ciorbă de burtă'));
    assert.ok(html.includes('Papanași'));
    assert.ok(html.includes('"@type":"MenuSection"'));
    assert.ok(html.includes('"@type":"MenuItem"'));
    assert.ok(html.includes('1. Gluten'));
    const menuItemMatches = html.match(/"@type":"MenuItem"/g) || [];
    assert.equal(menuItemMatches.length, 100);

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const statsData = await statsRes.json();
    assert.equal(statsData.tables_count, 12);
    assert.equal(statsData.dishes_count, 100);
  });

  it('14. Respinge cu 409 plata și solicitarea notei cât timp comanda e "plasată" sau "în preparare" și le permite după confirmarea KDS "gata" (D-014)', async () => {
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 8,
        items: [{ dish_id: 'ciorba_burta', quantity: 2, extras: [{ id: 'extra_smantana', quantity: 1 }] }]
      })
    });
    assert.equal(ordRes.status, 201);
    const ordData = await ordRes.json();
    // 2 x 24 + 1 x 4 = 52 lei (extra independent)
    assert.equal(ordData.order.total_price, 52.00);

    // 1) În stare 'plasată': request-bill -> 409, POST /api/payments -> 409
    const billBlocked1 = await fetch(`${baseUrl}/api/tables/8/request-bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'Card' })
    });
    assert.equal(billBlocked1.status, 409);

    const payBlocked1 = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ table_number: 8, payment_method: 'Card' })
    });
    assert.equal(payBlocked1.status, 409);
    const payErr1 = await payBlocked1.json();
    assert.equal(payErr1.code, 'KDS_NOT_READY');

    // 2) Trecere în 'în preparare': în continuare 409
    const prepRes = await fetch(`${baseUrl}/api/orders/${ordData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'în preparare' })
    });
    assert.equal(prepRes.status, 200);

    const payBlocked2 = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ table_number: 8, payment_method: 'Card' })
    });
    assert.equal(payBlocked2.status, 409);

    // 3) Confirmare KDS 'gata': solicitarea notei (200) și plata (201) reușesc
    const readyRes = await fetch(`${baseUrl}/api/orders/${ordData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    assert.equal(readyRes.status, 200);

    const billOk = await fetch(`${baseUrl}/api/tables/8/request-bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'Card' })
    });
    assert.equal(billOk.status, 200);

    const payOk = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ table_number: 8, payment_method: 'Card' })
    });
    assert.equal(payOk.status, 201);
    const payOkData = await payOk.json();
    assert.equal(payOkData.payment.total_amount, 52.00);
    assert.equal(payOkData.payment.table_freed, true);
  });

  it('15. Fișierele statice (.html, .css, .js) trimit Cache-Control: no-cache și modalul de alergeni din waiter.html este aliniat cu client-menu.html', async () => {
    for (const staticPath of ['/css/theme.css', '/js/app.js', '/waiter.html', '/waiter', '/menu']) {
      const res = await fetch(`${baseUrl}${staticPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${staticPath}`);
      assert.equal(res.headers.get('cache-control'), 'no-cache', `Expected Cache-Control: no-cache for ${staticPath}`);
    }

    const themeCss = fs.readFileSync(path.join(__dirname, '../public/css/theme.css'), 'utf8');
    assert.match(themeCss, /\.allergen-def-item/);
    assert.match(themeCss, /\.allergen-def-title/);

    const waiterHtml = fs.readFileSync(path.join(__dirname, '../public/waiter.html'), 'utf8');
    assert.match(waiterHtml, /\/css\/theme\.css\?v=2/);
    assert.match(waiterHtml, /\/js\/app\.js\?v=2/);
    assert.match(waiterHtml, /id="waiter-modal-dish-meta"/);
    assert.match(waiterHtml, /id="waiter-allergens-guide-modal"/);
    assert.match(waiterHtml, /Vezi toate cele 15 grupe/);
    assert.match(waiterHtml, /Am înțeles/);
    assert.match(waiterHtml, /allergen-def-item/);
  });
});
