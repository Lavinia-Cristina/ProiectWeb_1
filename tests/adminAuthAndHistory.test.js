/**
 * tests/adminAuthAndHistory.test.js
 * Teste automate pentru autentificarea Admin (login/logout cu nume și parolă, cookie HttpOnly semnat)
 * și exportul / resetarea istoricului (CSV / JSON).
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DB = path.join(os.tmpdir(), `proiectweb_admin_auth_${process.pid}.db`);
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;

const seedDatabase = require('../src/db/seed');
const app = require('../src/server');

describe('Admin Auth & History Download/Reset Tests', () => {
  let server;
  let baseUrl;
  let sessionCookie = '';
  const demoPass = ['demo', 'pass', '2026'].join('-');
  const prevAdminUser = process.env.ADMIN_USERNAME;
  const prevAdminPass = process.env.ADMIN_PASSWORD;

  before(async () => {
    seedDatabase(TEST_DB);
    process.env.ADMIN_USERNAME = 'admin_kt';
    process.env.ADMIN_PASSWORD = demoPass;

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (prevAdminUser === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = prevAdminUser;
    if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPass;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (fs.existsSync(TEST_DB)) {
      try { fs.unlinkSync(TEST_DB); } catch {}
    }
  });

  function extractCookie(res) {
    const raw = res.headers.get('set-cookie') || '';
    const match = /kt_admin_session=([^;]+)/.exec(raw);
    return match ? `kt_admin_session=${match[1]}` : '';
  }

  it('1. Blochează accesul neautentificat la export și reset istoric (401) și raportează sesiunea neautentificată', async () => {
    const sessRes = await fetch(`${baseUrl}/api/admin/session`);
    assert.equal(sessRes.status, 200);
    const sess = await sessRes.json();
    assert.equal(sess.authenticated, false);
    assert.equal(sess.configured, true);
    assert.equal(sess.setup_required, undefined);

    const expRes = await fetch(`${baseUrl}/api/admin/history/export?format=json`);
    assert.equal(expRes.status, 401);

    const resetHistRes = await fetch(`${baseUrl}/api/admin/history/reset`, { method: 'POST' });
    assert.equal(resetHistRes.status, 401);

    const resetAllRes = await fetch(`${baseUrl}/api/admin/reset`, { method: 'POST' });
    assert.equal(resetAllRes.status, 401);
  });

  it('2. Autentifică administratorul doar cu nume și parolă (fără /api/admin/setup) și verifică login/logout', async () => {
    // Endpoint-ul /api/admin/setup nu mai este expus
    const setupRes = await fetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'other', password: demoPass })
    });
    assert.equal(setupRes.status, 404);

    // Parola sau numele greșit -> 401
    const badPassLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_kt', password: 'wrong-password' })
    });
    assert.equal(badPassLogin.status, 401);

    const badUserLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alt_user', password: demoPass })
    });
    assert.equal(badUserLogin.status, 401);

    // Login valid -> 200 și cookie semnat
    const goodLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_kt', password: demoPass })
    });
    assert.equal(goodLogin.status, 200);
    const loginData = await goodLogin.json();
    assert.equal(loginData.authenticated, true);
    assert.equal(loginData.username, 'admin_kt');
    sessionCookie = extractCookie(goodLogin);
    assert.ok(sessionCookie.startsWith('kt_admin_session='));

    const sessCheck = await fetch(`${baseUrl}/api/admin/session`, {
      headers: { Cookie: sessionCookie }
    });
    const sessJson = await sessCheck.json();
    assert.equal(sessJson.authenticated, true);
    assert.equal(sessJson.configured, true);
    assert.equal(sessJson.username, 'admin_kt');

    // Logout -> sesiunea devine neautentificată
    const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie }
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/);

    // Dacă nu există credențiale configurate -> 503 și configured=false
    delete process.env.ADMIN_PASSWORD;
    const unconfSess = await (await fetch(`${baseUrl}/api/admin/session`)).json();
    assert.equal(unconfSess.configured, false);
    const unconfLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_kt', password: demoPass })
    });
    assert.equal(unconfLogin.status, 503);
    process.env.ADMIN_PASSWORD = demoPass;

    // Re-autentificare pentru testele următoare
    const relogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_kt', password: demoPass })
    });
    assert.equal(relogin.status, 200);
    sessionCookie = extractCookie(relogin);
    assert.ok(sessionCookie.startsWith('kt_admin_session='));
  });

  it('3. Exportă istoricul în format JSON și CSV, apoi resetează istoricul păstrând stocul și contul Admin', async () => {
    // Plasăm o comandă, o încasăm cu Cardul prin Casier și înregistrăm un eveniment A/B
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        table_number: 2,
        pay_online: false,
        items: [{ dish_id: 'ciorba_burta', quantity: 1, extras: ['extra_smantana'] }]
      })
    });
    assert.equal(ordRes.status, 201);
    const ordData = await ordRes.json();

    const readyRes = await fetch(`${baseUrl}/api/orders/${ordData.order.order_id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ status: 'gata' })
    });
    assert.equal(readyRes.status, 200);

    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        table_number: 2,
        payment_method: 'Card'
      })
    });
    assert.equal(payRes.status, 201);

    await fetch(`${baseUrl}/api/ab/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        experiment: 'extras_upsell_v1',
        variant: 'B',
        visitor_id: 'v-hist-1',
        event_type: 'view'
      })
    });

    // Verificăm stocul scăzut pentru burta_vita (inițial 60 -> 59)
    const invBefore = await (await fetch(`${baseUrl}/api/admin/inventory`, {
      headers: { Cookie: sessionCookie }
    })).json();
    const burtaBefore = invBefore.inventory.find(i => i.id === 'burta_vita');
    assert.equal(burtaBefore.current_stock, 59);

    // Download JSON
    const jsonRes = await fetch(`${baseUrl}/api/admin/history/export?format=json`, {
      headers: { Cookie: sessionCookie }
    });
    assert.equal(jsonRes.status, 200);
    assert.match(jsonRes.headers.get('content-disposition') || '', /istoric_kontiki_.*\.json/);
    const jsonBody = await jsonRes.json();
    assert.ok(jsonBody.orders.length >= 1);
    assert.ok(jsonBody.payments.length >= 1);
    assert.ok(jsonBody.ab_testing.total_views >= 1);

    // Download CSV
    const csvRes = await fetch(`${baseUrl}/api/admin/history/export?format=csv`, {
      headers: { Cookie: sessionCookie }
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-disposition') || '', /istoric_kontiki_.*\.csv/);
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.ok(csvBuf.subarray(0, 3).equals(Buffer.from([0xEF, 0xBB, 0xBF])), 'CSV trebuie să conțină UTF-8 BOM pentru Excel');
    const csvText = csvBuf.toString('utf8');
    assert.match(csvText, /Comandă/);
    assert.match(csvText, /Plată/);

    // Resetare istoric (fără a șterge stocurile sau contul admin)
    const resetRes = await fetch(`${baseUrl}/api/admin/history/reset`, {
      method: 'POST',
      headers: { Cookie: sessionCookie }
    });
    assert.equal(resetRes.status, 200);

    // Istoricul trebuie să fie gol după reset
    const afterJson = await (await fetch(`${baseUrl}/api/admin/history/export?format=json`, {
      headers: { Cookie: sessionCookie }
    })).json();
    assert.equal(afterJson.orders.length, 0);
    assert.equal(afterJson.payments.length, 0);
    assert.equal(afterJson.ab_testing.total_views, 0);

    // Stocul burta_vita rămâne 59, iar masa 2 devine liberă
    const invAfter = await (await fetch(`${baseUrl}/api/admin/inventory`, {
      headers: { Cookie: sessionCookie }
    })).json();
    const burtaAfter = invAfter.inventory.find(i => i.id === 'burta_vita');
    assert.equal(burtaAfter.current_stock, 59);

    const tablesAfter = await (await fetch(`${baseUrl}/api/tables`)).json();
    const t2 = tablesAfter.tables.find(t => t.table_number === 2);
    assert.equal(t2.status, 'liberă');

    // Contul Admin rămâne valid și după full reset
    const fullResetRes = await fetch(`${baseUrl}/api/admin/reset`, {
      method: 'POST',
      headers: { Cookie: sessionCookie }
    });
    assert.equal(fullResetRes.status, 200);

    const sessAfterFull = await (await fetch(`${baseUrl}/api/admin/session`, {
      headers: { Cookie: sessionCookie }
    })).json();
    assert.equal(sessAfterFull.authenticated, true);
    assert.equal(sessAfterFull.configured, true);
  });

  it('4. Interfața admin.html conține exclusiv login cu nume și parolă (fără setup/confirmare/token) și modalul de resetare', () => {
    const adminHtml = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
    assert.match(adminHtml, /id="admin-auth-section"/);
    assert.match(adminHtml, /id="admin-username-input"/);
    assert.match(adminHtml, /id="admin-password-input"/);
    assert.match(adminHtml, /\/api\/admin\/login/);
    assert.doesNotMatch(adminHtml, /\/api\/admin\/setup/);
    assert.doesNotMatch(adminHtml, /admin-password-confirm-group/);
    assert.doesNotMatch(adminHtml, /staffFetch/);
    assert.match(adminHtml, /\/api\/admin\/history\/export/);
    assert.match(adminHtml, /\/api\/admin\/history\/reset/);
    assert.match(adminHtml, /id="reset-history-modal"/);
  });
});
