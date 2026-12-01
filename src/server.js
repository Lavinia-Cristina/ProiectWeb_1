/**
 * src/server.js
 * Serverul principal Express pentru Restaurant Kon Tiki (P02 - 12 Mese).
 * 
 * Implementează:
 * - D-001: Node.js și Express pentru backend
 * - D-002: SSE pentru actualizări în timp real fără polling
 * - D-004: Calcul autoritar al prețurilor pe server și protecție anti-fraudă
 * - D-005 (înlocuit de D-007): Generare server-side QR codes și Note de Plată PDF
 * - D-006, D-008 (înlocuite de D-009): Plată cu cardul și numerar exclusiv prin Casier, marcare automată Încasat la generarea Notei de Plată și interfață Kiosk touch
 * - D-010 & PATTERN-005: Autentificare și autorizare RBAC cu cookie HttpOnly pe server pentru personal/admin; acces public fără cont pentru Client
 * - PATTERN-001: Rutare directă fără formulare blocante de autentificare
 * - PATTERN-002 & PATTERN-003: Alerte KDS în 2 trepte și prioritizare comenzi
 */

const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const RestaurantDB = require('./db/database');
const seedDatabase = require('./db/seed');
const sseHub = require('./realtime/sse');
const QRService = require('./services/qrService');
const PDFService = require('./services/pdfService');
const AllergenService = require('./services/allergenService');
const OfferService = require('./services/offerService');
const compression = require('compression');

const app = express();
app.set('trust proxy', 1);
if (fs.existsSync(path.join(__dirname, '../.env')) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(path.join(__dirname, '../.env'));
  } catch {
    // Ignoră .env invalid sau inaccesibil
  }
}
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../data/restaurant.db');

// Inițializare bază de date
const db = new RestaurantDB(DB_PATH);

// Helper autoritar pentru determinarea domeniului de bază (protecție împotriva Host Header Injection)
function isLocalOrAllowedHost(rawHost) {
  if (!/^[a-zA-Z0-9.:\[\]-]+$/.test(rawHost)) return false;
  if (process.env.ALLOWED_HOSTS) {
    const allowed = process.env.ALLOWED_HOSTS.split(',').map(h => h.trim()).filter(Boolean);
    return allowed.includes(rawHost);
  }
  const hostOnly = rawHost.replace(/:\d{1,5}$/, '').toLowerCase();
  return (
    hostOnly === 'localhost' ||
    hostOnly === '127.0.0.1' ||
    hostOnly === '[::1]' ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostOnly) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostOnly) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostOnly)
  );
}

function getBaseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL;
  const rawHost = (req.get('host') || '').trim();
  if (!rawHost || !isLocalOrAllowedHost(rawHost)) {
    return `http://localhost:${PORT}`;
  }
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${rawHost}`;
}

function setQrCacheHeader(res) {
  res.setHeader('Cache-Control', process.env.BASE_URL ? 'public, max-age=3600' : 'private, no-store');
}

// Guard suplimentar opțional cu token static API; autentificarea principală se face prin sesiune cookie HttpOnly (D-010)
function hasValidStaffToken(req) {
  const configuredToken = process.env.STAFF_ACCESS_TOKEN;
  if (!configuredToken) return false;
  const supplied = req.get('x-staff-token') || '';
  const a = crypto.createHash('sha256').update(String(supplied)).digest();
  const b = crypto.createHash('sha256').update(String(configuredToken)).digest();
  return Boolean(supplied) && crypto.timingSafeEqual(a, b);
}

const ADMIN_SESSION_COOKIE = 'kt_admin_session';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function signAdminSession(username, role = 'admin') {
  const secret = db.getOrCreateSessionSecret();
  const payload = Buffer.from(JSON.stringify({
    u: username,
    r: role,
    exp: Date.now() + ADMIN_SESSION_TTL_MS
  }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSessionCookie(req) {
  const token = parseCookies(req)[ADMIN_SESSION_COOKIE];
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const secret = db.getOrCreateSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded || !decoded.u || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return { username: decoded.u, role: decoded.r || 'admin', exp: decoded.exp };
  } catch {
    return null;
  }
}

function writeAdminSessionCookieHeader(res, value, maxAgeSeconds, isSecure = false) {
  const secureFlag = isSecure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax${secureFlag}; Path=/; Max-Age=${maxAgeSeconds}`
  );
}

function setAdminSessionCookie(res, token, isSecure = false) {
  writeAdminSessionCookieHeader(res, encodeURIComponent(token), Math.floor(ADMIN_SESSION_TTL_MS / 1000), isSecure);
}

function clearAdminSessionCookie(res, isSecure = false) {
  writeAdminSessionCookieHeader(res, '', 0, isSecure);
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    const session = verifyAdminSessionCookie(req);
    if (session) {
      if (!allowedRoles.includes(session.role)) {
        return res.status(403).json({
          success: false,
          error: `Permisiuni insuficiente pentru rolul "${session.role}".`
        });
      }
      req.user = session;
      req.adminUser = session.username;
      return next();
    }
    if (process.env.STAFF_ACCESS_TOKEN) {
      if (hasValidStaffToken(req)) {
        req.user = { username: 'staff-token', role: 'admin' };
        req.adminUser = 'staff-token';
        return next();
      }
      return res.status(403).json({ success: false, error: 'Acces restricționat personalului autorizat.' });
    }
    return res.status(401).json({ success: false, error: 'Autentificare necesară.' });
  };
}

const requireStaffAccess = requireRoles('admin', 'staff', 'ospatar', 'bucatar', 'casier');
const requireAdminSession = requireRoles('admin');

function escapeCsvCell(value) {
  let str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function buildHistoryCsv(exportData) {
  const header = ['Tip', 'ID', 'Data_Ora', 'Masa', 'Stare', 'Metoda_Plata', 'Status_Plata', 'Total_LEI', 'Detalii'];
  const lines = [header.map(escapeCsvCell).join(',')];

  for (const ord of exportData.orders || []) {
    const itemsSummary = (ord.items || []).map(it => {
      const ex = (it.extras && it.extras.length > 0) ? ` (+ ${it.extras.map(e => `${e.quantity ? `${e.quantity}x ` : ''}${e.name}`).join(', ')})` : '';
      return `${it.quantity}x ${it.dish_name || it.dish_id}${ex}`;
    }).join(' | ');

    lines.push([
      'Comandă',
      ord.id,
      new Date(ord.placed_at).toISOString(),
      ord.table_number,
      ord.status,
      ord.payment_method || '',
      ord.payment_status || '',
      Number(ord.total_price || 0).toFixed(2),
      itemsSummary
    ].map(escapeCsvCell).join(','));
  }

  for (const pay of exportData.payments || []) {
    lines.push([
      'Plată',
      pay.id,
      new Date(pay.paid_at).toISOString(),
      pay.table_number,
      'încasată',
      pay.payment_method,
      'achitată',
      Number(pay.total_amount || 0).toFixed(2),
      `Comenzi: ${(pay.order_ids || []).join(';')}`
    ].map(escapeCsvCell).join(','));
  }

  for (const v of (exportData.ab_testing && exportData.ab_testing.variants) || []) {
    lines.push([
      'Test_AB',
      `${exportData.ab_testing.experiment}_${v.variant}`,
      exportData.exported_at,
      '',
      `Câștigător: ${exportData.ab_testing.winner}`,
      '',
      '',
      '',
      `Afișări=${v.views}; Conversii=${v.conversions}; Rată=${v.conversion_rate}%`
    ].map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

function escapeHtmlServer(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Compresie HTTP pentru răspunsuri rapide pe mobil / Wi-Fi
app.use(compression());

// Middleware parsare JSON și formulare
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Folder static pentru fișiere publice cu politică de cache
const publicDir = path.join(__dirname, '../public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

let cachedClientMenuHtml = null;
function renderServerSideMenuPage(req, res) {
  try {
    if (!cachedClientMenuHtml) {
      cachedClientMenuHtml = fs.readFileSync(path.join(publicDir, 'client-menu.html'), 'utf8');
    }
    const menu = db.getMenuWithAvailability();
    const allergensMap = new Map(AllergenService.getAllergensList().map(a => [a.id, a]));

    const byCategory = new Map();
    for (const dish of menu) {
      if (!byCategory.has(dish.category)) byCategory.set(dish.category, []);
      byCategory.get(dish.category).push(dish);
    }

    const menuJsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Menu',
      name: 'Meniu Oficial Restaurant Kon Tiki',
      description: `Meniu complet cu ${menu.length} preparate, gramaje, prețuri în lei și lista celor 15 grupe de alergeni.`,
      inLanguage: 'ro',
      mainEntityOfPage: 'https://restaurantkontiki.ro/client-menu.html',
      hasMenuSection: Array.from(byCategory.entries()).map(([catName, dishes]) => ({
        '@type': 'MenuSection',
        name: catName,
        hasMenuItem: dishes.map(d => {
          const allergenNames = (d.allergens || []).map(id => {
            const info = allergensMap.get(id);
            return info ? `${id}. ${info.shortName}` : String(id);
          }).join(', ');
          return {
            '@type': 'MenuItem',
            name: d.name,
            description: [d.weight ? `Gramaj: ${d.weight}` : '', allergenNames ? `Alergeni: ${allergenNames}` : 'Fără alergeni majori declarați'].filter(Boolean).join(' · '),
            offers: {
              '@type': 'Offer',
              price: Number(d.price).toFixed(2),
              priceCurrency: 'RON',
              availability: d.is_available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'
            }
          };
        })
      }))
    };

    const ssrSections = Array.from(byCategory.entries()).map(([catName, dishes]) => {
      const itemsHtml = dishes.map(d => {
        const allergenLabels = (d.allergens || []).map(id => {
          const info = allergensMap.get(id);
          return info ? `${id}. ${info.shortName}` : String(id);
        }).join(', ');
        return `<article class="dish-card ${d.is_available ? 'available' : 'unavailable'}">
          <div class="dish-header">
            <div class="dish-title-group">
              <h3 class="dish-name">${escapeHtmlServer(d.name)}</h3>
              ${d.weight ? `<div class="dish-weight-badge">⚖️ ${escapeHtmlServer(d.weight)}</div>` : ''}
            </div>
            <div class="dish-price-box"><div class="dish-price">${Number(d.price).toFixed(2).replace('.', ',')} lei</div></div>
          </div>
          <div class="dish-allergens-row"><span style="font-size:11px; color:var(--color-text-muted);">${allergenLabels ? `Alergeni: ${escapeHtmlServer(allergenLabels)}` : '✓ Fără alergeni majori declarați'}</span></div>
          <div class="dish-footer-row"><span class="stock-tag ${d.is_available ? '' : 'out'}">${d.is_available ? '✓ Disponibil' : '✕ Indisponibil momentan'}</span></div>
        </article>`;
      }).join('');
      return `<h2 class="category-section-title">${escapeHtmlServer(catName)} (${dishes.length})</h2>${itemsHtml}`;
    }).join('');

    const jsonLdTag = `<script type="application/ld+json">\n  ${JSON.stringify(menuJsonLd).replace(/</g, '\\u003c')}\n  </script>`;
    const mainTag = `<main class="menu-content" id="dishes-container">${ssrSections}</main>`;
    const html = cachedClientMenuHtml
      .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => jsonLdTag)
      .replace(/<main class="menu-content" id="dishes-container">[\s\S]*?<\/main>/, () => mainTag);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(html);
  } catch (err) {
    sendNoCacheHtml(res, 'client-menu.html');
  }
}

function sendNoCacheHtml(res, fileName) {
  res.sendFile(path.join(publicDir, fileName), {
    headers: { 'Cache-Control': 'no-cache' }
  });
}

app.get('/menu', renderServerSideMenuPage);
app.get('/client-menu.html', renderServerSideMenuPage);

app.use(express.static(publicDir, {
  maxAge: '1h',
  setHeaders(res, filePath) {
    if (/\.(html|css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Servire fișiere Note de Plată PDF generate (blocate de la indexare)
const receiptsDir = path.join(__dirname, '../data/receipts');
if (!fs.existsSync(receiptsDir)) {
  fs.mkdirSync(receiptsDir, { recursive: true });
}
app.use('/receipts', (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
}, express.static(receiptsDir, { maxAge: '1d' }));

// ==========================================
// 1. RUTE SSE (SERVER-SENT EVENTS - D-002)
// ==========================================
app.get('/api/events', (req, res) => {
  sseHub.handleConnection(req, res, { isStaff: hasValidStaffToken(req) });
});

// ==========================================
// 2. RUTE MESE (1 - 12) & SINCRONIZARE MASĂ CLIENT
// ==========================================
let activeClientTable = 1;

app.get('/api/client-table', (req, res) => {
  res.json({ success: true, table_number: activeClientTable });
});

app.post('/api/client-table', (req, res) => {
  try {
    const tableNum = Number((req.body || {}).table_number);
    if (!Number.isInteger(tableNum) || tableNum < 1 || tableNum > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
    }
    activeClientTable = tableNum;
    sseHub.broadcast('client:table_selected', { table_number: activeClientTable });
    res.json({ success: true, table_number: activeClientTable });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get('/api/stats', (req, res) => {
  try {
    res.json({ success: true, ...db.getPublicStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/tables', (req, res) => {
  try {
    const tables = db.getTables();
    if (req.query.staff === '1') {
      const session = verifyAdminSessionCookie(req);
      const tokenOk = hasValidStaffToken(req);
      if (!session && !tokenOk) {
        if (process.env.STAFF_ACCESS_TOKEN) {
          return res.status(403).json({ success: false, error: 'Acces restricționat personalului autorizat.' });
        }
        return res.status(401).json({ success: false, error: 'Autentificare necesară pentru datele operaționale.' });
      }
      if (session && !['admin', 'staff', 'ospatar', 'bucatar', 'casier'].includes(session.role)) {
        return res.status(403).json({ success: false, error: 'Permisiuni insuficiente.' });
      }
      return res.json({ success: true, tables });
    }
    const sanitized = tables.map(({ table_number, status, qr_code_url, bill_requested_method, bill_requested_at }) => ({
      table_number,
      status,
      qr_code_url,
      bill_requested_method: bill_requested_method || null,
      bill_requested_at: bill_requested_at || null
    }));
    return res.json({ success: true, tables: sanitized });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/tables/:table_number/request-bill', (req, res) => {
  try {
    const tableNumber = Number(req.params.table_number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
    }
    const rawMethod = (req.body && req.body.payment_method) ? String(req.body.payment_method).trim() : 'Card';
    const result = db.requestTableBill(tableNumber, rawMethod);
    sseHub.broadcast('table:bill_requested', result);
    res.json({ success: true, ...result });
  } catch (err) {
    const status = err.code === 'KDS_NOT_READY' ? 409 : 400;
    res.status(status).json({ success: false, error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
});

app.post('/api/tables/:table_number/status', requireRoles('admin', 'staff', 'ospatar'), (req, res) => {
  try {
    const tableNumber = Number(req.params.table_number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
    }
    const { status } = req.body;
    const updated = db.updateTableStatus(tableNumber, status);

    // Notificare în timp real către toate ecranele
    sseHub.broadcast('table:status', { table_number: tableNumber, status });
    if (status === 'liberă') {
      sseHub.broadcast('order:status', { table_number: tableNumber, status: 'achitată' });
    }

    res.json({ success: true, table: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ==========================================
// 3. RUTE MENIU & EXTRA-URI
// ==========================================
app.get('/api/menu', (req, res) => {
  try {
    const menu = db.getMenuWithAvailability();
    const extras = db.getDishExtras();
    const offers = OfferService.annotateOffersStatus(db.getOffers());
    res.json({ success: true, menu, extras, offers });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/offers', (req, res) => {
  try {
    const offers = OfferService.annotateOffersStatus(db.getOffers());
    res.json({ success: true, offers });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/extras', (req, res) => {
  try {
    const extras = db.getDishExtras();
    res.json({ success: true, extras });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Listă oficială alergeni (Directiva CE 2000-13 / H.G. 751/2008)
app.get('/api/allergens', (req, res) => {
  try {
    const allergens = AllergenService.getAllergensList();
    res.json({ success: true, allergens });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 4. RUTE COMENZI (D-004, PATTERN-002, D-008)
// ==========================================
app.get('/api/orders', requireStaffAccess, (req, res) => {
  try {
    const { status, table_number, activeOnly, unpaidOnly, payment_status, payment_method, sort, limit, offset, includeCounts } = req.query;
    const stringParams = { status, table_number, activeOnly, unpaidOnly, payment_status, payment_method, sort, limit, offset, includeCounts };
    for (const [key, val] of Object.entries(stringParams)) {
      if (val !== undefined && typeof val !== 'string') {
        return res.status(400).json({ success: false, error: `Parametrul '${key}' are tip invalid.` });
      }
    }

    let parsedTable;
    if (table_number !== undefined && table_number !== '') {
      parsedTable = Number(table_number);
      if (!Number.isInteger(parsedTable) || parsedTable < 1 || parsedTable > 12) {
        return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
      }
    }

    if (sort !== undefined && sort !== '' && sort !== 'asc' && sort !== 'desc') {
      return res.status(400).json({ success: false, error: "Parametrul 'sort' trebuie să fie 'asc' sau 'desc'." });
    }

    const isActiveOnly = activeOnly === 'true' || activeOnly === '1';
    let parsedLimit;
    if (limit !== undefined && limit !== '') {
      parsedLimit = Number(limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
        return res.status(400).json({ success: false, error: "Parametrul 'limit' trebuie să fie un întreg între 1 și 200." });
      }
    } else {
      parsedLimit = isActiveOnly ? 200 : 100;
    }

    let parsedOffset = 0;
    if (offset !== undefined && offset !== '') {
      parsedOffset = Number(offset);
      if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
        return res.status(400).json({ success: false, error: "Parametrul 'offset' trebuie să fie un întreg >= 0." });
      }
    }

    const orders = db.getOrders({
      status: status && status !== 'all' ? status : undefined,
      table_number: parsedTable,
      activeOnly: isActiveOnly,
      unpaidOnly: unpaidOnly === 'true' || unpaidOnly === '1',
      payment_status: payment_status && payment_status !== 'all' ? payment_status : undefined,
      payment_method: payment_method && payment_method !== 'all' ? payment_method : undefined,
      sort,
      limit: parsedLimit,
      offset: parsedOffset
    });

    const payload = { success: true, orders };
    if (includeCounts === 'true' || includeCounts === '1') {
      payload.counts = db.getOrderCounts();
    }
    res.json(payload);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/orders/:id', requireStaffAccess, (req, res) => {
  try {
    const order = db.getOrderById(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Comanda nu a fost găsită' });
    }
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/orders/table/:table_number', (req, res) => {
  try {
    const tableNumber = Number(req.params.table_number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
    }
    const orders = db.getTableActiveOrders(tableNumber);
    const pendingReservations = db.getTablePendingReservations(tableNumber);
    const billReq = db.getTableBillRequest(tableNumber);
    const unpaidOrders = orders.filter(ord => ord.payment_status !== 'achitată');
    const unpaidAmount = unpaidOrders.reduce((sum, ord) => sum + ord.total_price, 0);
    const totalTableAmount = orders.reduce((sum, ord) => sum + ord.total_price, 0);
    const hasUnreadyOrders = unpaidOrders.some(ord => ord.status === 'plasată' || ord.status === 'în preparare') || pendingReservations.length > 0;
    res.json({
      success: true,
      table_number: tableNumber,
      orders,
      pending_reservations: pendingReservations,
      unpaid_orders: unpaidOrders,
      has_unready_orders: hasUnreadyOrders,
      can_settle_payment: unpaidOrders.length > 0 && !hasUnreadyOrders,
      total_amount: unpaidAmount,
      total_table_amount: totalTableAmount,
      paid_online_amount: totalTableAmount - unpaidAmount,
      bill_requested_method: billReq.bill_requested_method || null,
      bill_requested_at: billReq.bill_requested_at || null
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/orders/preview', (req, res) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Comanda trebuie să conțină cel puțin un preparat.' });
    }
    const preview = db.previewOrderPricing({ items });
    res.json({ success: true, preview });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const { table_number, items, client_supplied_price, pay_online, confirm } = req.body;

    if (pay_online !== undefined && typeof pay_online !== 'boolean') {
      return res.status(400).json({ success: false, error: "Parametrul 'pay_online' trebuie să fie boolean (true sau false)." });
    }
    if (pay_online === true) {
      return res.status(400).json({ success: false, error: 'Plata cu cardul se realizează exclusiv prin Casier (/cashier).' });
    }
    if (confirm !== undefined && typeof confirm !== 'boolean') {
      return res.status(400).json({ success: false, error: "Parametrul 'confirm' trebuie să fie boolean (true sau false)." });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Comanda trebuie să conțină cel puțin un preparat.' });
    }
    for (const item of items) {
      if (!item || typeof item.quantity !== 'number' || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
        return res.status(400).json({
          success: false,
          error: `Cantitate invalidă (${item ? item.quantity : 'nedefinită'}). Nu se pot comanda cantități zero sau numere negative!`
        });
      }
    }

    const isConfirmed = confirm !== false;

    // Plasare atomică în SQLite (sau rezervare temporară 10 min când confirm === false)
    const order = db.placeOrderAtomic({
      table_number: Number(table_number),
      items,
      client_supplied_price,
      pay_online: pay_online === true,
      confirm: isConfirmed
    });

    if (order.status === 'neconfirmată') {
      sseHub.broadcast('stock:update', { order_id: order.order_id, reserved: true });
      return res.status(201).json({ success: true, order });
    }

    activeClientTable = Number(table_number);
    sseHub.broadcast('client:table_selected', { table_number: activeClientTable });

    // Emisie SSE instant către KDS și mese (și stock:update doar când un ingredient atinge prag critic/epuizare)
    sseHub.broadcast('order:new', order);
    sseHub.broadcast('table:status', { table_number: Number(table_number), status: 'ocupată' });
    if (order.stock_depleted) {
      sseHub.broadcast('stock:update', { order_id: order.order_id });
    }

    res.status(201).json({ success: true, order });
  } catch (err) {
    // 409 Conflict dacă stocul este insuficient sau eroare de validare
    const statusCode = err.message.includes('Stoc insuficient') ? 409 : 400;
    res.status(statusCode).json({ success: false, error: err.message });
  }
});

app.post('/api/orders/:id/confirm', async (req, res) => {
  try {
    const { pay_online } = req.body || {};
    if (pay_online !== undefined && typeof pay_online !== 'boolean') {
      return res.status(400).json({ success: false, error: "Parametrul 'pay_online' trebuie să fie boolean (true sau false)." });
    }
    if (pay_online === true) {
      return res.status(400).json({ success: false, error: 'Plata cu cardul se realizează exclusiv prin Casier (/cashier).' });
    }
    const order = db.confirmOrderReservation(req.params.id, { pay_online: pay_online === true });

    activeClientTable = Number(order.table_number);
    sseHub.broadcast('client:table_selected', { table_number: activeClientTable });
    sseHub.broadcast('order:new', order);
    sseHub.broadcast('table:status', { table_number: Number(order.table_number), status: 'ocupată' });

    res.json({ success: true, order });
  } catch (err) {
    if (err.code === 'RESERVATION_EXPIRED') {
      sseHub.broadcast('stock:update', { expired_order_id: req.params.id });
      sseHub.broadcast('reservation:expired', { order_ids: [req.params.id] });
      return res.status(410).json({ success: false, error: err.message });
    }
    if (err.code === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: err.message });
    }
    if (err.code === 'INVALID_STATE') {
      return res.status(409).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/orders/:id/cancel', (req, res) => {
  try {
    const result = db.cancelOrderReservation(req.params.id);
    if (result.stock_restored) {
      sseHub.broadcast('stock:update', { cancelled_order_id: req.params.id });
    }
    sseHub.broadcast('reservation:expired', { order_ids: [req.params.id], table_number: result.table_number });
    res.json({ success: true, ...result });
  } catch (err) {
    if (err.code === 'NOT_FOUND') {
      return res.status(404).json({ success: false, error: err.message });
    }
    if (err.code === 'INVALID_STATE') {
      return res.status(409).json({ success: false, error: err.message });
    }
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/orders/:id/status', requireRoles('admin', 'staff', 'ospatar', 'bucatar'), (req, res) => {
  try {
    const orderId = req.params.id;
    const { status } = req.body;
    if (req.user && req.user.role === 'ospatar' && status !== 'servită') {
      return res.status(403).json({ success: false, error: 'Rolul ospătar poate marca doar starea "servită".' });
    }
    if (req.user && req.user.role === 'bucatar' && !['în preparare', 'gata'].includes(status)) {
      return res.status(403).json({ success: false, error: 'Rolul bucătar poate marca doar stările "în preparare" și "gata".' });
    }
    if (status === 'achitată') {
      return res.status(400).json({ success: false, error: "Starea 'achitată' poate fi stabilită doar prin încasarea la casă (/api/payments)." });
    }
    const updated = db.updateOrderStatus(orderId, status);

    // Emisie SSE stare actualizată
    sseHub.broadcast('order:status', { order_id: orderId, status, updated });

    res.json({ success: true, order: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ==========================================
// 5. RUTE ÎNCASARE & NOTĂ DE PLATĂ PDF (D-007, D-009)
// ==========================================
async function handlePaymentSettlement(tableNum, paymentMethod, options = {}) {
  if (!['Card', 'Numerar'].includes(paymentMethod)) {
    throw new Error(`Metodă de plată invalidă la Casier: ${paymentMethod}. Permise: Card, Numerar`);
  }
  const unpaidOrders = db.getTableUnpaidOrders(tableNum);
  const pendingReservations = db.getTablePendingReservations(tableNum);
  if ((!unpaidOrders || unpaidOrders.length === 0) && pendingReservations.length === 0) {
    throw new Error(`Masa ${tableNum} nu are comenzi neachitate de încasat.`);
  }

  const payment = db.processPayment({
    table_number: tableNum,
    payment_method: paymentMethod
  });
  payment.payment_status = 'încasat';

  const cardLast4 = options.card_last4 && /^\d{4}$/.test(String(options.card_last4))
    ? String(options.card_last4)
    : null;

  let pdfUrl = null;
  let pdfWarning = null;
  try {
    const { fileName } = await PDFService.generateBillPDF({ ...payment, card_last4: cardLast4 }, unpaidOrders);
    db.setPaymentPdfPath(payment.payment_id, fileName);
    payment.pdf_receipt_path = fileName;
    pdfUrl = `/receipts/${fileName}`;
  } catch (pdfErr) {
    console.error('Eroare generare PDF Notă de Plată:', pdfErr);
    pdfWarning = 'Plata a fost marcată ca încasată, dar generarea PDF a eșuat.';
  }

  sseHub.broadcast('payment:done', {
    payment_id: payment.payment_id,
    table_number: tableNum,
    total_amount: payment.total_amount,
    payment_method: payment.payment_method,
    payment_status: 'încasat',
    table_freed: payment.table_freed,
    pdf_url: pdfUrl
  });
  if (payment.table_freed) {
    sseHub.broadcast('table:status', { table_number: tableNum, status: 'liberă' });
  }

  return { payment, pdf_url: pdfUrl, ...(pdfWarning ? { pdf_warning: pdfWarning } : {}) };
}

// Plata cu cardul a fost mutată exclusiv prin Casier (D-009)
app.post('/api/payments/online', (req, res) => {
  return res.status(400).json({
    success: false,
    error: 'Plata cu cardul se procesează exclusiv prin ecranul Casier (/cashier).'
  });
});

app.post('/api/payments', requireRoles('admin', 'staff', 'casier'), async (req, res) => {
  try {
    const { table_number, payment_method, card_last4 } = req.body || {};
    const tableNum = Number(table_number);
    if (!Number.isInteger(tableNum) || tableNum < 1 || tableNum > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: trebuie să fie între 1 și 12.' });
    }
    const result = await handlePaymentSettlement(tableNum, payment_method, { card_last4 });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    const status = err.code === 'KDS_NOT_READY' ? 409 : 400;
    res.status(status).json({ success: false, error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
});

// Obținere istoric plăți / note de plată emise (folosit de Admin)
app.get('/api/payments', requireRoles('admin', 'staff', 'casier'), (req, res) => {
  try {
    const payments = db.getPayments(50);
    const formatted = payments.map(p => ({
      ...p,
      pdf_url: p.pdf_receipt_path ? `/receipts/${p.pdf_receipt_path}` : null
    }));
    res.json({ success: true, payments: formatted });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Descărcare directă Notă de Plată PDF cu protecție sanitară strictă (anti-Path Traversal)
app.get('/api/receipts/:fileName', (req, res) => {
  const cleanName = path.basename(req.params.fileName);
  if (!/^(nota_plata|bon)_[a-zA-Z0-9_-]+\.pdf$/.test(cleanName)) {
    return res.status(400).send('Nume fișier invalid.');
  }
  const filePath = path.join(receiptsDir, cleanName);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) {
      res.status(err.statusCode === 404 || err.code === 'ENOENT' ? 404 : 500).send('Nota de plată PDF nu a fost găsită.');
    }
  });
});

// ==========================================
// 6. RUTE CODURI QR (D-007)
// ==========================================
app.get('/api/qr/:table_number', async (req, res) => {
  try {
    const tableNumber = Number(req.params.table_number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      return res.status(400).json({ success: false, error: 'Număr masă invalid: 1-12' });
    }
    const hostUrl = getBaseUrl(req);
    const qrDataUrl = await QRService.generateTableQRDataURL(tableNumber, hostUrl);
    setQrCacheHeader(res);
    res.json({ success: true, table_number: tableNumber, qr_data_url: qrDataUrl });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/qr/:table_number/image.png', async (req, res) => {
  try {
    const tableNumber = Number(req.params.table_number);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      return res.status(400).send('Număr masă invalid: 1-12');
    }
    const hostUrl = getBaseUrl(req);
    const buffer = await QRService.generateTableQRBuffer(tableNumber, hostUrl);
    res.setHeader('Content-Type', 'image/png');
    setQrCacheHeader(res);
    res.send(buffer);
  } catch (err) {
    res.status(500).send('Eroare generare QR');
  }
});

app.get('/api/qr-all', async (req, res) => {
  try {
    const hostUrl = getBaseUrl(req);
    const qrList = await QRService.generateAllTablesQR(hostUrl);
    setQrCacheHeader(res);
    res.json({ success: true, qr_codes: qrList });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 7. RUTE ADMIN, AUTENTIFICARE RBAC, RAPORT ZILNIC, ISTORIC & STOCURI
// ==========================================
function buildSessionPayload(req) {
  const session = verifyAdminSessionCookie(req);
  const adminConfigured = Boolean(process.env.ADMIN_PASSWORD || db.hasAdminUsers());
  const staffConfigured = Boolean(
    process.env.STAFF_PASSWORD ||
    db.hasUsersByRole('staff') ||
    db.hasUsersByRole('ospatar') ||
    db.hasUsersByRole('bucatar') ||
    db.hasUsersByRole('casier')
  );
  return {
    success: true,
    authenticated: Boolean(session),
    username: session ? session.username : null,
    role: session ? session.role : null,
    configured: adminConfigured,
    staff_configured: staffConfigured
  };
}

app.get('/api/auth/session', (req, res) => {
  res.json(buildSessionPayload(req));
});

app.get('/api/admin/session', (req, res) => {
  res.json(buildSessionPayload(req));
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body || {};
    const cleanUser = String(username || '').trim();
    if (!cleanUser || !password) {
      return res.status(400).json({ success: false, error: 'Introduceți numele și parola.' });
    }
    const hasAnyConfigured = Boolean(
      process.env.ADMIN_PASSWORD ||
      process.env.STAFF_PASSWORD ||
      db.hasAdminUsers() ||
      db.hasUsersByRole('staff') ||
      db.hasUsersByRole('ospatar') ||
      db.hasUsersByRole('bucatar') ||
      db.hasUsersByRole('casier')
    );
    if (!hasAnyConfigured) {
      return res.status(503).json({
        success: false,
        error: 'Nu există conturi configurate. Setați ADMIN_PASSWORD / STAFF_PASSWORD sau creați conturi din Admin.'
      });
    }
    const user = db.verifyUserCredentials(cleanUser, String(password));
    if (!user) {
      return res.status(401).json({ success: false, error: 'Nume sau parolă incorectă.' });
    }
    const token = signAdminSession(user.username, user.role);
    setAdminSessionCookie(res, token, Boolean(req.secure));
    res.json({ success: true, authenticated: true, username: user.username, role: user.role });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/login', (req, res) => {
  try {
    const { username, password } = req.body || {};
    const cleanUser = String(username || '').trim();
    if (!cleanUser || !password) {
      return res.status(400).json({ success: false, error: 'Introduceți numele și parola.' });
    }
    if (!process.env.ADMIN_PASSWORD && !db.hasAdminUsers()) {
      return res.status(503).json({
        success: false,
        error: 'Contul de administrator nu este configurat. Setați variabilele de mediu ADMIN_USERNAME și ADMIN_PASSWORD.'
      });
    }
    const user = db.verifyUserCredentials(cleanUser, String(password));
    if (!user) {
      return res.status(401).json({ success: false, error: 'Nume sau parolă incorectă.' });
    }
    if (user.role !== 'admin') {
      return res.status(403).json({ success: false, error: `Contul "${user.username}" are rolul "${user.role}" și nu are acces de Administrator.` });
    }
    const token = signAdminSession(user.username, user.role);
    setAdminSessionCookie(res, token, Boolean(req.secure));
    res.json({ success: true, authenticated: true, username: user.username, role: user.role });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearAdminSessionCookie(res, Boolean(req.secure));
  res.json({ success: true, authenticated: false });
});

app.post('/api/admin/logout', (req, res) => {
  clearAdminSessionCookie(res, Boolean(req.secure));
  res.json({ success: true, authenticated: false });
});

app.get('/api/admin/daily-report', requireAdminSession, (req, res) => {
  try {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : '';
    const report = db.getDailyReport(dateParam);
    res.json({ success: true, ...report });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/users', requireAdminSession, (req, res) => {
  try {
    res.json({ success: true, users: db.listUsers() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/users', requireAdminSession, (req, res) => {
  try {
    const { username, password, role } = req.body || {};
    const created = db.createUser(username, password, role || 'staff');
    res.status(201).json({ success: true, user: created });
  } catch (err) {
    const status = /UNIQUE constraint failed/i.test(err.message) ? 409 : 400;
    res.status(status).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/users/:username', requireAdminSession, (req, res) => {
  try {
    const deleted = db.deleteUser(req.params.username);
    res.json({ success: true, ...deleted });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/history/export', requireAdminSession, (req, res) => {
  try {
    const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json';
    if (format !== 'json' && format !== 'csv') {
      return res.status(400).json({ success: false, error: "Format invalid. Permise: 'json' sau 'csv'." });
    }
    const exportData = db.getExportHistoryData();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

    res.setHeader('Cache-Control', 'no-store');
    if (format === 'csv') {
      const csv = buildHistoryCsv(exportData);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="istoric_kontiki_${stamp}.csv"`);
      return res.send(csv);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="istoric_kontiki_${stamp}.json"`);
    return res.send(JSON.stringify(exportData, null, 2));
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/history/reset', requireAdminSession, (req, res) => {
  try {
    db.resetOperationalHistory();
    activeClientTable = 1;
    sseHub.broadcast('client:table_selected', { table_number: 1 });
    sseHub.broadcast('system:reset', { time: Date.now(), scope: 'history' });
    res.json({ success: true, message: 'Istoricul (comenzi, plăți, Test A/B) a fost resetat.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/inventory', requireAdminSession, (req, res) => {
  try {
    const inventory = db.getInventory();
    res.json({ success: true, inventory });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/restock', requireAdminSession, (req, res) => {
  try {
    const { ingredient_id, quantity } = req.body;
    const updated = db.restockIngredient(ingredient_id, quantity);

    // Emisie SSE actualizare stoc
    sseHub.broadcast('stock:update', { ingredient: updated });

    res.json({ success: true, ingredient: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/reset', requireAdminSession, (req, res) => {
  try {
    seedDatabase(DB_PATH);
    activeClientTable = 1;
    sseHub.broadcast('client:table_selected', { table_number: 1 });
    sseHub.broadcast('system:reset', { time: Date.now(), scope: 'full' });
    res.json({ success: true, message: 'Baza de date a fost resetată cu datele inițiale Kon Tiki.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 7.1 RUTE TEST A/B (Experiment Extras Upsell)
// ==========================================
app.get('/api/ab/assign', (req, res) => {
  try {
    const experiment = typeof req.query.experiment === 'string' && req.query.experiment.trim()
      ? req.query.experiment.trim()
      : 'extras_upsell_v1';
    const visitorId = typeof req.query.visitor_id === 'string' ? req.query.visitor_id.trim() : '';
    const force = typeof req.query.force === 'string' ? req.query.force.trim().toUpperCase() : '';

    const assigned = db.assignAbVariant(experiment, visitorId);
    if (force === 'A' || force === 'B') {
      assigned.variant = force;
      assigned.forced = true;
    } else if (force !== '') {
      return res.status(400).json({ success: false, error: "Parametrul 'force' trebuie să fie 'A' sau 'B'." });
    }

    res.json({ success: true, ...assigned });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/ab/event', (req, res) => {
  try {
    const { experiment, variant, visitor_id, event_type, metadata } = req.body || {};
    const recorded = db.recordAbEvent({
      experiment: experiment || 'extras_upsell_v1',
      variant,
      visitor_id,
      event_type,
      metadata
    });
    sseHub.broadcast('ab:event', {
      experiment: recorded.experiment,
      variant: recorded.variant,
      event_type: recorded.event_type
    });
    res.status(201).json({ success: true, event: recorded });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get('/api/ab/results', requireAdminSession, (req, res) => {
  try {
    const experiment = typeof req.query.experiment === 'string' && req.query.experiment.trim()
      ? req.query.experiment.trim()
      : 'extras_upsell_v1';
    const results = db.getAbResults(experiment);
    res.json({ success: true, ...results });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ==========================================
// 8. RUTE STATICE CONVENABILE (PATTERN-001)
// ==========================================
app.get('/order-status', (req, res) => sendNoCacheHtml(res, 'order-status.html'));
app.get('/waiter', (req, res) => sendNoCacheHtml(res, 'waiter.html'));
app.get('/kds', (req, res) => sendNoCacheHtml(res, 'kds.html'));
app.get('/cashier', (req, res) => sendNoCacheHtml(res, 'cashier.html'));
app.get('/monitor', (req, res) => sendNoCacheHtml(res, 'monitor.html'));
app.get('/admin', (req, res) => sendNoCacheHtml(res, 'admin.html'));
app.get('/qr-tables', (req, res) => sendNoCacheHtml(res, 'qr-tables.html'));

// Pornire server & sweeper expirare rezervări temporare (10 min)
if (require.main === module) {
  const tableCount = db.db.prepare('SELECT COUNT(*) AS cnt FROM tables').get();
  if (!tableCount || tableCount.cnt === 0) {
    seedDatabase(DB_PATH);
  }
  const reservationSweeper = setInterval(() => {
    try {
      const expired = db.expireStaleReservations();
      if (expired.stock_restored) {
        sseHub.broadcast('stock:update', { expired_order_ids: expired.order_ids });
        sseHub.broadcast('reservation:expired', { order_ids: expired.order_ids });
      }
    } catch (err) {
      console.error('Eroare expirare rezervări temporare:', err);
    }
  }, 15000);
  reservationSweeper.unref();

  app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`Restaurant Kon Tiki Server pornit pe portul ${PORT}`);
    console.log(`URL local: http://localhost:${PORT}`);
    console.log(`Ecrane disponibile conform PATTERN-001:`);
    console.log(`- Meniu Digital:        http://localhost:${PORT}/client-menu.html?masa=1`);
    console.log(`- Stadiu Comandă Masă:  http://localhost:${PORT}/order-status.html?masa=1`);
    console.log(`- Comenzi Ospătar:      http://localhost:${PORT}/waiter.html`);
    console.log(`- Kitchen Display (KDS):http://localhost:${PORT}/kds.html`);
    console.log(`- Ecran Casă / Încasare:http://localhost:${PORT}/cashier.html`);
    console.log(`- Monitor Restaurant:   http://localhost:${PORT}/monitor.html`);
    console.log(`- Administrare Stocuri: http://localhost:${PORT}/admin.html`);
    console.log(`- Standuri QR Mese:     http://localhost:${PORT}/qr-tables.html`);
    console.log(`====================================================`);
  });
}

module.exports = app;
