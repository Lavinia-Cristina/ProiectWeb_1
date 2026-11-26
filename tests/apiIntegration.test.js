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
  const TEST_PORT = 3199;

  before(async () => {
    // Re-seed date de pornire
    seedDatabase();

    await new Promise((resolve) => {
      server = app.listen(TEST_PORT, () => {
        baseUrl = `http://localhost:${TEST_PORT}`;
        resolve();
      });
    });
  });

  after(async () => {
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'în preparare' })
    });
    const prepData = await resPrep.json();
    assert.equal(prepData.order.status, 'în preparare');

    // Trecere în gata
    const resGata = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'gata' })
    });
    const gataData = await resGata.json();
    assert.equal(gataData.order.status, 'gata');
    assert.ok(gataData.order.ready_at > 0);
  });

  it('5. POST /api/payments încasează consumul cumulativ și generează Nota de Plată PDF (D-007, D-008)', async () => {
    // Încasare masa 3 (avea comanda de 56 lei plasată anterior)
    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    const resInv = await fetch(`${baseUrl}/api/admin/inventory`);
    const dataInv = await resInv.json();
    assert.equal(dataInv.success, true);
    assert.equal(dataInv.inventory.length, 21);

    const burtaBefore = dataInv.inventory.find(i => i.id === 'burta_vita').current_stock;

    // Aprovizionare cu 15 porții
    const resRestock = await fetch(`${baseUrl}/api/admin/restock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

  it('9. POST /api/orders cu pay_online=true marchează comanda achitată online, păstrează masa ocupată și emite Notă de Plată PDF', async () => {
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 7,
        pay_online: true,
        client_supplied_price: 1.00,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: [] }]
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.order.status, 'plasată');
    assert.equal(data.order.payment_status, 'achitată');
    assert.equal(data.order.payment_method, 'Online');
    assert.equal(data.order.total_price, 24.00);
    assert.ok(data.order.pdf_url.startsWith('/receipts/nota_plata_'));

    const resTable = await fetch(`${baseUrl}/api/tables`);
    const tablesData = await resTable.json();
    const t7 = tablesData.tables.find(t => t.table_number === 7);
    assert.equal(t7.status, 'ocupată');
  });

  it('10. Consum mixt (plătit online + neachitat) pe aceeași masă nu dublează încasarea și păstrează masa ocupată până la servire', async () => {
    // Comandă suplimentară neachitată pe Masa 7 (Ciorbă de văcuță: 18 lei)
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 7,
        items: [{ dish_id: 'ciorba_vacuta', quantity: 1, extras: [] }]
      })
    });
    assert.equal(ordRes.status, 201);

    // Verificare sumar masă: 2 comenzi active, 1 neachitată (18 lei) + 24 lei achitați online
    const tableOrdersRes = await fetch(`${baseUrl}/api/orders/table/7`);
    const tableOrders = await tableOrdersRes.json();
    assert.equal(tableOrders.orders.length, 2);
    assert.equal(tableOrders.unpaid_orders.length, 1);
    assert.equal(tableOrders.total_amount, 18.00);
    assert.equal(tableOrders.paid_online_amount, 24.00);

    // Clientul achită online restul neachitat din meniu / QR -> se încasează doar 18 lei, masa rămâne ocupată (comenzile sunt în bucătărie)
    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: 7, payment_method: 'Online' })
    });
    assert.equal(payRes.status, 201);
    const payData = await payRes.json();
    assert.equal(payData.payment.total_amount, 18.00);
    assert.equal(payData.payment.payment_method, 'Online');
    assert.equal(payData.payment.table_freed, false);

    const resTable = await fetch(`${baseUrl}/api/tables`);
    const tablesData = await resTable.json();
    const t7 = tablesData.tables.find(t => t.table_number === 7);
    assert.equal(t7.status, 'ocupată');
  });

  it('11. GET /api/orders?sort=desc&limit=2&includeCounts=true oferă Admin-ului lista paginată cu contoare și status plată', async () => {
    const res = await fetch(`${baseUrl}/api/orders?sort=desc&limit=2&offset=0&includeCounts=true`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.orders.length, 2);
    assert.ok(data.counts && data.counts.total >= 3);

    const fullRes = await fetch(`${baseUrl}/api/orders?sort=desc&table_number=7`);
    const fullData = await fullRes.json();
    const paidOnlineOrder = fullData.orders.find(o => o.table_number === 7 && o.payment_method === 'Online');
    assert.ok(paidOnlineOrder);
    assert.equal(paidOnlineOrder.payment_status, 'achitată');
    assert.ok(paidOnlineOrder.pdf_url.startsWith('/receipts/nota_plata_'));
  });

  it('12. POST /api/payments/online achită nota mesei și nu eliberează prematur masa la încasare mixtă Casier + Online', async () => {
    // Masa 8: Comandă 1 plătită online (rămâne 'plasată' la KDS), Comandă 2 neachitată
    const o1 = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 8,
        pay_online: true,
        items: [{ dish_id: 'ciorba_burta', quantity: 1 }]
      })
    });
    assert.equal(o1.status, 201);
    const o1Data = await o1.json();

    const o2 = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 8,
        items: [{ dish_id: 'cartofi_branza', quantity: 1 }]
      })
    });
    assert.equal(o2.status, 201);

    // Casierul încasează Comandă 2 prin Numerar; Comandă 1 (online, încă 'plasată') NU este finalizată și masa rămâne ocupată
    const cashPay = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: 8, payment_method: 'Numerar' })
    });
    assert.equal(cashPay.status, 201);
    const cashData = await cashPay.json();
    assert.equal(cashData.payment.total_amount, 16.00);
    assert.equal(cashData.payment.table_freed, false);

    const o1Check = await (await fetch(`${baseUrl}/api/orders/${o1Data.order.order_id}`)).json();
    assert.equal(o1Check.order.status, 'plasată');

    // Masa 9: Comandă plătită prin /api/payments/online după ce a fost servită -> eliberează masa
    const o3 = await (await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 9,
        items: [{ dish_id: 'cartofi_branza', quantity: 1 }]
      })
    })).json();
    await fetch(`${baseUrl}/api/orders/${o3.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'gata' })
    });
    await fetch(`${baseUrl}/api/orders/${o3.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'servită' })
    });

    const onlinePay = await fetch(`${baseUrl}/api/payments/online`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: 9 })
    });
    assert.equal(onlinePay.status, 201);
    const onlinePayData = await onlinePay.json();
    assert.equal(onlinePayData.payment.payment_method, 'Online');
    assert.equal(onlinePayData.payment.table_freed, true);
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
});
