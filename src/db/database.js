/**
 * src/db/database.js
 * Modulul de persistență SQLite pentru Restaurant Kon Tiki.
 * Implementat folosind modulul nativ node:sqlite (DatabaseSync) cu suport tranzacțional ACID.
 * 
 * Conformează cu: D-001, D-004, D-006, CONTEXT.md
 */

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const AvailabilityService = require('../services/availabilityService');

class RestaurantDB {
  constructor(dbPath) {
    const finalPath = dbPath || path.join(__dirname, '../../data/restaurant.db');
    const dataDir = path.dirname(finalPath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    this.db = new DatabaseSync(finalPath);
    this.init();
  }

  init() {
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      -- 1. Mesele 1-12
      CREATE TABLE IF NOT EXISTS tables (
        table_number INTEGER PRIMARY KEY CHECK(table_number BETWEEN 1 AND 12),
        status TEXT NOT NULL DEFAULT 'liberă' CHECK(status IN ('liberă', 'ocupată', 'rezervată')),
        qr_code_url TEXT NOT NULL
      );

      -- 2. Ingrediente & Stocuri
      CREATE TABLE IF NOT EXISTS ingredients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        unit TEXT NOT NULL CHECK(unit IN ('cupă', 'bucată', 'porție', 'coșuleț')),
        current_stock INTEGER NOT NULL CHECK(current_stock >= 0),
        min_threshold INTEGER NOT NULL DEFAULT 5
      );

      -- 3. Preparate
      CREATE TABLE IF NOT EXISTS dishes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price REAL NOT NULL,
        weight TEXT NOT NULL DEFAULT '',
        allergens TEXT NOT NULL -- JSON array
      );

      -- 4. Rețete (compoziție per preparat)
      CREATE TABLE IF NOT EXISTS recipe_items (
        dish_id TEXT REFERENCES dishes(id) ON DELETE CASCADE,
        ingredient_id TEXT REFERENCES ingredients(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        unit TEXT NOT NULL,
        PRIMARY KEY(dish_id, ingredient_id)
      );

      -- 5. Extra-uri
      CREATE TABLE IF NOT EXISTS dish_extras (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ingredient_id TEXT REFERENCES ingredients(id),
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        price REAL NOT NULL DEFAULT 0.0
      );

      -- 6. Sloturi Alocate / Programări (Anti Double-Booking)
      CREATE TABLE IF NOT EXISTS resource_slots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_type TEXT NOT NULL CHECK(resource_type IN ('staff', 'table', 'oven')),
        resource_id TEXT NOT NULL,
        start_minute INTEGER NOT NULL,
        end_minute INTEGER NOT NULL,
        order_id TEXT,
        phase_index INTEGER,
        CHECK(start_minute < end_minute)
      );

      -- 7. Comenzi
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        table_number INTEGER REFERENCES tables(table_number),
        status TEXT NOT NULL DEFAULT 'plasată' CHECK(status IN ('plasată', 'în preparare', 'gata', 'servită', 'achitată')),
        total_price REAL NOT NULL,
        placed_at INTEGER NOT NULL,
        ready_at INTEGER,
        paid_at INTEGER,
        payment_status TEXT NOT NULL DEFAULT 'neachitată' CHECK(payment_status IN ('neachitată', 'achitată')),
        payment_method TEXT,
        payment_id TEXT
      );

      -- 8. Articole comandate
      CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
        dish_id TEXT REFERENCES dishes(id),
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        selected_extras TEXT, -- JSON array
        item_price REAL NOT NULL
      );

      -- 9. Plăți și Încasări
      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        table_number INTEGER REFERENCES tables(table_number),
        order_ids TEXT NOT NULL, -- JSON array
        payment_method TEXT NOT NULL CHECK(payment_method IN ('Card', 'Numerar', 'Online')),
        total_amount REAL NOT NULL,
        pdf_receipt_path TEXT,
        paid_at INTEGER NOT NULL
      );

      -- 10. Evenimente Test A/B (experimente UX / conversie)
      CREATE TABLE IF NOT EXISTS ab_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        experiment TEXT NOT NULL,
        variant TEXT NOT NULL CHECK(variant IN ('A', 'B')),
        visitor_id TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK(event_type IN ('view', 'conversion')),
        metadata TEXT,
        created_at INTEGER NOT NULL
      );

      -- 11. Conturi Administrator & Configurație Sesiune
      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- Indexuri de performanță pentru căutare rapidă (O(1))
      CREATE INDEX IF NOT EXISTS idx_orders_table_status ON orders(table_number, status);
      CREATE INDEX IF NOT EXISTS idx_orders_status_placed ON orders(status, placed_at);
      CREATE INDEX IF NOT EXISTS idx_orders_placed_at ON orders(placed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_active_table ON orders(table_number, placed_at) WHERE status != 'achitată';
      CREATE INDEX IF NOT EXISTS idx_orders_active_placed ON orders(placed_at) WHERE status != 'achitată';
      CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
      CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ab_events_exp_var ON ab_events(experiment, variant, event_type);
    `);

    try {
      this.db.exec("ALTER TABLE dishes ADD COLUMN weight TEXT NOT NULL DEFAULT ''");
    } catch {
      // Coloana weight există deja
    }

    // Migrări automate sigure pentru baze de date existente (D-008)
    const orderCols = [
      "ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'neachitată' CHECK(payment_status IN ('neachitată', 'achitată'))",
      'ALTER TABLE orders ADD COLUMN payment_method TEXT',
      'ALTER TABLE orders ADD COLUMN payment_id TEXT'
    ];
    for (const alterSql of orderCols) {
      try {
        this.db.exec(alterSql);
      } catch {
        // Coloana există deja
      }
    }
    this.db.exec("UPDATE orders SET payment_status = 'achitată' WHERE status = 'achitată' AND payment_status != 'achitată'");

    // Migrare constraint payments pentru a permite metoda 'Online' pe baze SQLite vechi
    const paymentsMeta = this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'").get();
    if (paymentsMeta && paymentsMeta.sql && !paymentsMeta.sql.includes("'Online'")) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(`
          CREATE TABLE payments_new (
            id TEXT PRIMARY KEY,
            table_number INTEGER REFERENCES tables(table_number),
            order_ids TEXT NOT NULL,
            payment_method TEXT NOT NULL CHECK(payment_method IN ('Card', 'Numerar', 'Online')),
            total_amount REAL NOT NULL,
            pdf_receipt_path TEXT,
            paid_at INTEGER NOT NULL
          );
          INSERT INTO payments_new (id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at)
          SELECT id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at FROM payments;
          DROP TABLE payments;
          ALTER TABLE payments_new RENAME TO payments;
          CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at DESC);
        `);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  /**
   * Returnează harta stocurilor: { [ingredient_id]: current_stock }
   */
  getStockMap() {
    const rows = this.db.prepare('SELECT id, current_stock FROM ingredients').all();
    const map = {};
    for (const r of rows) {
      map[r.id] = r.current_stock;
    }
    return map;
  }

  /**
   * Returnează meniul complet cu disponibilitatea calculată dinamic în timp real.
   */
  getMenuWithAvailability() {
    const dishes = this.db.prepare('SELECT id, name, category, price, weight, allergens FROM dishes').all();
    const recipeRows = this.db.prepare('SELECT dish_id, ingredient_id, quantity, unit FROM recipe_items').all();
    const stockMap = this.getStockMap();

    // Grupare rețete pe preparate
    const recipesByDish = {};
    for (const r of recipeRows) {
      if (!recipesByDish[r.dish_id]) recipesByDish[r.dish_id] = [];
      recipesByDish[r.dish_id].push({
        ingredient_id: r.ingredient_id,
        quantity: r.quantity,
        unit: r.unit
      });
    }

    return dishes.map(d => {
      const recipe = recipesByDish[d.id] || [];
      const allergens = JSON.parse(d.allergens || '[]');
      const avail = AvailabilityService.calculateDishAvailability({ recipe }, stockMap);
      return {
        id: d.id,
        name: d.name,
        category: d.category,
        price: d.price,
        weight: d.weight || '',
        allergens,
        recipe,
        is_available: avail.is_available,
        max_portions: avail.max_portions
      };
    });
  }

  /**
   * Plasare atomică a comenzii cu scădere de stoc și calcul autoritar pe server (D-004, D-008).
   * Dacă oricare ingredient este insuficient, tranzacția face ROLLBACK complet.
   * Dacă pay_online === true, comanda intră la bucătărie ca 'plasată' cu payment_status='achitată'.
   * 
   * @param {object} payload
   * @param {number} payload.table_number - Masa 1-12
   * @param {Array<{ dish_id: string, quantity: number, extras?: Array<string> }>} payload.items
   * @param {number} [payload.client_supplied_price] - Ignorat autoritar pe server (anti-fraudă)
   * @param {boolean} [payload.pay_online] - Plată online simulată la plasare din Meniul Digital / QR
   * @returns {object} Comanda confirmată
   */
  placeOrderAtomic({ table_number, items, client_supplied_price, pay_online = false }) {
    if (!Number.isInteger(table_number) || table_number < 1 || table_number > 12) {
      throw new Error(`Număr masă invalid: ${table_number}. Localul are exact mesele 1 - 12.`);
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Comanda trebuie să conțină o listă validă de preparate.');
    }
    if (pay_online !== undefined && typeof pay_online !== 'boolean') {
      throw new Error("Parametrul 'pay_online' trebuie să fie boolean (true sau false).");
    }

    // Începem tranzacția exclusivă (lock de scriere imediat)
    this.db.exec('BEGIN IMMEDIATE');

    try {
      // 1. Calcul stoc necesar agregat pentru întreaga comandă
      const requiredStock = {}; // { ingredient_id: total_quantity }
      let serverCalculatedTotal = 0;

      const getDish = this.db.prepare('SELECT id, name, price FROM dishes WHERE id = ?');
      const getRecipe = this.db.prepare('SELECT ingredient_id, quantity FROM recipe_items WHERE dish_id = ?');
      const getExtra = this.db.prepare('SELECT id, name, ingredient_id, quantity, price FROM dish_extras WHERE id = ?');

      const processedItems = [];

      for (const item of items) {
        if (!item || typeof item.dish_id !== 'string') {
          throw new Error('Format articol invalid în comandă.');
        }

        const qty = item.quantity === undefined ? 1 : item.quantity;
        if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
          throw new Error(`Cantitate invalidă pentru preparatul ${item.dish_id}: trebuie să fie un întreg între 1 și 50.`);
        }

        const dish = getDish.get(item.dish_id);
        if (!dish) {
          throw new Error(`Preparatul cu ID-ul ${item.dish_id} nu există.`);
        }

        let itemTotal = dish.price * qty;

        // Adăugare ingrediente rețetă de bază
        const recipe = getRecipe.all(item.dish_id);
        for (const r of recipe) {
          requiredStock[r.ingredient_id] = (requiredStock[r.ingredient_id] || 0) + (r.quantity * qty);
        }

        // Adăugare ingrediente și cost extra-uri
        const itemExtras = [];
        if (item.extras) {
          if (!Array.isArray(item.extras)) {
            throw new Error(`Opțiunile extra pentru ${item.dish_id} trebuie să fie o listă.`);
          }
          const uniqueExtras = new Set(item.extras);
          if (uniqueExtras.size !== item.extras.length) {
            throw new Error(`Opțiunile extra duplicate nu sunt permise pentru ${item.dish_id}.`);
          }

          for (const extraId of item.extras) {
            const extra = getExtra.get(extraId);
            if (!extra) {
              throw new Error(`Opțiunea extra ${extraId} nu există.`);
            }
            itemExtras.push({ id: extra.id, name: extra.name, price: extra.price });
            itemTotal += extra.price * qty;
            requiredStock[extra.ingredient_id] = (requiredStock[extra.ingredient_id] || 0) + (extra.quantity * qty);
          }
        }

        serverCalculatedTotal += itemTotal;
        processedItems.push({
          dish_id: dish.id,
          name: dish.name,
          quantity: qty,
          extras: itemExtras,
          item_price: itemTotal
        });
      }

      // 2. Verificare atomică a disponibilității stocului pentru fiecare ingredient
      let stockAvailabilityMaybeChanged = false;
      const getStock = this.db.prepare('SELECT id, name, current_stock, unit FROM ingredients WHERE id = ?');
      for (const [ingId, reqQty] of Object.entries(requiredStock)) {
        const ing = getStock.get(ingId);
        if (!ing || ing.current_stock < reqQty) {
          const ingName = ing ? ing.name : ingId;
          const available = ing ? ing.current_stock : 0;
          const unit = ing ? ing.unit : '';
          throw new Error(`Stoc insuficient pentru ingredientul "${ingName}". Necesar: ${reqQty} ${unit}, Disponibil: ${available} ${unit}. Comanda a fost respinsă fără a modifica stocul.`);
        }
        if (ing.current_stock - reqQty <= 1) {
          stockAvailabilityMaybeChanged = true;
        }
      }

      // 3. Decrementare stocuri ingrediente
      const updateStock = this.db.prepare('UPDATE ingredients SET current_stock = current_stock - ? WHERE id = ?');
      for (const [ingId, reqQty] of Object.entries(requiredStock)) {
        updateStock.run(reqQty, ingId);
      }

      // 4. Inserare comandă cu total calculat strict de server (D-004, D-008)
      const orderId = `ord-${crypto.randomUUID()}`;
      const now = Date.now();
      const isOnlinePaid = pay_online === true;
      const paymentStatus = isOnlinePaid ? 'achitată' : 'neachitată';
      const paymentMethod = isOnlinePaid ? 'Online' : null;
      const paymentId = isOnlinePaid ? `pay-${crypto.randomUUID()}` : null;
      const paidAt = isOnlinePaid ? now : null;

      this.db.prepare(`
        INSERT INTO orders (id, table_number, status, total_price, placed_at, paid_at, payment_status, payment_method, payment_id)
        VALUES (?, ?, 'plasată', ?, ?, ?, ?, ?, ?)
      `).run(orderId, table_number, serverCalculatedTotal, now, paidAt, paymentStatus, paymentMethod, paymentId);

      // Inserare articole comandă
      const insertItem = this.db.prepare(`
        INSERT INTO order_items (id, order_id, dish_id, quantity, selected_extras, item_price)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      for (let i = 0; i < processedItems.length; i++) {
        const it = processedItems[i];
        insertItem.run(
          `${orderId}-item-${i + 1}`,
          orderId,
          it.dish_id,
          it.quantity,
          JSON.stringify(it.extras),
          it.item_price
        );
      }

      if (isOnlinePaid) {
        this.db.prepare(`
          INSERT INTO payments (id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at)
          VALUES (?, ?, ?, 'Online', ?, NULL, ?)
        `).run(paymentId, table_number, JSON.stringify([orderId]), serverCalculatedTotal, now);
      }

      // 5. Actualizare stare masă -> ocupată dacă era liberă sau rezervată (chiar și la plată online, masa rămâne ocupată până la servire)
      this.db.prepare(`
        UPDATE tables 
        SET status = 'ocupată' 
        WHERE table_number = ? AND status IN ('liberă', 'rezervată')
      `).run(table_number);

      this.db.exec('COMMIT');

      return {
        order_id: orderId,
        table_number,
        status: 'plasată',
        total_price: serverCalculatedTotal,
        placed_at: now,
        paid_at: paidAt,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        payment_id: paymentId,
        stock_depleted: stockAvailabilityMaybeChanged,
        items: processedItems
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Alocare atomică de slot pentru un serviciu fracționat (Split Service).
   * Garanție strictă: niciun slot nu poate fi programat de două ori pe aceeași resursă.
   * 
   * @param {object} params
   * @param {string} params.resource_type - 'staff' | 'table' | 'oven'
   * @param {string} params.resource_id - identificator resursă (ex. 'cook-1', 'table-4')
   * @param {number} params.candidate_start_minute - minutul propus de începere
   * @param {string} params.order_id - identificator comandă
   * @param {object} [params.options] - opțiuni durată / toleranță
   * @returns {object} Sloturile alocate
   */
  bookSplitServiceAtomic({ resource_type, resource_id, candidate_start_minute, order_id, options = {} }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      // 1. Obținere intervale ocupate existente pentru această resursă
      const busyRows = this.db.prepare(`
        SELECT start_minute, end_minute 
        FROM resource_slots 
        WHERE resource_type = ? AND resource_id = ?
      `).all(resource_type, resource_id);

      const busyIntervals = busyRows.map(r => ({ start: r.start_minute, end: r.end_minute }));
      const shiftEnd = options.shiftEnd || 1440; // 24h orizont
      const freeIntervals = AvailabilityService.computeFreeIntervals(0, shiftEnd, busyIntervals);

      // 2. Evaluare cu algoritmul split service (cu toleranță)
      const evalResult = AvailabilityService.canBookSplitService(candidate_start_minute, freeIntervals, shiftEnd, options);
      if (!evalResult.available) {
        throw new Error(`Conflict de programare: Resursa ${resource_type} [${resource_id}] nu este liberă pentru etapele serviciului fracționat la minutul ${candidate_start_minute}.`);
      }

      // 3. Inserare faze active (Faza 1 și Faza 3)
      const insertSlot = this.db.prepare(`
        INSERT INTO resource_slots (resource_type, resource_id, start_minute, end_minute, order_id, phase_index)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      insertSlot.run(resource_type, resource_id, evalResult.p1.start, evalResult.p1.end, order_id, 1);
      insertSlot.run(resource_type, resource_id, evalResult.p3.start, evalResult.p3.end, order_id, 3);

      this.db.exec('COMMIT');

      return {
        booked: true,
        resource_type,
        resource_id,
        order_id,
        p1: evalResult.p1,
        p3: evalResult.p3,
        wait_minutes: evalResult.waitMinutes
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Returnează lista tuturor meselor (1-12) cu statusul curent și comenzi active.
   */
  getTables() {
    const tables = this.db.prepare('SELECT table_number, status, qr_code_url FROM tables ORDER BY table_number ASC').all();
    const activeOrders = this.db.prepare(`
      SELECT id, table_number, status, total_price, placed_at, payment_status, payment_method
      FROM orders 
      WHERE status != 'achitată'
      ORDER BY placed_at DESC
    `).all();

    const ordersByTable = {};
    for (const ord of activeOrders) {
      if (!ordersByTable[ord.table_number]) ordersByTable[ord.table_number] = [];
      ordersByTable[ord.table_number].push(ord);
    }

    return tables.map(t => {
      const list = ordersByTable[t.table_number] || [];
      const unpaidList = list.filter(o => o.payment_status !== 'achitată');
      return {
        ...t,
        active_orders: list,
        unpaid_orders_count: unpaidList.length
      };
    });
  }

  /**
   * Actualizează starea unei mese (liberă, ocupată, rezervată).
   * Nu permite eliberarea mesei cât timp există comenzi neachitate sau încă neservite.
   * La eliberarea mesei ('liberă'), comenzile deja servite și achitate online trec automat în status final 'achitată'.
   */
  updateTableStatus(table_number, status) {
    if (!['liberă', 'ocupată', 'rezervată'].includes(status)) {
      throw new Error(`Stare masă invalidă: ${status}. Permise: liberă, ocupată, rezervată`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (status === 'liberă') {
        const blockingOrders = this.db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM orders
          WHERE table_number = ?
            AND status != 'achitată'
            AND (payment_status != 'achitată' OR status IN ('plasată', 'în preparare', 'gata'))
        `).get(table_number);

        if (blockingOrders && blockingOrders.cnt > 0) {
          throw new Error(`Masa ${table_number} are comenzi neachitate sau în curs de preparare/servire și nu poate fi eliberată.`);
        }
      } else if (status === 'rezervată') {
        const activeOrders = this.db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM orders
          WHERE table_number = ? AND status != 'achitată'
        `).get(table_number);

        if (activeOrders && activeOrders.cnt > 0) {
          throw new Error(`Masa ${table_number} are comenzi active și nu poate fi marcată ca rezervată.`);
        }
      }

      const res = this.db.prepare('UPDATE tables SET status = ? WHERE table_number = ?').run(status, table_number);
      if (res.changes === 0) {
        throw new Error(`Masa ${table_number} nu a fost găsită.`);
      }

      if (status === 'liberă') {
        this.db.prepare(`
          UPDATE orders
          SET status = 'achitată'
          WHERE table_number = ? AND payment_status = 'achitată' AND status = 'servită'
        `).run(table_number);
      }

      this.db.exec('COMMIT');
      return { table_number, status };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Helper intern pentru atașarea articolelor și formatarea URL-ului Notei de Plată PDF (evită N+1 și limita SQLITE_MAX_VARIABLE_NUMBER).
   */
  _attachItemsToOrders(orders) {
    if (!orders || orders.length === 0) return [];
    const orderIds = orders.map(o => o.id);
    const itemsByOrderId = {};
    const CHUNK_SIZE = 400;

    for (let i = 0; i < orderIds.length; i += CHUNK_SIZE) {
      const chunk = orderIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const chunkItems = this.db.prepare(`
        SELECT oi.id, oi.order_id, oi.dish_id, oi.quantity, oi.selected_extras, oi.item_price, d.name AS dish_name
        FROM order_items oi
        JOIN dishes d ON d.id = oi.dish_id
        WHERE oi.order_id IN (${placeholders})
      `).all(...chunk);

      for (const it of chunkItems) {
        if (!itemsByOrderId[it.order_id]) itemsByOrderId[it.order_id] = [];
        itemsByOrderId[it.order_id].push({
          id: it.id,
          dish_id: it.dish_id,
          dish_name: it.dish_name,
          quantity: it.quantity,
          item_price: it.item_price,
          extras: JSON.parse(it.selected_extras || '[]')
        });
      }
    }

    return orders.map(ord => ({
      ...ord,
      payment_status: ord.payment_status || (ord.status === 'achitată' ? 'achitată' : 'neachitată'),
      pdf_url: ord.pdf_receipt_path ? `/receipts/${ord.pdf_receipt_path}` : null,
      items: itemsByOrderId[ord.id] || []
    }));
  }

  /**
   * Returnează contoare agregate ale comenzilor (pentru statisticile din Admin).
   */
  getOrderCounts() {
    const row = this.db.prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status != 'achitată' THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN payment_status = 'achitată' THEN 1 ELSE 0 END), 0) AS paid
      FROM orders
    `).get();
    return {
      total: row ? Number(row.total) : 0,
      active: row ? Number(row.active) : 0,
      paid: row ? Number(row.paid) : 0
    };
  }

  /**
   * Returnează statistici agregate publice (număr mese, preparate și comenzi active, fără detalii de comenzi).
   */
  getPublicStats() {
    const tablesRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM tables').get();
    const dishesRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get();
    const activeRow = this.db.prepare("SELECT COUNT(*) AS cnt FROM orders WHERE status != 'achitată'").get();
    return {
      tables_count: tablesRow ? Number(tablesRow.cnt) : 0,
      dishes_count: dishesRow ? Number(dishesRow.cnt) : 0,
      active_orders_count: activeRow ? Number(activeRow.cnt) : 0
    };
  }

  /**
   * Obține comenzile, opțional filtrate după status, număr masă, stare de plată și paginare.
   */
  getOrders({ status, table_number, activeOnly, unpaidOnly, payment_status, payment_method, sort, limit, offset } = {}) {
    let sql = `
      SELECT o.id, o.table_number, o.status, o.total_price, o.placed_at, o.ready_at, o.paid_at,
             o.payment_status, o.payment_method, o.payment_id, p.pdf_receipt_path
      FROM orders o
      LEFT JOIN payments p ON p.id = o.payment_id
      WHERE 1=1
    `;
    const params = [];

    if (activeOnly) {
      sql += " AND o.status != 'achitată'";
    }
    if (unpaidOnly) {
      sql += " AND o.status != 'achitată' AND o.payment_status != 'achitată'";
    }
    if (status) {
      sql += ' AND o.status = ?';
      params.push(status);
    }
    if (payment_status) {
      sql += ' AND o.payment_status = ?';
      params.push(payment_status);
    }
    if (payment_method) {
      sql += ' AND o.payment_method = ?';
      params.push(payment_method);
    }
    if (table_number !== undefined && table_number !== null) {
      sql += ' AND o.table_number = ?';
      params.push(Number(table_number));
    }

    sql += ` ORDER BY o.placed_at ${sort === 'desc' ? 'DESC' : 'ASC'}`;

    if (Number.isInteger(limit) && limit > 0) {
      sql += ' LIMIT ?';
      params.push(limit);
      if (Number.isInteger(offset) && offset >= 0) {
        sql += ' OFFSET ?';
        params.push(offset);
      }
    }

    const orders = this.db.prepare(sql).all(...params);
    return this._attachItemsToOrders(orders);
  }

  /**
   * Obține o comandă după ID.
   */
  getOrderById(orderId) {
    const ord = this.db.prepare(`
      SELECT o.id, o.table_number, o.status, o.total_price, o.placed_at, o.ready_at, o.paid_at,
             o.payment_status, o.payment_method, o.payment_id, p.pdf_receipt_path
      FROM orders o
      LEFT JOIN payments p ON p.id = o.payment_id
      WHERE o.id = ?
    `).get(orderId);
    if (!ord) return null;
    return this._attachItemsToOrders([ord])[0];
  }

  /**
   * Actualizează starea unei comenzi respectând mașina de stări:
   * plasată -> în preparare | gata; în preparare -> gata; gata -> servită.
   */
  updateOrderStatus(orderId, newStatus) {
    const valid = ['plasată', 'în preparare', 'gata', 'servită', 'achitată'];
    if (!valid.includes(newStatus)) {
      throw new Error(`Stare comandă invalidă: ${newStatus}. Valori permise: ${valid.join(', ')}`);
    }

    const current = this.db.prepare('SELECT id, status FROM orders WHERE id = ?').get(orderId);
    if (!current) {
      throw new Error(`Comanda cu ID-ul ${orderId} nu a fost găsită.`);
    }
    if (current.status === 'achitată') {
      throw new Error(`Comanda ${orderId} este deja achitată și nu mai poate fi modificată.`);
    }

    const ALLOWED_TRANSITIONS = {
      'plasată': ['în preparare', 'gata'],
      'în preparare': ['gata'],
      'gata': ['servită'],
      'servită': []
    };
    const allowedNext = ALLOWED_TRANSITIONS[current.status] || [];
    if (!allowedNext.includes(newStatus)) {
      throw new Error(`Tranziție de stare nepermisă: "${current.status}" -> "${newStatus}".`);
    }

    const now = Date.now();
    let sql = 'UPDATE orders SET status = ?';
    const params = [newStatus];

    if (newStatus === 'gata') {
      sql += ', ready_at = ?';
      params.push(now);
    } else if (newStatus === 'achitată') {
      sql += ', paid_at = ?';
      params.push(now);
    }

    sql += ' WHERE id = ?';
    params.push(orderId);

    const res = this.db.prepare(sql).run(...params);
    if (res.changes === 0) {
      throw new Error(`Comanda cu ID-ul ${orderId} nu a fost găsită.`);
    }

    return this.getOrderById(orderId);
  }

  /**
   * Obține comenzile active ale mesei (inclusiv cele achitate online aflate încă în preparare/servire).
   */
  getTableActiveOrders(tableNumber) {
    return this.getOrders({ table_number: tableNumber, activeOnly: true });
  }

  /**
   * Obține exclusiv comenzile active neachitate pentru o masă (exclude comenzile deja achitate online).
   */
  getTableUnpaidOrders(tableNumber) {
    return this.getOrders({ table_number: tableNumber, unpaidOnly: true });
  }

  /**
   * Actualizează calea PDF a Notei de Plată în tabela payments.
   */
  setPaymentPdfPath(paymentId, fileName) {
    this.db.prepare('UPDATE payments SET pdf_receipt_path = ? WHERE id = ?').run(fileName, paymentId);
  }

  /**
   * Înregistrează plata cumulată a consumației neachitate pe masă (D-008).
   * - Card / Numerar (Casier): marchează comenzile neachitate (și eventualele comenzi online servite) ca 'achitată' și eliberează masa ('liberă').
   * - Online (Meniu / QR): marchează comenzile neachitate cu payment_status='achitată' și păstrează masa 'ocupată' dacă mai sunt comenzi nefinalizate la bucătărie/ospătar.
   */
  processPayment({ table_number, payment_method, pdf_receipt_path }) {
    if (!['Card', 'Numerar', 'Online'].includes(payment_method)) {
      throw new Error(`Metodă de plată invalidă: ${payment_method}. Permise: Card, Numerar, Online`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const unpaidOrders = this.db.prepare(`
        SELECT id, status, total_price 
        FROM orders 
        WHERE table_number = ? AND status != 'achitată' AND payment_status != 'achitată'
      `).all(table_number);

      if (unpaidOrders.length === 0) {
        throw new Error(`Masa ${table_number} nu are nicio consumație neachitată de încasat.`);
      }

      let totalAmount = 0;
      const orderIds = [];
      for (const ord of unpaidOrders) {
        totalAmount += ord.total_price;
        orderIds.push(ord.id);
      }

      const paymentId = `pay-${crypto.randomUUID()}`;
      const now = Date.now();

      // Inserare plată
      this.db.prepare(`
        INSERT INTO payments (id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        paymentId,
        table_number,
        JSON.stringify(orderIds),
        payment_method,
        totalAmount,
        pdf_receipt_path || null,
        now
      );

      let tableFreed = true;

      if (payment_method === 'Online') {
        // Verificăm dacă pe masă există comenzi încă ne-servite ('plasată', 'în preparare', 'gata')
        const pendingKitchenOrServing = this.db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM orders
          WHERE table_number = ? AND status IN ('plasată', 'în preparare', 'gata')
        `).get(table_number);

        const hasUnserved = pendingKitchenOrServing && pendingKitchenOrServing.cnt > 0;

        if (hasUnserved) {
          // Masa rămâne ocupată și comenzile își păstrează statusul de preparare/servire
          const markOnlinePaid = this.db.prepare(`
            UPDATE orders
            SET payment_status = 'achitată', payment_method = 'Online', payment_id = ?, paid_at = ?
            WHERE id = ?
          `);
          for (const id of orderIds) {
            markOnlinePaid.run(paymentId, now, id);
          }
          this.db.prepare("UPDATE tables SET status = 'ocupată' WHERE table_number = ? AND status = 'liberă'").run(table_number);
          tableFreed = false;
        } else {
          // Toate comenzile au fost deja servite -> finalizăm și eliberăm masa
          const markFullyPaid = this.db.prepare(`
            UPDATE orders
            SET status = 'achitată', payment_status = 'achitată', payment_method = 'Online', payment_id = ?, paid_at = ?
            WHERE id = ?
          `);
          for (const id of orderIds) {
            markFullyPaid.run(paymentId, now, id);
          }
          this.db.prepare(`
            UPDATE orders
            SET status = 'achitată'
            WHERE table_number = ? AND payment_status = 'achitată' AND status != 'achitată'
          `).run(table_number);
          this.db.prepare("UPDATE tables SET status = 'liberă' WHERE table_number = ?").run(table_number);
          tableFreed = true;
        }
      } else {
        // Încasare la Casier (Card POS / Numerar): verificăm dacă există comenzi plătite online încă negătite/neservite
        const unservedOnline = this.db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM orders
          WHERE table_number = ? AND payment_status = 'achitată' AND status IN ('plasată', 'în preparare', 'gata')
        `).get(table_number);
        const hasUnservedOnline = unservedOnline && unservedOnline.cnt > 0;

        const markPaid = this.db.prepare(`
          UPDATE orders 
          SET status = 'achitată', payment_status = 'achitată', payment_method = ?, payment_id = ?, paid_at = ? 
          WHERE id = ?
        `);
        for (const id of orderIds) {
          markPaid.run(payment_method, paymentId, now, id);
        }
        // Finalizăm doar comenzile plătite online care au fost deja servite (păstrăm în KDS/Ospătar cele încă neservite)
        this.db.prepare(`
          UPDATE orders
          SET status = 'achitată'
          WHERE table_number = ? AND payment_status = 'achitată' AND status = 'servită'
        `).run(table_number);

        if (!hasUnservedOnline) {
          this.db.prepare(`
            UPDATE tables 
            SET status = 'liberă' 
            WHERE table_number = ?
          `).run(table_number);
        }
        tableFreed = !hasUnservedOnline;
      }

      this.db.exec('COMMIT');

      return {
        payment_id: paymentId,
        table_number,
        order_ids: orderIds,
        payment_method,
        total_amount: totalAmount,
        pdf_receipt_path,
        paid_at: now,
        table_freed: tableFreed
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Returnează istoricul încasărilor / bonurilor fiscale emise.
   */
  getPayments(limit = 30) {
    return this.db.prepare(`
      SELECT id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at
      FROM payments
      ORDER BY paid_at DESC
      LIMIT ?
    `).all(limit);
  }

  /**
   * Returnează inventarul de ingrediente pentru ecranul de Admin.
   */
  getInventory() {
    return this.db.prepare(`
      SELECT id, name, unit, current_stock, min_threshold 
      FROM ingredients 
      ORDER BY name ASC
    `).all();
  }

  /**
   * Actualizează / aprovizionează stocul unui ingredient (Admin).
   */
  restockIngredient(ingredientId, addQuantity) {
    const qty = Number(addQuantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 10000) {
      throw new Error(`Cantitate invalidă de aprovizionare: ${addQuantity}. Trebuie să fie un număr întreg pozitiv între 1 și 10000.`);
    }

    const res = this.db.prepare(`
      UPDATE ingredients 
      SET current_stock = current_stock + ? 
      WHERE id = ?
    `).run(qty, ingredientId);

    if (res.changes === 0) {
      throw new Error(`Ingredientul ${ingredientId} nu există.`);
    }

    return this.db.prepare('SELECT id, name, unit, current_stock, min_threshold FROM ingredients WHERE id = ?').get(ingredientId);
  }

  /**
   * Returnează lista tuturor opțiunilor extra disponibile.
   */
  getDishExtras() {
    return this.db.prepare(`
      SELECT de.id, de.name, de.ingredient_id, de.quantity, de.price, i.current_stock, i.unit
      FROM dish_extras de
      JOIN ingredients i ON i.id = de.ingredient_id
      ORDER BY de.name ASC
    `).all();
  }

  /**
   * Alocă determinist (50% A / 50% B) varianta de test A/B pe baza experimentului și visitor_id.
   */
  assignAbVariant(experiment = 'extras_upsell_v1', visitorId = '') {
    const cleanExp = String(experiment || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanExp)) {
      throw new Error('Nume experiment invalid.');
    }
    const cleanVisitor = String(visitorId || '').trim() || `ab-${crypto.randomUUID()}`;
    if (cleanVisitor.length > 128) {
      throw new Error('Identificator vizitator invalid.');
    }
    const digest = crypto.createHash('sha256').update(`${cleanExp}:${cleanVisitor}`).digest();
    const variant = digest[0] % 2 === 0 ? 'A' : 'B';
    return { experiment: cleanExp, visitor_id: cleanVisitor, variant };
  }

  /**
   * Înregistrează un eveniment A/B ('view' sau 'conversion') în baza de date SQLite.
   */
  recordAbEvent({ experiment, variant, visitor_id, event_type, metadata = null }) {
    const cleanExp = String(experiment || '').trim();
    const cleanVisitor = String(visitor_id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanExp)) {
      throw new Error('Nume experiment invalid.');
    }
    if (variant !== 'A' && variant !== 'B') {
      throw new Error("Varianta trebuie să fie 'A' sau 'B'.");
    }
    if (event_type !== 'view' && event_type !== 'conversion') {
      throw new Error("Tipul evenimentului trebuie să fie 'view' sau 'conversion'.");
    }
    if (!cleanVisitor || cleanVisitor.length > 128) {
      throw new Error('Identificator vizitator invalid.');
    }

    const metaJson = metadata && typeof metadata === 'object' ? JSON.stringify(metadata) : null;
    const now = Date.now();
    const info = this.db.prepare(`
      INSERT INTO ab_events (experiment, variant, visitor_id, event_type, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(cleanExp, variant, cleanVisitor, event_type, metaJson, now);

    return {
      id: Number(info.lastInsertRowid),
      experiment: cleanExp,
      variant,
      visitor_id: cleanVisitor,
      event_type,
      created_at: now
    };
  }

  /**
   * Calculează statisticile comparative (afișări, conversii, rată de conversie și câștigător) pentru un experiment A/B.
   */
  getAbResults(experiment = 'extras_upsell_v1') {
    const cleanExp = String(experiment || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanExp)) {
      throw new Error('Nume experiment invalid.');
    }

    const rows = this.db.prepare(`
      SELECT
        variant,
        SUM(CASE WHEN event_type = 'view' THEN 1 ELSE 0 END) AS views,
        SUM(CASE WHEN event_type = 'conversion' THEN 1 ELSE 0 END) AS conversions,
        COUNT(DISTINCT CASE WHEN event_type = 'view' THEN visitor_id END) AS unique_views,
        COUNT(DISTINCT CASE WHEN event_type = 'conversion' THEN visitor_id END) AS unique_conversions
      FROM ab_events
      WHERE experiment = ?
      GROUP BY variant
    `).all(cleanExp);

    const byVariant = {
      A: { variant: 'A', views: 0, conversions: 0, conversion_rate: 0, unique_views: 0, unique_conversions: 0 },
      B: { variant: 'B', views: 0, conversions: 0, conversion_rate: 0, unique_views: 0, unique_conversions: 0 }
    };

    for (const r of rows) {
      const views = Number(r.views || 0);
      const conversions = Number(r.conversions || 0);
      const rate = views > 0 ? Number(((conversions / views) * 100).toFixed(2)) : 0;
      byVariant[r.variant] = {
        variant: r.variant,
        views,
        conversions,
        conversion_rate: rate,
        unique_views: Number(r.unique_views || 0),
        unique_conversions: Number(r.unique_conversions || 0)
      };
    }

    const totalViews = byVariant.A.views + byVariant.B.views;
    const totalConversions = byVariant.A.conversions + byVariant.B.conversions;

    let winner = 'date insuficiente';
    let uplift_pct = 0;
    if (byVariant.A.views > 0 && byVariant.B.views > 0) {
      const rateA = byVariant.A.conversion_rate;
      const rateB = byVariant.B.conversion_rate;
      if (rateB > rateA) {
        winner = 'B';
        uplift_pct = Number((rateB - rateA).toFixed(2));
      } else if (rateA > rateB) {
        winner = 'A';
        uplift_pct = Number((rateA - rateB).toFixed(2));
      } else {
        winner = 'egal';
      }
    }

    return {
      experiment: cleanExp,
      variants: [byVariant.A, byVariant.B],
      total_views: totalViews,
      total_conversions: totalConversions,
      winner,
      uplift_pct
    };
  }

  /**
   * Returnează sau generează cheia HMAC pentru semnarea sesiunii Admin (salvată local în SQLite).
   */
  getOrCreateSessionSecret() {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    const row = this.db.prepare("SELECT value FROM admin_config WHERE key = 'session_secret'").get();
    if (row && row.value) return row.value;
    const generated = crypto.randomBytes(32).toString('hex');
    this.db.prepare("INSERT OR IGNORE INTO admin_config (key, value) VALUES ('session_secret', ?)").run(generated);
    const persisted = this.db.prepare("SELECT value FROM admin_config WHERE key = 'session_secret'").get();
    return persisted ? persisted.value : generated;
  }

  /**
   * Verifică dacă există cel puțin un cont de administrator configurat.
   */
  hasAdminUsers() {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get();
    return Boolean(row && row.cnt > 0);
  }

  /**
   * Creează un cont de administrator cu parolă hashuită (scrypt + salt aleator).
   */
  createAdminUser(username, password) {
    const cleanUser = String(username || '').trim();
    const rawPass = String(password || '');
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(cleanUser)) {
      throw new Error('Numele de utilizator trebuie să aibă între 3 și 32 de caractere (litere, cifre, ., _, -).');
    }
    if (rawPass.length < 4 || rawPass.length > 128) {
      throw new Error('Parola trebuie să aibă între 4 și 128 de caractere.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(rawPass, salt, 64).toString('hex');
    const now = Date.now();
    this.db.prepare(`
      INSERT INTO admin_users (username, password_salt, password_hash, created_at)
      VALUES (?, ?, ?, ?)
    `).run(cleanUser, salt, hash, now);

    return { username: cleanUser, created_at: now };
  }

  /**
   * Verifică credențialele administratorului față de variabilele de mediu (dacă sunt setate) sau tabela admin_users.
   */
  verifyAdminCredentials(username, password) {
    const cleanUser = String(username || '').trim();
    const rawPass = String(password || '');
    if (!cleanUser || !rawPass) return false;

    if (process.env.ADMIN_PASSWORD) {
      const expectedUser = (process.env.ADMIN_USERNAME || 'admin').trim();
      const userMatch = cleanUser === expectedUser;
      const a = crypto.createHash('sha256').update(rawPass).digest();
      const b = crypto.createHash('sha256').update(String(process.env.ADMIN_PASSWORD)).digest();
      if (userMatch && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    }

    const userRow = this.db.prepare('SELECT username, password_salt, password_hash FROM admin_users WHERE username = ?').get(cleanUser);
    if (!userRow) return false;

    const derived = crypto.scryptSync(rawPass, userRow.password_salt, 64);
    const stored = Buffer.from(userRow.password_hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  }

  /**
   * Extrage istoricul complet (comenzi, plăți și rezultate Test A/B) pentru export / download.
   */
  getExportHistoryData() {
    const orders = this.getOrders({ sort: 'desc', limit: 10000, offset: 0 });
    const payments = this.db.prepare(`
      SELECT id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at
      FROM payments
      ORDER BY paid_at DESC
    `).all().map(p => ({
      ...p,
      order_ids: JSON.parse(p.order_ids || '[]')
    }));
    const abTesting = this.getAbResults('extras_upsell_v1');
    const totalRevenue = payments.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);

    return {
      exported_at: new Date().toISOString(),
      summary: {
        orders_count: orders.length,
        payments_count: payments.length,
        total_revenue: Number(totalRevenue.toFixed(2))
      },
      orders,
      payments,
      ab_testing: abTesting
    };
  }

  /**
   * Resetează exclusiv istoricul operațional (comenzi, plăți, evenimente A/B, sloturi) și eliberează mesele,
   * păstrând stocurile curente, rețetele și conturile de administrator.
   */
  resetOperationalHistory() {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        DELETE FROM ab_events;
        DELETE FROM resource_slots;
        DELETE FROM order_items;
        DELETE FROM orders;
        DELETE FROM payments;
        UPDATE tables SET status = 'liberă';
      `);
      this.db.exec('COMMIT');
      return { reset_at: Date.now() };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Închide conexiunea cu baza de date.
   */
  close() {
    this.db.close();
  }
}

module.exports = RestaurantDB;
