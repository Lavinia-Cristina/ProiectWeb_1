/**
 * tests/offersAndReservations.test.js
 * Teste automate pentru Twist P02:
 * - Sistem de oferte (Happy Hour, 2+1, procent pe categorie) cu prioritate și non-cumulare (minim 4 teste de conflict)
 * - Modificatori "fără" la preparate (preț nemodificat, ingredient secundar nescăzut din stoc)
 * - Rezervare temporară a ingredientelor (TTL 10 min) pentru comenzi neconfirmate
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const TEST_DB = path.join(os.tmpdir(), `proiectweb_twist_p02_${process.pid}.db`);
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;

const seedDatabase = require('../src/db/seed');
const RestaurantDB = require('../src/db/database');
const OfferService = require('../src/services/offerService');
const app = require('../src/server');

describe('Twist P02: Offers (Conflict & Non-Stacking), "Fără" Modifiers & 10-Min Reservations', () => {
  let server;
  let baseUrl;
  let db;
  let staffCookie;
  let prevEnv;

  before(async () => {
    const testStaffPass = crypto.randomBytes(12).toString('hex');
    prevEnv = {
      STAFF_USERNAME: process.env.STAFF_USERNAME,
      STAFF_PASSWORD: process.env.STAFF_PASSWORD,
      SESSION_SECRET: process.env.SESSION_SECRET
    };
    process.env.STAFF_USERNAME = 'staff_res_test';
    process.env.STAFF_PASSWORD = testStaffPass;
    process.env.SESSION_SECRET = crypto.randomBytes(16).toString('hex');

    seedDatabase(TEST_DB);
    db = new RestaurantDB(TEST_DB);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff_res_test', password: testStaffPass })
    });
    assert.equal(loginRes.status, 200);
    staffCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  });

  after(async () => {
    if (prevEnv) {
      for (const [key, val] of Object.entries(prevEnv)) {
        if (val === undefined) delete process.env[key];
        else process.env[key] = val;
      }
    }
    if (db) db.close();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (fs.existsSync(TEST_DB)) {
      try { fs.unlinkSync(TEST_DB); } catch {}
    }
  });

  // ==============================================================
  // 1. TESTE DE CONFLICT & NON-CUMULARE OFERTE (MINIM 4 SCENARII)
  // ==============================================================

  it('Conflict 1: Happy Hour (prioritate 100) bate 2+1 (prioritate 60) pe Bere (qty=3) în intervalul 14:00-17:00, fără cumulare', () => {
    const offers = db.getOffers();
    const bereDish = { id: 'bere_ursus_500', name: 'Ursus', category: 'Bere', price: 12.00 };
    const hhTime = new Date(2026, 10, 26, 15, 30, 0); // 15:30 local

    const evalRes = OfferService.evaluateItemOffer({
      dish: bereDish,
      quantity: 3,
      offers,
      now: hhTime
    });

    assert.equal(evalRes.applied_offer.id, 'offer_happy_hour');
    assert.equal(evalRes.base_subtotal, 36.00);
    assert.equal(evalRes.discount_amount, 7.20); // -20% din 36, NU și -12 lei din 2+1
    assert.equal(evalRes.final_subtotal, 28.80);
    assert.ok(evalRes.skipped_offers.some(o => o.id === 'offer_2plus1'));

    // Verificăm și prin DB placeOrderAtomic cu evaluationDate injectat
    const order = db.placeOrderAtomic({
      table_number: 1,
      items: [{ dish_id: 'bere_ursus_500', quantity: 3 }],
      evaluationDate: hhTime
    });
    assert.equal(order.total_price, 28.80);
    assert.equal(order.discount_total, 7.20);
  });

  it('Conflict 2: În afara Happy Hour (19:00), 2+1 (prioritate 60) devine activ pe Bere (qty=3)', () => {
    const offers = db.getOffers();
    const bereDish = { id: 'bere_ursus_500', name: 'Ursus', category: 'Bere', price: 12.00 };
    const eveningTime = new Date(2026, 10, 26, 19, 0, 0); // 19:00 local

    const evalRes = OfferService.evaluateItemOffer({
      dish: bereDish,
      quantity: 3,
      offers,
      now: eveningTime
    });

    assert.equal(evalRes.applied_offer.id, 'offer_2plus1');
    assert.equal(evalRes.base_subtotal, 36.00);
    assert.equal(evalRes.discount_amount, 12.00); // 1 bere gratuită din 3
    assert.equal(evalRes.final_subtotal, 24.00);

    const order = db.placeOrderAtomic({
      table_number: 1,
      items: [{ dish_id: 'bere_ursus_500', quantity: 3 }],
      evaluationDate: eveningTime
    });
    assert.equal(order.total_price, 24.00);
    assert.equal(order.discount_total, 12.00);
  });

  it('Conflict 3: 2+1 (prioritate 60) bate Procent pe categorie (prioritate 30) pe același preparat (Mititei, qty=3)', () => {
    const offers = [
      ...db.getOffers(),
      {
        id: 'offer_cat_alte',
        name: 'Promoție Alte Preparate (-15%)',
        type: 'category_percent',
        priority: 30,
        target_categories: ['Alte Preparate'],
        target_dish_ids: [],
        discount_percent: 15,
        start_hour: null,
        end_hour: null,
        active: 1
      }
    ];
    const mititeiDish = { id: 'mititei', name: 'Mititei (1 bucată)', category: 'Alte Preparate', price: 7.00 };

    const evalRes = OfferService.evaluateItemOffer({
      dish: mititeiDish,
      quantity: 3,
      offers,
      now: new Date(2026, 10, 26, 19, 0, 0)
    });

    assert.equal(evalRes.applied_offer.id, 'offer_2plus1');
    assert.equal(evalRes.discount_amount, 7.00);
    assert.equal(evalRes.final_subtotal, 14.00);
    assert.ok(evalRes.skipped_offers.some(o => o.id === 'offer_cat_alte'));
  });

  it('Conflict 4: Când 2+1 nu este eligibil (qty=2), se aplică oferta de rezervă Procent pe categorie (prioritate 30)', () => {
    const offers = [
      ...db.getOffers(),
      {
        id: 'offer_cat_alte',
        name: 'Promoție Alte Preparate (-15%)',
        type: 'category_percent',
        priority: 30,
        target_categories: ['Alte Preparate'],
        target_dish_ids: [],
        discount_percent: 15,
        start_hour: null,
        end_hour: null,
        active: 1
      }
    ];
    const mititeiDish = { id: 'mititei', name: 'Mititei (1 bucată)', category: 'Alte Preparate', price: 7.00 };

    const evalRes = OfferService.evaluateItemOffer({
      dish: mititeiDish,
      quantity: 2,
      offers,
      now: new Date(2026, 10, 26, 19, 0, 0)
    });

    assert.equal(evalRes.applied_offer.id, 'offer_cat_alte');
    assert.equal(evalRes.base_subtotal, 14.00);
    assert.equal(evalRes.discount_amount, 2.10); // 15% din 14.00
    assert.equal(evalRes.final_subtotal, 11.90);
  });

  it('Conflict 5 (API + D-004): Comandă multi-articol cu non-cumulare per articol și ignorare fraudă client', async () => {
    // 3x Mititei (2+1 -> 21 - 7 = 14 lei) + 2x Tiramisu (Desert -15% -> 40 - 6 = 34 lei) = 48.00 lei
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 2,
        client_supplied_price: 0.50,
        discount_amount: 999,
        offer_id: 'fake_offer',
        items: [
          { dish_id: 'mititei', quantity: 3 },
          { dish_id: 'tiramisu', quantity: 2 }
        ]
      })
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.order.total_price, 48.00);
    assert.equal(data.order.discount_total, 13.00);
    assert.equal(data.order.items[0].applied_offer.id, 'offer_2plus1');
    assert.equal(data.order.items[1].applied_offer.id, 'offer_category_desert');
  });

  // ==============================================================
  // 2. TESTE MODIFICATORI "FĂRĂ" LA PREPARATE
  // ==============================================================

  it('Modificator "fără": nu scade ingredientele secundare omise din stoc, păstrează prețul și respinge omiterea ingredientului principal', async () => {
    const stockBefore = db.getStockMap();

    // Ciorbă de burtă (24.00 LEI) fără smântână și fără pâine
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 3,
        items: [{
          dish_id: 'ciorba_burta',
          quantity: 2,
          omit_ingredients: ['smantana', 'paine']
        }]
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.order.total_price, 48.00); // Preț neschimbat
    assert.equal(data.order.items[0].omitted_ingredients.length, 2);

    const stockAfter = db.getStockMap();
    assert.equal(stockAfter.burta_vita, stockBefore.burta_vita - 2);
    assert.equal(stockAfter.smantana, stockBefore.smantana); // Nescăzut!
    assert.equal(stockAfter.paine, stockBefore.paine);       // Nescăzut!

    // Respinge omiterea ingredientului principal (burta_vita)
    const badPrimary = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 3,
        items: [{
          dish_id: 'ciorba_burta',
          quantity: 1,
          omit_ingredients: ['burta_vita']
        }]
      })
    });
    assert.equal(badPrimary.status, 400);

    // Respinge modificatori duplicați
    const badDup = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 3,
        items: [{
          dish_id: 'ciorba_burta',
          quantity: 1,
          omit_ingredients: ['smantana', 'smantana']
        }]
      })
    });
    assert.equal(badDup.status, 400);
  });

  // ==============================================================
  // 3. TESTE REZERVARE TEMPORARĂ INGREDIENTE (10 MIN)
  // ==============================================================

  it('Rezervare temporară 10 min: blochează stocul, exclude din KDS până la confirmare, permite confirmare / anulare și expiră după 10 min', async () => {
    const stockNow = db.getStockMap();
    const burtaAvail = stockNow.burta_vita; // 58 rămase după testul anterior
    assert.ok(burtaAvail >= 5);

    // 1. Rezervăm (burtaAvail - 1) porții pe Masa 4 (în două linii <= 50/linie, neconfirmată 10 min)
    const reserveQty = burtaAvail - 1;
    const reserveItems = reserveQty > 50
      ? [{ dish_id: 'ciorba_burta', quantity: 50 }, { dish_id: 'ciorba_burta', quantity: reserveQty - 50 }]
      : [{ dish_id: 'ciorba_burta', quantity: reserveQty }];
    const resReserve = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 4,
        confirm: false,
        items: reserveItems
      })
    });
    assert.equal(resReserve.status, 201);
    const reserveData = await resReserve.json();
    assert.equal(reserveData.order.status, 'neconfirmată');
    assert.ok(reserveData.order.reservation_expires_at > Date.now() + 9 * 60 * 1000);

    // Altă masă NU poate comanda 2 porții cât timp stocul este rezervat (mai e doar 1 porție)
    const resBlocked = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 5,
        items: [{ dish_id: 'ciorba_burta', quantity: 2 }]
      })
    });
    assert.equal(resBlocked.status, 409);

    // Comanda neconfirmată NU apare în KDS (activeOnly=true)
    const kdsRes = await (await fetch(`${baseUrl}/api/orders?activeOnly=true`, {
      headers: { Cookie: staffCookie }
    })).json();
    assert.ok(!kdsRes.orders.some(o => o.id === reserveData.order.order_id));

    // Apare în pending_reservations pentru Masa 4
    const t4Res = await (await fetch(`${baseUrl}/api/orders/table/4`)).json();
    assert.equal(t4Res.pending_reservations.length, 1);

    // 2. Anulare rezervare -> eliberează stocul imediat
    const cancelRes = await fetch(`${baseUrl}/api/orders/${reserveData.order.order_id}/cancel`, {
      method: 'POST'
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(db.getStockMap().burta_vita, burtaAvail);

    // 3. Rezervare nouă + Confirmare -> intră în 'plasată' (KDS)
    const res2 = await (await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 6,
        confirm: false,
        items: [{ dish_id: 'ciorba_burta', quantity: 2 }]
      })
    })).json();
    assert.equal(res2.order.status, 'neconfirmată');

    const confRes = await fetch(`${baseUrl}/api/orders/${res2.order.order_id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pay_online: false })
    });
    assert.equal(confRes.status, 200);
    const confData = await confRes.json();
    assert.equal(confData.order.status, 'plasată');
    assert.equal(confData.order.reservation_expires_at, null);

    const kdsAfterConf = await (await fetch(`${baseUrl}/api/orders?activeOnly=true`, {
      headers: { Cookie: staffCookie }
    })).json();
    assert.ok(kdsAfterConf.orders.some(o => o.id === res2.order.order_id));

    // 4. Expirare automată după 10 minute -> restaurează stocul și blochează confirmarea tardivă
    const stockBeforeExp = db.getStockMap().burta_vita;
    const res3 = await (await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 11,
        confirm: false,
        items: [{ dish_id: 'ciorba_burta', quantity: 3 }]
      })
    })).json();
    assert.equal(db.getStockMap().burta_vita, stockBeforeExp - 3);

    // Simulăm trecerea a 10 minute + 1 secundă
    const expiredResult = db.expireStaleReservations(res3.order.reservation_expires_at + 1000);
    assert.ok(expiredResult.order_ids.includes(res3.order.order_id));
    assert.equal(db.getStockMap().burta_vita, stockBeforeExp);

    const lateConfirm = await fetch(`${baseUrl}/api/orders/${res3.order.order_id}/confirm`, {
      method: 'POST'
    });
    assert.equal(lateConfirm.status, 410);
  });

  it('API & UI integration: /api/offers, /api/orders/preview, /api/menu și ecranele client/waiter/kds conțin suportul complet Twist P02', async () => {
    const offersRes = await (await fetch(`${baseUrl}/api/offers`)).json();
    assert.equal(offersRes.success, true);
    assert.equal(offersRes.offers.length, 3);

    const menuRes = await (await fetch(`${baseUrl}/api/menu`)).json();
    assert.equal(menuRes.success, true);
    assert.ok(Array.isArray(menuRes.offers));
    const burta = menuRes.menu.find(d => d.id === 'ciorba_burta');
    assert.ok(burta.removable_ingredients.some(r => r.ingredient_id === 'smantana'));

    const prevRes = await (await fetch(`${baseUrl}/api/orders/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ dish_id: 'tiramisu', quantity: 2, omit_ingredients: [] }]
      })
    })).json();
    assert.equal(prevRes.success, true);
    assert.equal(prevRes.preview.total_price, 34.00);
    assert.equal(prevRes.preview.discount_total, 6.00);

    const clientHtml = fs.readFileSync(path.join(__dirname, '../public/client-menu.html'), 'utf8');
    assert.match(clientHtml, /order-modal-omit-list/);
    assert.match(clientHtml, /pending-reservations-section/);
    assert.match(clientHtml, /\/api\/orders\/preview/);

    const waiterHtml = fs.readFileSync(path.join(__dirname, '../public/waiter.html'), 'utf8');
    assert.match(waiterHtml, /omit-container/);
    assert.match(waiterHtml, /draft-offer-banner/);

    const kdsHtml = fs.readFileSync(path.join(__dirname, '../public/kds.html'), 'utf8');
    assert.match(kdsHtml, /omit-tag/);
  });
});
