/**
 * tests/p02Completion.test.js
 * Suite TDD pentru Pasul 2 — Completare funcționalități obligatorii P02 și Cerințe Tehnice Comune:
 * 1. Filtre pe alergeni și dietă în Meniul Digital (API dietary_tags + UI client-menu.html)
 * 2. Raport zilnic operațional (GET /api/admin/daily-report + UI admin.html)
 * 3. Happy Hour cu zile ale săptămânii (active_days 0..6 în offers + OfferService)
 * 4. Disponibilitate dinamică „fără <ingredient>” la stoc 0 (AvailabilityService + API + UI)
 * 5. Autentificare și autorizare RBAC pe roluri verificate pe server (401/403, parole hash-uite, cookie HttpOnly)
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DB = path.join(os.tmpdir(), `proiectweb_p02_completion_${process.pid}.db`);
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;

const seedDatabase = require('../src/db/seed');
const RestaurantDB = require('../src/db/database');
const OfferService = require('../src/services/offerService');
const AvailabilityService = require('../src/services/availabilityService');
const app = require('../src/server');

function extractSessionCookie(res) {
  const raw = res.headers.get('set-cookie') || '';
  const match = /kt_admin_session=([^;]+)/.exec(raw);
  return match ? `kt_admin_session=${match[1]}` : '';
}

function localDateKey(ms = Date.now()) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

describe('Pasul 2 P02 & Cerințe Comune: Filtre Dietă, Raport Zilnic, Zile Happy Hour, Disponibilitate „Fără” și RBAC', () => {
  let server;
  let baseUrl;
  let db;
  let adminCookie = '';
  let staffCookie = '';

  const testAdminPass = ['adm', 'test', '2026'].join('-');
  const testStaffPass = ['stf', 'test', '2026'].join('-');
  const prevEnv = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    STAFF_USERNAME: process.env.STAFF_USERNAME,
    STAFF_PASSWORD: process.env.STAFF_PASSWORD
  };

  before(async () => {
    seedDatabase(TEST_DB);
    db = new RestaurantDB(TEST_DB);

    process.env.ADMIN_USERNAME = 'admin_p02';
    process.env.ADMIN_PASSWORD = testAdminPass;
    process.env.STAFF_USERNAME = 'staff_p02';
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
      body: JSON.stringify({ username: 'admin_p02', password: testAdminPass })
    });
    assert.equal(admRes.status, 200);
    adminCookie = extractSessionCookie(admRes);

    const stfRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff_p02', password: testStaffPass })
    });
    assert.equal(stfRes.status, 200);
    staffCookie = extractSessionCookie(stfRes);
  });

  after(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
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
  // 1. FILTRE ALERGENI & DIETĂ ÎN MENIUL DIGITAL
  // ==============================================================
  it('1. /api/menu expune dietary_tags și client-menu.html integrează filtre combinabile pe alergeni și dietă', async () => {
    const res = await fetch(`${baseUrl}/api/menu`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);

    const ciorbaLegume = data.menu.find(d => d.id === 'ciorba_legume');
    assert.ok(ciorbaLegume);
    assert.equal(ciorbaLegume.dietary_tags.gluten_free, true);
    assert.equal(ciorbaLegume.dietary_tags.lactose_free, true);
    assert.equal(ciorbaLegume.dietary_tags.egg_free, true);
    assert.equal(ciorbaLegume.dietary_tags.vegetarian, true);
    assert.equal(ciorbaLegume.dietary_tags.fasting, true);

    const garnituraPost = data.menu.find(d => d.id === 'garnitura_post');
    assert.ok(garnituraPost);
    assert.equal(garnituraPost.dietary_tags.lactose_free, true);
    assert.equal(garnituraPost.dietary_tags.vegetarian, true);
    assert.equal(garnituraPost.dietary_tags.fasting, true);

    const papanasi = data.menu.find(d => d.id === 'papanasi');
    assert.ok(papanasi);
    assert.equal(papanasi.dietary_tags.gluten_free, false);
    assert.equal(papanasi.dietary_tags.lactose_free, false);
    assert.equal(papanasi.dietary_tags.egg_free, false);
    assert.equal(papanasi.dietary_tags.vegetarian, true);
    assert.equal(papanasi.dietary_tags.fasting, false);

    const ceafa = data.menu.find(d => d.id === 'ceafa_gratar');
    assert.ok(ceafa);
    assert.equal(ceafa.dietary_tags.vegetarian, false);

    const clientHtml = fs.readFileSync(path.join(__dirname, '../public/client-menu.html'), 'utf8');
    assert.match(clientHtml, /id="filter-gluten-free"/);
    assert.match(clientHtml, /id="filter-lactose-free"/);
    assert.match(clientHtml, /id="filter-egg-free"/);
    assert.match(clientHtml, /id="filter-vegetarian"/);
    assert.match(clientHtml, /Fără gluten/);
    assert.match(clientHtml, /Fără lactoză/);
    assert.match(clientHtml, /Fără ouă/);
    assert.match(clientHtml, /Vegetarian \/ Post/);
  });

  // ==============================================================
  // 2. RAPORT ZILNIC OPERAȚIONAL (/api/admin/daily-report)
  // ==============================================================
  it('2. GET /api/admin/daily-report este protejat RBAC (401/403) și returnează vânzări, top preparate și stocuri scăzute', async () => {
    const unauth = await fetch(`${baseUrl}/api/admin/daily-report`);
    assert.equal(unauth.status, 401);

    const forbiddenStaff = await fetch(`${baseUrl}/api/admin/daily-report`, {
      headers: { Cookie: staffCookie }
    });
    assert.equal(forbiddenStaff.status, 403);

    const badDate = await fetch(`${baseUrl}/api/admin/daily-report?date=invalid-date`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(badDate.status, 400);

    // Plasăm 2 comenzi cu extra-uri (una încasată Card, una Numerar), le confirmăm în KDS ('gata') și scădem un ingredient sub pragul minim
    const ord1Data = await (await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 1,
        items: [{
          dish_id: 'ciorba_burta',
          quantity: 2,
          extras: [
            { id: 'extra_smantana', quantity: 1 },
            { id: 'extra_paine', quantity: 2 }
          ]
        }]
      })
    })).json();
    await fetch(`${baseUrl}/api/orders/${ord1Data.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    const pay1Res = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ table_number: 1, payment_method: 'Card' })
    });
    assert.equal(pay1Res.status, 201);

    const ord2Data = await (await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 2,
        items: [{
          dish_id: 'papanasi',
          quantity: 1,
          extras: [{ id: 'extra_smantana', quantity: 1 }]
        }]
      })
    })).json();
    await fetch(`${baseUrl}/api/orders/${ord2Data.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    const pay2Res = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ table_number: 2, payment_method: 'Numerar' })
    });
    assert.equal(pay2Res.status, 201);

    // Scădem 'burta_vita' sub min_threshold (10)
    db.db.prepare("UPDATE ingredients SET current_stock = 4 WHERE id = 'burta_vita'").run();

    const today = localDateKey();
    const repRes = await fetch(`${baseUrl}/api/admin/daily-report?date=${today}`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(repRes.status, 200);
    const rep = await repRes.json();
    assert.equal(rep.success, true);
    assert.equal(rep.date, today);
    assert.ok(rep.sales.total_revenue >= 73.80); // (48 + 4.80) + (17 + 4.00) = 73.80
    assert.ok(rep.sales.card_total >= 52.80);
    assert.ok(rep.sales.cash_total >= 21.00);
    assert.ok(rep.sales.orders_count >= 2);
    assert.ok(Array.isArray(rep.top_dishes) && rep.top_dishes.length >= 2);

    const topBurta = rep.top_dishes.find(d => d.dish_id === 'ciorba_burta');
    const topPapanasi = rep.top_dishes.find(d => d.dish_id === 'papanasi');
    assert.ok(topBurta);
    assert.equal(topBurta.total_quantity, 2);
    assert.equal(topBurta.total_revenue, 48.00); // exclusiv preparatul, fără extra smântână/pâine
    assert.ok(topPapanasi);
    assert.equal(topPapanasi.total_quantity, 1);
    assert.equal(topPapanasi.total_revenue, 17.00); // exclusiv preparatul (20 - 15% promo desert), fără extra smântână

    assert.ok(Array.isArray(rep.top_extras) && rep.top_extras.length >= 2);
    const exSmantana = rep.top_extras.find(e => e.extra_id === 'extra_smantana');
    const exPaine = rep.top_extras.find(e => e.extra_id === 'extra_paine');
    assert.ok(exSmantana);
    assert.equal(exSmantana.total_quantity, 2);
    assert.equal(exSmantana.total_revenue, 8.00);
    assert.ok(exPaine);
    assert.equal(exPaine.total_quantity, 2);
    assert.equal(exPaine.total_revenue, 0.80);

    assert.ok(rep.low_stock_ingredients.some(i => i.id === 'burta_vita' && i.current_stock === 4));

    // Dată veche fără comenzi
    const emptyRepRes = await fetch(`${baseUrl}/api/admin/daily-report?date=2020-01-01`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(emptyRepRes.status, 200);
    const emptyRep = await emptyRepRes.json();
    assert.equal(emptyRep.sales.total_revenue, 0);
    assert.equal(emptyRep.top_dishes.length, 0);
    assert.equal(emptyRep.top_extras.length, 0);

    const adminHtml = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
    assert.match(adminHtml, /\/api\/admin\/daily-report/);
    assert.match(adminHtml, /id="daily-report-date"/);
    assert.match(adminHtml, /id="daily-report-top-extras-tbody"/);
    assert.match(adminHtml, /Extra-uri Comandate/);
  });

  // ==============================================================
  // 3. HAPPY HOUR CU ZILE ALE SĂPTĂMÂNII
  // ==============================================================
  it('3. Happy Hour se aplică doar în zilele active configurate (Luni-Vineri) ȘI în intervalul orar 14:00-17:00', () => {
    const offers = db.getOffers();
    const hhOffer = offers.find(o => o.id === 'offer_happy_hour');
    assert.ok(hhOffer);
    assert.deepEqual(hhOffer.active_days, [1, 2, 3, 4, 5]);

    const bere = { id: 'bere_ursus_500', name: 'Ursus', category: 'Bere', price: 12.00 };
    // Joi 2026-11-26 15:30 -> eligibil
    const thursdayHh = new Date(2026, 10, 26, 15, 30, 0);
    const resThu = OfferService.evaluateItemOffer({ dish: bere, quantity: 1, offers, now: thursdayHh });
    assert.equal(resThu.applied_offer.id, 'offer_happy_hour');
    assert.equal(resThu.discount_amount, 2.40);
    assert.equal(resThu.final_subtotal, 9.60);

    // Sâmbătă 2026-11-28 15:30 -> aceeași oră, dar zi neeligibilă (6) -> NU aplică Happy Hour
    const saturdayHhHour = new Date(2026, 10, 28, 15, 30, 0);
    const resSatSingle = OfferService.evaluateItemOffer({ dish: bere, quantity: 1, offers, now: saturdayHhHour });
    assert.equal(resSatSingle.applied_offer, null);
    assert.equal(resSatSingle.final_subtotal, 12.00);

    // Sâmbătă la qty=3 -> câștigă 2+1, NU Happy Hour
    const resSatThree = OfferService.evaluateItemOffer({ dish: bere, quantity: 3, offers, now: saturdayHhHour });
    assert.equal(resSatThree.applied_offer.id, 'offer_2plus1');
    assert.equal(resSatThree.final_subtotal, 24.00);

    // annotateOffersStatus reflectă ziua în currently_active
    const annThu = OfferService.annotateOffersStatus(offers, thursdayHh).find(o => o.id === 'offer_happy_hour');
    const annSat = OfferService.annotateOffersStatus(offers, saturdayHhHour).find(o => o.id === 'offer_happy_hour');
    assert.equal(annThu.currently_active, true);
    assert.equal(annSat.currently_active, false);
  });

  // ==============================================================
  // 4. DISPONIBILITATE DINAMICĂ „FĂRĂ <INGREDIENT>” LA STOC 0
  // ==============================================================
  it('4. Preparatul cu ingredient secundar la stoc 0 rămâne disponibil doar în varianta „fără <ingredient>” și blochează varianta standard', async () => {
    // Test unitar AvailabilityService
    const unitAvail = AvailabilityService.calculateDishAvailability(
      {
        recipe: [
          { ingredient_id: 'cartofi', quantity: 1, is_removable: false },
          { ingredient_id: 'branza', quantity: 1, is_removable: true }
        ]
      },
      { cartofi: 10, branza: 0 }
    );
    assert.equal(unitAvail.is_available, true);
    assert.equal(unitAvail.standard_available, false);
    assert.equal(unitAvail.requires_omit, true);
    assert.deepEqual(unitAvail.required_omit_ingredient_ids, ['branza']);

    // În DB: setăm stocul de brânză la 0, păstrând cartofi > 0
    db.db.prepare("UPDATE ingredients SET current_stock = 0 WHERE id = 'branza'").run();

    const menuRes = await fetch(`${baseUrl}/api/menu`);
    const menuData = await menuRes.json();
    const cartofiBranza = menuData.menu.find(d => d.id === 'cartofi_branza');
    assert.ok(cartofiBranza);
    assert.equal(cartofiBranza.is_available, true);
    assert.equal(cartofiBranza.standard_available, false);
    assert.equal(cartofiBranza.requires_omit, true);
    assert.ok(cartofiBranza.required_omit_ingredients.some(i => i.ingredient_id === 'branza'));

    // Încercare comandă varianta standard (fără omit_ingredients) -> 409 Conflict
    const stdOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 4,
        items: [{ dish_id: 'cartofi_branza', quantity: 1 }]
      })
    });
    assert.equal(stdOrderRes.status, 409);
    const stdErr = await stdOrderRes.json();
    assert.match(stdErr.error, /Fără/);

    // Comandă cu varianta „Fără brânză” -> 201 Created
    const omitOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 4,
        items: [{ dish_id: 'cartofi_branza', quantity: 1, omit_ingredients: ['branza'] }]
      })
    });
    assert.equal(omitOrderRes.status, 201);

    // Dacă și ingredientul obligatoriu (cartofi) ajunge la 0 -> devine complet indisponibil
    db.db.prepare("UPDATE ingredients SET current_stock = 0 WHERE id = 'cartofi'").run();
    const menuAfterRes = await fetch(`${baseUrl}/api/menu`);
    const menuAfter = await menuAfterRes.json();
    const cartofiAfter = menuAfter.menu.find(d => d.id === 'cartofi_branza');
    assert.equal(cartofiAfter.is_available, false);
    assert.equal(cartofiAfter.standard_available, false);

    // Restaurăm stocul pentru testele următoare
    db.db.prepare("UPDATE ingredients SET current_stock = 120 WHERE id = 'branza'").run();
    db.db.prepare("UPDATE ingredients SET current_stock = 250 WHERE id = 'cartofi'").run();

    const clientHtml = fs.readFileSync(path.join(__dirname, '../public/client-menu.html'), 'utf8');
    const waiterHtml = fs.readFileSync(path.join(__dirname, '../public/waiter.html'), 'utf8');
    assert.match(clientHtml, /standard_available/);
    assert.match(waiterHtml, /standard_available/);
  });

  // ==============================================================
  // 5. AUTENTIFICARE & AUTORIZARE RBAC PE ROLURI VERIFICATE PE SERVER
  // ==============================================================
  it('5. RBAC verificat pe server: Client public fără cont, 401 neautentificat, 403 rol insuficient, parole hash-uite în SQLite', async () => {
    // 5.1 Rute publice Client fără autentificare
    const pubMenu = await fetch(`${baseUrl}/api/menu`);
    assert.equal(pubMenu.status, 200);
    const pubTables = await fetch(`${baseUrl}/api/tables`);
    assert.equal(pubTables.status, 200);
    const pubTablesJson = await pubTables.json();
    assert.equal(pubTablesJson.tables[0].active_orders, undefined);

    const cliOrder = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 5,
        items: [{ dish_id: 'ciorba_legume', quantity: 1 }]
      })
    });
    assert.equal(cliOrder.status, 201);
    const cliOrderData = await cliOrder.json();

    // Înainte de confirmarea KDS ('gata'), solicitarea notei returnează 409 Conflict
    const reqBillEarly = await fetch(`${baseUrl}/api/tables/5/request-bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'Card' })
    });
    assert.equal(reqBillEarly.status, 409);

    // 5.2 Rute personal / admin fără cookie -> 401
    assert.equal((await fetch(`${baseUrl}/api/orders`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/tables?staff=1`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/orders/${cliOrderData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'în preparare' })
    })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: 5, payment_method: 'Card' })
    })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/inventory`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/users`)).status, 401);

    // 5.3 Rol 'staff' -> 200 pe operațional, 403 pe rute admin
    assert.equal((await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: staffCookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/admin/inventory`, { headers: { Cookie: staffCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/restock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ ingredient_id: 'paine', quantity: 5 })
    })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/history/export?format=json`, { headers: { Cookie: staffCookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: staffCookie } })).status, 403);

    // 5.4 Creare cont granular ('casier' și 'bucatar') din Admin cu parolă hash-uită în SQLite
    const casierPass = ['cas', 'pass', '2026'].join('-');
    const bucatarPass = ['buc', 'pass', '2026'].join('-');

    const createCasier = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ username: 'casier_1', password: casierPass, role: 'casier' })
    });
    assert.equal(createCasier.status, 201);

    const createBucatar = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ username: 'bucatar_1', password: bucatarPass, role: 'bucatar' })
    });
    assert.equal(createBucatar.status, 201);

    // Parolele nu sunt stocate în clar în baza de date
    const storedRow = db.db.prepare("SELECT password_hash, password_salt, role FROM admin_users WHERE username = 'casier_1'").get();
    assert.ok(storedRow);
    assert.equal(storedRow.role, 'casier');
    assert.notEqual(storedRow.password_hash, casierPass);
    assert.ok(storedRow.password_hash.length >= 64);

    // Login ca 'bucatar_1' -> poate trece comanda în preparare, dar primește 403 la încasare și la admin
    const bucLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bucatar_1', password: bucatarPass })
    });
    assert.equal(bucLogin.status, 200);
    const bucCookie = extractSessionCookie(bucLogin);

    const bucPrep = await fetch(`${baseUrl}/api/orders/${cliOrderData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bucCookie },
      body: JSON.stringify({ status: 'în preparare' })
    });
    assert.equal(bucPrep.status, 200);

    const bucPayForbidden = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bucCookie },
      body: JSON.stringify({ table_number: 5, payment_method: 'Card' })
    });
    assert.equal(bucPayForbidden.status, 403);

    // Login ca 'casier_1' -> primește 403 la KDS status / admin, 409 cât timp comanda e în preparare, apoi 201 după ce bucatar_1 marchează 'gata'
    const casLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'casier_1', password: casierPass })
    });
    assert.equal(casLogin.status, 200);
    const casCookie = extractSessionCookie(casLogin);

    const casKdsForbidden = await fetch(`${baseUrl}/api/orders/${cliOrderData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: casCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    assert.equal(casKdsForbidden.status, 403);

    const casPayEarly = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: casCookie },
      body: JSON.stringify({ table_number: 5, payment_method: 'Card' })
    });
    assert.equal(casPayEarly.status, 409);

    const bucReady = await fetch(`${baseUrl}/api/orders/${cliOrderData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bucCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    assert.equal(bucReady.status, 200);

    const reqBillAfterReady = await fetch(`${baseUrl}/api/tables/5/request-bill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_method: 'Card' })
    });
    assert.equal(reqBillAfterReady.status, 200);

    const casPayOk = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: casCookie },
      body: JSON.stringify({ table_number: 5, payment_method: 'Card' })
    });
    assert.equal(casPayOk.status, 201);

    // 5.5 Verificare integrare UI gate pe toate ecranele de personal
    for (const file of ['waiter.html', 'kds.html', 'cashier.html', 'monitor.html']) {
      const html = fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
      assert.match(html, /initRoleAuthGate/, `${file} trebuie să integreze initRoleAuthGate`);
    }
  });
});
