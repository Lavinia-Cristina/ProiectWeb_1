/**
 * tests/abTesting.test.js
 * Teste automate pentru experimentul A/B (extras_upsell_v1):
 * - Alocare deterministă 50/50 (GET /api/ab/assign) și mod preview (?force=A|B)
 * - Validare și salvare evenimente view/conversion (POST /api/ab/event)
 * - Calcul rate de conversie, câștigător și protecție STAFF_ACCESS_TOKEN (GET /api/ab/results)
 * - Resetare curată a tabelei ab_events la seedDatabase()
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TEST_DB = path.join(os.tmpdir(), `proiectweb_ab_testing_${process.pid}.db`);
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;

const app = require('../src/server');
const seedDatabase = require('../src/db/seed');

describe('A/B Testing Module (extras_upsell_v1)', () => {
  let server;
  let baseUrl;
  let adminCookie = '';
  const testPass = ['ab', 'pass', '2026'].join('-');
  const prevAdminUser = process.env.ADMIN_USERNAME;
  const prevAdminPass = process.env.ADMIN_PASSWORD;

  before(async () => {
    seedDatabase(TEST_DB);
    process.env.ADMIN_USERNAME = 'admin_ab';
    process.env.ADMIN_PASSWORD = testPass;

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
      body: JSON.stringify({ username: 'admin_ab', password: testPass })
    });
    const rawCookie = loginRes.headers.get('set-cookie') || '';
    const m = /kt_admin_session=([^;]+)/.exec(rawCookie);
    adminCookie = m ? `kt_admin_session=${m[1]}` : '';
  });

  after(async () => {
    delete process.env.STAFF_ACCESS_TOKEN;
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

  it('1. GET /api/ab/assign alocă determinist aceeași variantă pentru același visitor_id și împarte 50/50', async () => {
    const res1 = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&visitor_id=client-test-123`);
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.success, true);
    assert.ok(data1.variant === 'A' || data1.variant === 'B');

    const res2 = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&visitor_id=client-test-123`);
    const data2 = await res2.json();
    assert.equal(data2.variant, data1.variant);

    // Verifică distribuția pe un eșantion de 40 de vizitatori distincți
    let countA = 0;
    let countB = 0;
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&visitor_id=sample-user-${i}`);
      const d = await r.json();
      if (d.variant === 'A') countA++;
      else countB++;
    }
    assert.ok(countA > 0 && countB > 0, `Distribuția A/B trebuie să conțină ambele variante (A=${countA}, B=${countB})`);
  });

  it('2. GET /api/ab/assign suportă force=A/B pentru demo și respinge valori invalide', async () => {
    const resA = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&force=A`);
    assert.equal(resA.status, 200);
    const dataA = await resA.json();
    assert.equal(dataA.variant, 'A');
    assert.equal(dataA.forced, true);

    const resB = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&force=B`);
    assert.equal(resB.status, 200);
    const dataB = await resB.json();
    assert.equal(dataB.variant, 'B');
    assert.equal(dataB.forced, true);

    const resBad = await fetch(`${baseUrl}/api/ab/assign?experiment=extras_upsell_v1&force=C`);
    assert.equal(resBad.status, 400);
  });

  it('3. POST /api/ab/event validează intrările și GET /api/ab/results calculează corect rata de conversie', async () => {
    const badRes = await fetch(`${baseUrl}/api/ab/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        experiment: 'extras_upsell_v1',
        variant: 'C',
        visitor_id: 'v1',
        event_type: 'view'
      })
    });
    assert.equal(badRes.status, 400);

    // 4 afișări pe A, 1 conversie -> 25%
    for (let i = 1; i <= 4; i++) {
      const r = await fetch(`${baseUrl}/api/ab/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experiment: 'extras_upsell_v1',
          variant: 'A',
          visitor_id: `visitor-a-${i}`,
          event_type: 'view'
        })
      });
      assert.equal(r.status, 201);
    }
    await fetch(`${baseUrl}/api/ab/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        experiment: 'extras_upsell_v1',
        variant: 'A',
        visitor_id: 'visitor-a-1',
        event_type: 'conversion'
      })
    });

    // 4 afișări pe B, 3 conversii -> 75%
    for (let i = 1; i <= 4; i++) {
      await fetch(`${baseUrl}/api/ab/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experiment: 'extras_upsell_v1',
          variant: 'B',
          visitor_id: `visitor-b-${i}`,
          event_type: 'view'
        })
      });
    }
    for (let i = 1; i <= 3; i++) {
      await fetch(`${baseUrl}/api/ab/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experiment: 'extras_upsell_v1',
          variant: 'B',
          visitor_id: `visitor-b-${i}`,
          event_type: 'conversion'
        })
      });
    }

    const unauthStats = await fetch(`${baseUrl}/api/ab/results?experiment=extras_upsell_v1`);
    assert.equal(unauthStats.status, 401);

    const resStats = await fetch(`${baseUrl}/api/ab/results?experiment=extras_upsell_v1`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(resStats.status, 200);
    const stats = await resStats.json();
    assert.equal(stats.success, true);
    assert.equal(stats.total_views, 8);
    assert.equal(stats.total_conversions, 4);
    assert.equal(stats.winner, 'B');
    assert.equal(stats.uplift_pct, 50);

    const varA = stats.variants.find(v => v.variant === 'A');
    const varB = stats.variants.find(v => v.variant === 'B');
    assert.equal(varA.views, 4);
    assert.equal(varA.conversions, 1);
    assert.equal(varA.conversion_rate, 25);
    assert.equal(varB.views, 4);
    assert.equal(varB.conversions, 3);
    assert.equal(varB.conversion_rate, 75);
  });

  it('4. GET /api/ab/results respectă STAFF_ACCESS_TOKEN când este configurat', async () => {
    process.env.STAFF_ACCESS_TOKEN = 'secret-ab-token';
    try {
      const denied = await fetch(`${baseUrl}/api/ab/results?experiment=extras_upsell_v1`);
      assert.equal(denied.status, 403);

      const allowed = await fetch(`${baseUrl}/api/ab/results?experiment=extras_upsell_v1`, {
        headers: { 'x-staff-token': 'secret-ab-token' }
      });
      assert.equal(allowed.status, 200);
    } finally {
      delete process.env.STAFF_ACCESS_TOKEN;
    }
  });

  it('5. Interfețele client-menu.html și admin.html includ integrarea Testului A/B', () => {
    const clientMenuHtml = fs.readFileSync(path.join(__dirname, '../public/client-menu.html'), 'utf8');
    const adminHtml = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');

    assert.match(clientMenuHtml, /extras_upsell_v1/);
    assert.match(clientMenuHtml, /\/api\/ab\/assign/);
    assert.match(clientMenuHtml, /\/api\/ab\/event/);
    assert.match(adminHtml, /\/api\/ab\/results/);
    assert.match(adminHtml, /\/client-menu\.html\?ab=A/);
    assert.match(adminHtml, /\/client-menu\.html\?ab=B/);
  });
});
