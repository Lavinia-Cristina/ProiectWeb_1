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
const OfferService = require('../services/offerService');
const AllergenService = require('../services/allergenService');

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
        qr_code_url TEXT NOT NULL,
        bill_requested_method TEXT CHECK(bill_requested_method IN ('Card', 'Numerar')),
        bill_requested_at INTEGER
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

      -- 4. Rețete (compoziție per preparat; is_removable=1 permite modificator "fără")
      CREATE TABLE IF NOT EXISTS recipe_items (
        dish_id TEXT REFERENCES dishes(id) ON DELETE CASCADE,
        ingredient_id TEXT REFERENCES ingredients(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        unit TEXT NOT NULL,
        is_removable INTEGER NOT NULL DEFAULT 0,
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
        status TEXT NOT NULL DEFAULT 'plasată' CHECK(status IN ('neconfirmată', 'plasată', 'în preparare', 'gata', 'servită', 'achitată', 'expirată', 'anulată')),
        total_price REAL NOT NULL,
        placed_at INTEGER NOT NULL,
        ready_at INTEGER,
        paid_at INTEGER,
        payment_status TEXT NOT NULL DEFAULT 'neachitată' CHECK(payment_status IN ('neachitată', 'achitată')),
        payment_method TEXT,
        payment_id TEXT,
        reservation_expires_at INTEGER,
        discount_total REAL NOT NULL DEFAULT 0,
        applied_offers TEXT NOT NULL DEFAULT '[]'
      );

      -- 8. Articole comandate
      CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
        dish_id TEXT REFERENCES dishes(id),
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        selected_extras TEXT, -- JSON array
        item_price REAL NOT NULL,
        omitted_ingredients TEXT NOT NULL DEFAULT '[]',
        applied_offer TEXT,
        discount_amount REAL NOT NULL DEFAULT 0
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

      -- 11. Conturi Utilizatori (Roluri: admin, staff, ospatar, bucatar, casier) & Configurație Sesiune
      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL DEFAULT 'admin' CHECK(role IN ('admin', 'staff', 'ospatar', 'bucatar', 'casier')),
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- 12. Oferte promoționale (Happy Hour cu zile/ore, 2+1, procent pe categorie)
      CREATE TABLE IF NOT EXISTS offers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('happy_hour', 'two_plus_one', 'category_percent')),
        priority INTEGER NOT NULL,
        target_categories TEXT NOT NULL DEFAULT '[]',
        target_dish_ids TEXT NOT NULL DEFAULT '[]',
        discount_percent REAL NOT NULL DEFAULT 0,
        start_hour INTEGER,
        end_hour INTEGER,
        active_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
        active INTEGER NOT NULL DEFAULT 1
      );

      -- 13. Rezervări temporare de stoc (TTL 10 min pentru comenzi neconfirmate)
      CREATE TABLE IF NOT EXISTS stock_reservations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        expires_at INTEGER NOT NULL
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
      CREATE INDEX IF NOT EXISTS idx_stock_res_expires ON stock_reservations(expires_at);
      CREATE INDEX IF NOT EXISTS idx_stock_res_order ON stock_reservations(order_id);
    `);

    try {
      this.db.exec("ALTER TABLE dishes ADD COLUMN weight TEXT NOT NULL DEFAULT ''");
    } catch {
      // Coloana weight există deja
    }

    try {
      this.db.exec('ALTER TABLE recipe_items ADD COLUMN is_removable INTEGER NOT NULL DEFAULT 0');
    } catch {
      // Coloana is_removable există deja
    }

    const tableCols = [
      "ALTER TABLE tables ADD COLUMN bill_requested_method TEXT CHECK(bill_requested_method IN ('Card', 'Numerar'))",
      'ALTER TABLE tables ADD COLUMN bill_requested_at INTEGER'
    ];
    for (const alterSql of tableCols) {
      try {
        this.db.exec(alterSql);
      } catch {
        // Coloana există deja
      }
    }

    // Migrări automate sigure pentru baze de date existente (D-009 & Twist P02)
    const orderCols = [
      "ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'neachitată' CHECK(payment_status IN ('neachitată', 'achitată'))",
      'ALTER TABLE orders ADD COLUMN payment_method TEXT',
      'ALTER TABLE orders ADD COLUMN payment_id TEXT',
      'ALTER TABLE orders ADD COLUMN reservation_expires_at INTEGER',
      'ALTER TABLE orders ADD COLUMN discount_total REAL NOT NULL DEFAULT 0',
      "ALTER TABLE orders ADD COLUMN applied_offers TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE order_items ADD COLUMN omitted_ingredients TEXT NOT NULL DEFAULT '[]'",
      'ALTER TABLE order_items ADD COLUMN applied_offer TEXT',
      'ALTER TABLE order_items ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0',
      "ALTER TABLE offers ADD COLUMN active_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]'",
      "ALTER TABLE admin_users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin' CHECK(role IN ('admin', 'staff', 'ospatar', 'bucatar', 'casier'))"
    ];
    for (const alterSql of orderCols) {
      try {
        this.db.exec(alterSql);
      } catch {
        // Coloana există deja
      }
    }
    this.db.exec("UPDATE orders SET payment_status = 'achitată' WHERE status = 'achitată' AND payment_status != 'achitată'");

    // Migrare constraint orders pentru a permite stările 'neconfirmată', 'expirată', 'anulată'
    const ordersMeta = this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get();
    if (ordersMeta && ordersMeta.sql && !ordersMeta.sql.includes("'neconfirmată'")) {
      this.db.exec('PRAGMA foreign_keys = OFF;');
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(`
          CREATE TABLE orders_new (
            id TEXT PRIMARY KEY,
            table_number INTEGER REFERENCES tables(table_number),
            status TEXT NOT NULL DEFAULT 'plasată' CHECK(status IN ('neconfirmată', 'plasată', 'în preparare', 'gata', 'servită', 'achitată', 'expirată', 'anulată')),
            total_price REAL NOT NULL,
            placed_at INTEGER NOT NULL,
            ready_at INTEGER,
            paid_at INTEGER,
            payment_status TEXT NOT NULL DEFAULT 'neachitată' CHECK(payment_status IN ('neachitată', 'achitată')),
            payment_method TEXT,
            payment_id TEXT,
            reservation_expires_at INTEGER,
            discount_total REAL NOT NULL DEFAULT 0,
            applied_offers TEXT NOT NULL DEFAULT '[]'
          );
          INSERT INTO orders_new (id, table_number, status, total_price, placed_at, ready_at, paid_at, payment_status, payment_method, payment_id, reservation_expires_at, discount_total, applied_offers)
          SELECT id, table_number, status, total_price, placed_at, ready_at, paid_at, payment_status, payment_method, payment_id, reservation_expires_at, discount_total, applied_offers FROM orders;
          DROP TABLE orders;
          ALTER TABLE orders_new RENAME TO orders;
          CREATE INDEX IF NOT EXISTS idx_orders_table_status ON orders(table_number, status);
          CREATE INDEX IF NOT EXISTS idx_orders_status_placed ON orders(status, placed_at);
          CREATE INDEX IF NOT EXISTS idx_orders_placed_at ON orders(placed_at DESC);
          CREATE INDEX IF NOT EXISTS idx_orders_active_table ON orders(table_number, placed_at) WHERE status != 'achitată';
          CREATE INDEX IF NOT EXISTS idx_orders_active_placed ON orders(placed_at) WHERE status != 'achitată';
        `);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      } finally {
        this.db.exec('PRAGMA foreign_keys = ON;');
      }
    }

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
   * Returnează toate ofertele configurate în baza de date.
   */
  getOffers() {
    return this.db.prepare(`
      SELECT id, name, type, priority, target_categories, target_dish_ids, discount_percent, start_hour, end_hour, active_days, active
      FROM offers
      ORDER BY priority DESC, id ASC
    `).all().map(o => ({
      ...o,
      target_categories: JSON.parse(o.target_categories || '[]'),
      target_dish_ids: JSON.parse(o.target_dish_ids || '[]'),
      active_days: JSON.parse(o.active_days || '[0,1,2,3,4,5,6]')
    }));
  }

  /**
   * Helper intern (rulat în interiorul unei tranzacții BEGIN IMMEDIATE) care expiră rezervările
   * de stoc depășite și restaurează cantitățile în tabela ingredients.
   */
  _expireStaleReservationsInTx(nowMs = Date.now()) {
    const expiredRows = this.db.prepare(`
      SELECT id, order_id, ingredient_id, quantity
      FROM stock_reservations
      WHERE expires_at <= ?
    `).all(nowMs);

    if (expiredRows.length === 0) {
      return { order_ids: [], stock_restored: false };
    }

    const restoreStock = this.db.prepare('UPDATE ingredients SET current_stock = current_stock + ? WHERE id = ?');
    const orderIdsSet = new Set();

    for (const row of expiredRows) {
      restoreStock.run(row.quantity, row.ingredient_id);
      orderIdsSet.add(row.order_id);
    }

    this.db.prepare('DELETE FROM stock_reservations WHERE expires_at <= ?').run(nowMs);

    const markExpired = this.db.prepare(`
      UPDATE orders
      SET status = 'expirată'
      WHERE id = ? AND status = 'neconfirmată'
    `);
    for (const orderId of orderIdsSet) {
      markExpired.run(orderId);
    }

    return {
      order_ids: Array.from(orderIdsSet),
      stock_restored: true
    };
  }

  /**
   * Expiră atomic rezervările temporare de ingrediente (TTL 10 min) care au depășit termenul.
   */
  expireStaleReservations(nowMs = Date.now()) {
    const hasAny = this.db.prepare('SELECT 1 FROM stock_reservations WHERE expires_at <= ? LIMIT 1').get(nowMs);
    if (!hasAny) {
      return { order_ids: [], stock_restored: false };
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const res = this._expireStaleReservationsInTx(nowMs);
      this.db.exec('COMMIT');
      return res;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Returnează harta stocurilor: { [ingredient_id]: current_stock }
   */
  getStockMap() {
    this.expireStaleReservations();
    const rows = this.db.prepare('SELECT id, current_stock FROM ingredients').all();
    const map = {};
    for (const r of rows) {
      map[r.id] = r.current_stock;
    }
    return map;
  }

  /**
   * Returnează meniul complet cu disponibilitatea calculată dinamic în timp real,
   * inclusiv ingredientele opționale ce pot fi omise cu modificator "fără".
   */
  getMenuWithAvailability() {
    const stockMap = this.getStockMap();
    const dishes = this.db.prepare('SELECT id, name, category, price, weight, allergens FROM dishes').all();
    const recipeRows = this.db.prepare(`
      SELECT r.dish_id, r.ingredient_id, r.quantity, r.unit, r.is_removable, i.name AS ingredient_name
      FROM recipe_items r
      JOIN ingredients i ON i.id = r.ingredient_id
    `).all();

    // Grupare rețete pe preparate
    const recipesByDish = {};
    const removableByDish = {};
    for (const r of recipeRows) {
      if (!recipesByDish[r.dish_id]) recipesByDish[r.dish_id] = [];
      recipesByDish[r.dish_id].push({
        ingredient_id: r.ingredient_id,
        name: r.ingredient_name,
        quantity: r.quantity,
        unit: r.unit,
        is_removable: Boolean(r.is_removable)
      });
      if (r.is_removable) {
        if (!removableByDish[r.dish_id]) removableByDish[r.dish_id] = [];
        const ingStock = stockMap[r.ingredient_id] !== undefined ? stockMap[r.ingredient_id] : 0;
        removableByDish[r.dish_id].push({
          ingredient_id: r.ingredient_id,
          name: r.ingredient_name,
          unit: r.unit,
          current_stock: ingStock,
          in_stock: ingStock >= r.quantity
        });
      }
    }

    return dishes.map(d => {
      const recipe = recipesByDish[d.id] || [];
      const allergens = JSON.parse(d.allergens || '[]');
      const avail = AvailabilityService.calculateDishAvailability({ recipe }, stockMap);
      const removables = removableByDish[d.id] || [];
      const requiredOmitSet = new Set(avail.required_omit_ingredient_ids || []);
      const requiredOmitIngredients = removables
        .filter(r => requiredOmitSet.has(r.ingredient_id))
        .map(r => ({ ingredient_id: r.ingredient_id, name: r.name, unit: r.unit }));

      return {
        id: d.id,
        name: d.name,
        category: d.category,
        price: d.price,
        weight: d.weight || '',
        allergens,
        dietary_tags: AllergenService.computeDietaryTags({ id: d.id, category: d.category, allergens }, recipe),
        recipe,
        removable_ingredients: removables,
        is_available: avail.is_available,
        standard_available: avail.standard_available,
        requires_omit: avail.requires_omit,
        required_omit_ingredients: requiredOmitIngredients,
        max_portions: avail.max_portions
      };
    });
  }

  /**
   * Helper comun pentru validarea articolelor, calculul stocului (excluzând modificatorii "fără")
   * și aplicarea ofertelor cu prioritate & non-cumulare (D-004).
   */
  _prepareOrderComputation({ items, evaluationDate = new Date() }) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Comanda trebuie să conțină o listă validă de preparate.');
    }

    const requiredStock = {}; // { ingredient_id: total_quantity }
    const getDish = this.db.prepare('SELECT id, name, category, price FROM dishes WHERE id = ?');
    const getRecipe = this.db.prepare(`
      SELECT r.ingredient_id, r.quantity, r.is_removable, i.name AS ingredient_name
      FROM recipe_items r
      JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.dish_id = ?
    `);
    const getExtra = this.db.prepare('SELECT id, name, ingredient_id, quantity, price FROM dish_extras WHERE id = ?');

    const preparedForOffers = [];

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

      const recipe = getRecipe.all(item.dish_id);
      const recipeMap = new Map(recipe.map(r => [r.ingredient_id, r]));

      // Validare modificatori "fără" (omit_ingredients)
      const omittedIngredients = [];
      const omittedSet = new Set();
      if (item.omit_ingredients !== undefined) {
        if (!Array.isArray(item.omit_ingredients)) {
          throw new Error(`Modificatorii "fără" pentru ${item.dish_id} trebuie să fie o listă.`);
        }
        for (const ingId of item.omit_ingredients) {
          if (typeof ingId !== 'string' || !ingId.trim()) {
            throw new Error(`Modificator "fără" invalid pentru ${item.dish_id}.`);
          }
          if (omittedSet.has(ingId)) {
            throw new Error(`Modificatorii "fără" duplicați nu sunt permisi pentru ${item.dish_id}.`);
          }
          const recItem = recipeMap.get(ingId);
          if (!recItem) {
            throw new Error(`Ingredientul "${ingId}" nu face parte din rețeta preparatului ${dish.name}.`);
          }
          if (!recItem.is_removable) {
            throw new Error(`Ingredientul principal "${recItem.ingredient_name}" nu poate fi omis din ${dish.name}.`);
          }
          omittedSet.add(ingId);
          omittedIngredients.push({
            ingredient_id: recItem.ingredient_id,
            name: recItem.ingredient_name
          });
        }
      }

      // Adăugare ingrediente rețetă de bază (sărind peste cele omise cu "fără")
      for (const r of recipe) {
        if (omittedSet.has(r.ingredient_id)) continue;
        requiredStock[r.ingredient_id] = (requiredStock[r.ingredient_id] || 0) + (r.quantity * qty);
      }

      // Adăugare ingrediente și cost extra-uri (suportă atât { id, quantity } cât și legacy ['extra_id'])
      const itemExtras = [];
      let extrasTotalPerUnit = 0;
      let extrasTotalForLine = 0;
      if (item.extras !== undefined && item.extras !== null) {
        if (!Array.isArray(item.extras)) {
          throw new Error(`Opțiunile extra pentru ${item.dish_id} trebuie să fie o listă.`);
        }
        const seenExtraIds = new Set();

        for (const rawExtra of item.extras) {
          let extraId;
          let extraQty;
          let isAbsoluteQty = false;

          if (typeof rawExtra === 'string') {
            extraId = rawExtra.trim();
            extraQty = qty;
          } else if (rawExtra && typeof rawExtra === 'object' && !Array.isArray(rawExtra)) {
            if (typeof rawExtra.id !== 'string' || !rawExtra.id.trim()) {
              throw new Error(`Opțiune extra invalidă pentru ${item.dish_id}: lipsește câmpul 'id'.`);
            }
            extraId = rawExtra.id.trim();
            const parsedExtraQty = rawExtra.quantity === undefined ? 1 : rawExtra.quantity;
            if (!Number.isInteger(parsedExtraQty) || parsedExtraQty < 1 || parsedExtraQty > 50) {
              throw new Error(`Cantitate extra invalidă pentru "${extraId}": trebuie să fie un întreg între 1 și 50.`);
            }
            extraQty = parsedExtraQty;
            isAbsoluteQty = true;
          } else {
            throw new Error(`Format opțiune extra invalid pentru ${item.dish_id}.`);
          }

          if (!extraId) {
            throw new Error(`Identificator opțiune extra invalid pentru ${item.dish_id}.`);
          }
          if (seenExtraIds.has(extraId)) {
            throw new Error(`Opțiunile extra duplicate nu sunt permise pentru ${item.dish_id}.`);
          }
          seenExtraIds.add(extraId);

          const extra = getExtra.get(extraId);
          if (!extra) {
            throw new Error(`Opțiunea extra ${extraId} nu există.`);
          }

          const lineExtraSubtotal = Math.round((Number(extra.price) * extraQty + Number.EPSILON) * 100) / 100;
          itemExtras.push({
            id: extra.id,
            name: extra.name,
            price: extra.price,
            quantity: extraQty
          });
          extrasTotalForLine = Math.round((extrasTotalForLine + lineExtraSubtotal + Number.EPSILON) * 100) / 100;
          if (!isAbsoluteQty) {
            extrasTotalPerUnit = Math.round((extrasTotalPerUnit + Number(extra.price) + Number.EPSILON) * 100) / 100;
          }
          requiredStock[extra.ingredient_id] = (requiredStock[extra.ingredient_id] || 0) + (extra.quantity * extraQty);
        }
      }

      preparedForOffers.push({
        dish,
        quantity: qty,
        extras: itemExtras,
        extrasTotalPerUnit,
        extrasTotal: extrasTotalForLine,
        omitted_ingredients: omittedIngredients
      });
    }

    const offers = this.getOffers();
    const offerEval = OfferService.evaluateOrderOffers({
      items: preparedForOffers,
      offers,
      now: evaluationDate
    });

    const processedItems = offerEval.items.map(ev => ({
      dish_id: ev.dish.id,
      name: ev.dish.name,
      category: ev.dish.category,
      quantity: ev.quantity,
      extras: ev.extras,
      omitted_ingredients: ev.omitted_ingredients,
      base_price: ev.base_subtotal,
      discount_amount: ev.discount_amount,
      applied_offer: ev.applied_offer,
      skipped_offers: ev.skipped_offers,
      item_price: ev.final_subtotal
    }));

    return {
      processedItems,
      requiredStock,
      baseTotal: offerEval.base_total,
      discountTotal: offerEval.discount_total,
      finalTotal: offerEval.final_total,
      appliedOffers: offerEval.applied_offers
    };
  }

  /**
   * Previzualizare autoritară pe server a prețurilor, ofertelor și conflictelor fără a modifica stocul.
   */
  previewOrderPricing({ items, evaluationDate = new Date() }) {
    const computed = this._prepareOrderComputation({ items, evaluationDate });
    return {
      base_total: computed.baseTotal,
      discount_total: computed.discountTotal,
      total_price: computed.finalTotal,
      applied_offers: computed.appliedOffers,
      items: computed.processedItems
    };
  }

  /**
   * Plasare atomică a comenzii (sau creare rezervare temporară 10 min dacă confirm === false)
   * cu scădere de stoc și calcul autoritar pe server (D-004, D-008).
   */
  placeOrderAtomic({
    table_number,
    items,
    client_supplied_price,
    pay_online = false,
    confirm = true,
    reservationTtlMs = 10 * 60 * 1000,
    evaluationDate = new Date()
  }) {
    if (!Number.isInteger(table_number) || table_number < 1 || table_number > 12) {
      throw new Error(`Număr masă invalid: ${table_number}. Localul are exact mesele 1 - 12.`);
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Comanda trebuie să conțină o listă validă de preparate.');
    }
    if (pay_online !== undefined && typeof pay_online !== 'boolean') {
      throw new Error("Parametrul 'pay_online' trebuie să fie boolean (true sau false).");
    }
    if (pay_online === true) {
      throw new Error('Plata cu cardul se realizează exclusiv prin Casier (/cashier).');
    }
    if (confirm !== undefined && typeof confirm !== 'boolean') {
      throw new Error("Parametrul 'confirm' trebuie să fie boolean (true sau false).");
    }
    if (!confirm && pay_online) {
      throw new Error('Plata online directă nu este permisă; plata cu cardul se realizează exclusiv prin Casier.');
    }

    // Începem tranzacția exclusivă (lock de scriere imediat)
    this.db.exec('BEGIN IMMEDIATE');

    try {
      const now = Date.now();
      this._expireStaleReservationsInTx(now);

      // 1. Calcul stoc necesar și prețuri/oferte autoritare pe server
      const computed = this._prepareOrderComputation({ items, evaluationDate });
      const { processedItems, requiredStock, discountTotal, finalTotal, appliedOffers } = computed;

      // 2. Verificare atomică a disponibilității stocului pentru fiecare ingredient
      let stockAvailabilityMaybeChanged = false;
      const getStock = this.db.prepare('SELECT id, name, current_stock, unit FROM ingredients WHERE id = ?');
      const removableUsageStmt = this.db.prepare('SELECT MAX(is_removable) AS is_rem FROM recipe_items WHERE dish_id = ? AND ingredient_id = ?');
      for (const [ingId, reqQty] of Object.entries(requiredStock)) {
        const ing = getStock.get(ingId);
        if (!ing || ing.current_stock < reqQty) {
          const ingName = ing ? ing.name : ingId;
          const available = ing ? ing.current_stock : 0;
          const unit = ing ? ing.unit : '';
          const canOmitHint = processedItems.some(pi => {
            const omittedAlready = (pi.omitted_ingredients || []).some(o => o.ingredient_id === ingId);
            if (omittedAlready) return false;
            const row = removableUsageStmt.get(pi.dish_id, ingId);
            return Boolean(row && row.is_rem === 1);
          });
          const hint = canOmitHint ? ` Puteți comanda preparatul în varianta „Fără ${ingName}”.` : '';
          throw new Error(`Stoc insuficient pentru ingredientul "${ingName}". Necesar: ${reqQty} ${unit}, Disponibil: ${available} ${unit}.${hint} Comanda a fost respinsă fără a modifica stocul.`);
        }
        if (ing.current_stock - reqQty <= 1) {
          stockAvailabilityMaybeChanged = true;
        }
      }

      // 3. Decrementare stocuri ingrediente (inclusiv pentru rezervarea temporară de 10 min)
      const updateStock = this.db.prepare('UPDATE ingredients SET current_stock = current_stock - ? WHERE id = ?');
      for (const [ingId, reqQty] of Object.entries(requiredStock)) {
        updateStock.run(reqQty, ingId);
      }

      // 4. Inserare comandă cu total calculat strict de server (D-004, D-008)
      const orderId = `ord-${crypto.randomUUID()}`;
      const isConfirmed = confirm !== false;
      const status = isConfirmed ? 'plasată' : 'neconfirmată';
      const reservationExpiresAt = isConfirmed ? null : (now + reservationTtlMs);
      const isOnlinePaid = isConfirmed && pay_online === true;
      const paymentStatus = isOnlinePaid ? 'achitată' : 'neachitată';
      const paymentMethod = isOnlinePaid ? 'Online' : null;
      const paymentId = isOnlinePaid ? `pay-${crypto.randomUUID()}` : null;
      const paidAt = isOnlinePaid ? now : null;

      this.db.prepare(`
        INSERT INTO orders (
          id, table_number, status, total_price, placed_at, paid_at,
          payment_status, payment_method, payment_id, reservation_expires_at,
          discount_total, applied_offers
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderId,
        table_number,
        status,
        finalTotal,
        now,
        paidAt,
        paymentStatus,
        paymentMethod,
        paymentId,
        reservationExpiresAt,
        discountTotal,
        JSON.stringify(appliedOffers)
      );

      // Inserare articole comandă
      const insertItem = this.db.prepare(`
        INSERT INTO order_items (
          id, order_id, dish_id, quantity, selected_extras, item_price,
          omitted_ingredients, applied_offer, discount_amount
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (let i = 0; i < processedItems.length; i++) {
        const it = processedItems[i];
        insertItem.run(
          `${orderId}-item-${i + 1}`,
          orderId,
          it.dish_id,
          it.quantity,
          JSON.stringify(it.extras),
          it.item_price,
          JSON.stringify(it.omitted_ingredients || []),
          it.applied_offer ? JSON.stringify(it.applied_offer) : null,
          it.discount_amount || 0
        );
      }

      if (!isConfirmed) {
        const insertRes = this.db.prepare(`
          INSERT INTO stock_reservations (order_id, ingredient_id, quantity, expires_at)
          VALUES (?, ?, ?, ?)
        `);
        for (const [ingId, reqQty] of Object.entries(requiredStock)) {
          insertRes.run(orderId, ingId, reqQty, reservationExpiresAt);
        }
      }

      if (isOnlinePaid) {
        this.db.prepare(`
          INSERT INTO payments (id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at)
          VALUES (?, ?, ?, 'Online', ?, NULL, ?)
        `).run(paymentId, table_number, JSON.stringify([orderId]), finalTotal, now);
      }

      // 5. Actualizare stare masă -> ocupată doar la confirmarea comenzii
      if (isConfirmed) {
        this.db.prepare(`
          UPDATE tables 
          SET status = 'ocupată' 
          WHERE table_number = ? AND status IN ('liberă', 'rezervată')
        `).run(table_number);
      }

      this.db.exec('COMMIT');

      return {
        order_id: orderId,
        table_number,
        status,
        total_price: finalTotal,
        discount_total: discountTotal,
        applied_offers: appliedOffers,
        placed_at: now,
        paid_at: paidAt,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        payment_id: paymentId,
        reservation_expires_at: reservationExpiresAt,
        stock_depleted: stockAvailabilityMaybeChanged,
        items: processedItems
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Confirmă o comandă neconfirmată aflată încă în fereastra de 10 minute,
   * eliberând intrările din stock_reservations și trimițând comanda către KDS ('plasată').
   */
  confirmOrderReservation(orderId, { pay_online = false } = {}) {
    if (pay_online !== undefined && typeof pay_online !== 'boolean') {
      throw new Error("Parametrul 'pay_online' trebuie să fie boolean (true sau false).");
    }
    if (pay_online === true) {
      throw new Error('Plata cu cardul se realizează exclusiv prin Casier (/cashier).');
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = Date.now();
      this._expireStaleReservationsInTx(now);

      const ord = this.db.prepare(`
        SELECT id, table_number, status, total_price, reservation_expires_at, discount_total, applied_offers
        FROM orders
        WHERE id = ?
      `).get(orderId);

      if (!ord) {
        const notFoundErr = new Error(`Comanda cu ID-ul ${orderId} nu a fost găsită.`);
        notFoundErr.code = 'NOT_FOUND';
        throw notFoundErr;
      }
      if (ord.status === 'expirată') {
        const expErr = new Error('Rezervarea temporară de 10 minute a expirat, iar stocul a fost eliberat.');
        expErr.code = 'RESERVATION_EXPIRED';
        throw expErr;
      }
      if (ord.status !== 'neconfirmată') {
        const invErr = new Error(`Comanda ${orderId} are deja starea "${ord.status}" și nu mai poate fi confirmată.`);
        invErr.code = 'INVALID_STATE';
        throw invErr;
      }

      this.db.prepare('DELETE FROM stock_reservations WHERE order_id = ?').run(orderId);

      const isOnlinePaid = pay_online === true;
      const paymentStatus = isOnlinePaid ? 'achitată' : 'neachitată';
      const paymentMethod = isOnlinePaid ? 'Online' : null;
      const paymentId = isOnlinePaid ? `pay-${crypto.randomUUID()}` : null;
      const paidAt = isOnlinePaid ? now : null;

      this.db.prepare(`
        UPDATE orders
        SET status = 'plasată',
            placed_at = ?,
            reservation_expires_at = NULL,
            payment_status = ?,
            payment_method = ?,
            payment_id = ?,
            paid_at = ?
        WHERE id = ?
      `).run(now, paymentStatus, paymentMethod, paymentId, paidAt, orderId);

      if (isOnlinePaid) {
        this.db.prepare(`
          INSERT INTO payments (id, table_number, order_ids, payment_method, total_amount, pdf_receipt_path, paid_at)
          VALUES (?, ?, ?, 'Online', ?, NULL, ?)
        `).run(paymentId, ord.table_number, JSON.stringify([orderId]), ord.total_price, now);
      }

      this.db.prepare(`
        UPDATE tables
        SET status = 'ocupată'
        WHERE table_number = ? AND status IN ('liberă', 'rezervată')
      `).run(ord.table_number);

      this.db.exec('COMMIT');

      const confirmedOrder = this.getOrderById(orderId);
      return {
        ...confirmedOrder,
        order_id: confirmedOrder.id
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Anulează o comandă neconfirmată și restaurează imediat stocul rezervat.
   */
  cancelOrderReservation(orderId) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = Date.now();
      this._expireStaleReservationsInTx(now);

      const ord = this.db.prepare('SELECT id, table_number, status FROM orders WHERE id = ?').get(orderId);
      if (!ord) {
        const notFoundErr = new Error(`Comanda cu ID-ul ${orderId} nu a fost găsită.`);
        notFoundErr.code = 'NOT_FOUND';
        throw notFoundErr;
      }
      if (ord.status === 'expirată') {
        this.db.exec('COMMIT');
        return { order_id: orderId, status: 'expirată', stock_restored: false };
      }
      if (ord.status !== 'neconfirmată') {
        const invErr = new Error(`Doar comenzile neconfirmate pot fi anulate (stare curentă: "${ord.status}").`);
        invErr.code = 'INVALID_STATE';
        throw invErr;
      }

      const reservedRows = this.db.prepare('SELECT ingredient_id, quantity FROM stock_reservations WHERE order_id = ?').all(orderId);
      const restoreStock = this.db.prepare('UPDATE ingredients SET current_stock = current_stock + ? WHERE id = ?');
      for (const r of reservedRows) {
        restoreStock.run(r.quantity, r.ingredient_id);
      }
      this.db.prepare('DELETE FROM stock_reservations WHERE order_id = ?').run(orderId);
      this.db.prepare("UPDATE orders SET status = 'anulată', reservation_expires_at = NULL WHERE id = ?").run(orderId);

      this.db.exec('COMMIT');
      return { order_id: orderId, table_number: ord.table_number, status: 'anulată', stock_restored: reservedRows.length > 0 };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Returnează rezervările temporare active (neconfirmate) pentru o masă.
   */
  getTablePendingReservations(tableNumber) {
    this.expireStaleReservations();
    const rows = this.db.prepare(`
      SELECT o.id, o.table_number, o.status, o.total_price, o.placed_at, o.ready_at, o.paid_at,
             o.payment_status, o.payment_method, o.payment_id, o.reservation_expires_at,
             o.discount_total, o.applied_offers, NULL AS pdf_receipt_path
      FROM orders o
      WHERE o.table_number = ? AND o.status = 'neconfirmată'
      ORDER BY o.placed_at DESC
    `).all(tableNumber);
    return this._attachItemsToOrders(rows);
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
    this.expireStaleReservations();
    const tables = this.db.prepare('SELECT table_number, status, qr_code_url, bill_requested_method, bill_requested_at FROM tables ORDER BY table_number ASC').all();
    const activeOrders = this.db.prepare(`
      SELECT id, table_number, status, total_price, placed_at, payment_status, payment_method
      FROM orders 
      WHERE status IN ('plasată', 'în preparare', 'gata', 'servită')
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
   * Înregistrează solicitarea clientului de a achita nota la Casier (Card sau Numerar).
   * Blochează solicitarea cât timp există comenzi neconfirmate de bucătărie (D-014).
   */
  requestTableBill(tableNumber, paymentMethod = 'Card') {
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 12) {
      throw new Error(`Număr masă invalid: ${tableNumber}. Localul are exact mesele 1 - 12.`);
    }
    if (!['Card', 'Numerar'].includes(paymentMethod)) {
      throw new Error(`Metodă de plată solicitată invalidă: ${paymentMethod}. Permise: Card, Numerar`);
    }

    this.expireStaleReservations();
    this._assertTableReadyForPaymentOrBill(tableNumber, 'solicitarea notei de plată la Casier');

    const now = Date.now();
    this.db.prepare(`
      UPDATE tables
      SET bill_requested_method = ?, bill_requested_at = ?
      WHERE table_number = ?
    `).run(paymentMethod, now, tableNumber);

    return {
      table_number: tableNumber,
      payment_method: paymentMethod,
      requested_at: now
    };
  }

  /**
   * Returnează starea solicitării de plată la Casier pentru o masă.
   */
  getTableBillRequest(tableNumber) {
    return this.db.prepare(`
      SELECT bill_requested_method, bill_requested_at
      FROM tables
      WHERE table_number = ?
    `).get(tableNumber) || { bill_requested_method: null, bill_requested_at: null };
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
            AND status IN ('plasată', 'în preparare', 'gata', 'servită')
            AND (payment_status != 'achitată' OR status IN ('plasată', 'în preparare', 'gata'))
        `).get(table_number);

        if (blockingOrders && blockingOrders.cnt > 0) {
          throw new Error(`Masa ${table_number} are comenzi neachitate sau în curs de preparare/servire și nu poate fi eliberată.`);
        }
      } else if (status === 'rezervată') {
        const activeOrders = this.db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM orders
          WHERE table_number = ? AND status IN ('plasată', 'în preparare', 'gata', 'servită')
        `).get(table_number);

        if (activeOrders && activeOrders.cnt > 0) {
          throw new Error(`Masa ${table_number} are comenzi active și nu poate fi marcată ca rezervată.`);
        }
      }

      const res = this.db.prepare(`
        UPDATE tables
        SET status = ?,
            bill_requested_method = CASE WHEN ? = 'liberă' THEN NULL ELSE bill_requested_method END,
            bill_requested_at = CASE WHEN ? = 'liberă' THEN NULL ELSE bill_requested_at END
        WHERE table_number = ?
      `).run(status, status, status, table_number);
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
        SELECT oi.id, oi.order_id, oi.dish_id, oi.quantity, oi.selected_extras, oi.item_price,
               oi.omitted_ingredients, oi.applied_offer, oi.discount_amount, d.name AS dish_name
        FROM order_items oi
        JOIN dishes d ON d.id = oi.dish_id
        WHERE oi.order_id IN (${placeholders})
      `).all(...chunk);

      for (const it of chunkItems) {
        if (!itemsByOrderId[it.order_id]) itemsByOrderId[it.order_id] = [];
        let parsedOffer = null;
        if (it.applied_offer) {
          try { parsedOffer = JSON.parse(it.applied_offer); } catch {}
        }
        itemsByOrderId[it.order_id].push({
          id: it.id,
          dish_id: it.dish_id,
          dish_name: it.dish_name,
          quantity: it.quantity,
          item_price: it.item_price,
          extras: JSON.parse(it.selected_extras || '[]'),
          omitted_ingredients: JSON.parse(it.omitted_ingredients || '[]'),
          applied_offer: parsedOffer,
          discount_amount: Number(it.discount_amount || 0)
        });
      }
    }

    return orders.map(ord => {
      let parsedOffers = [];
      if (ord.applied_offers) {
        try { parsedOffers = JSON.parse(ord.applied_offers); } catch {}
      }
      return {
        ...ord,
        discount_total: Number(ord.discount_total || 0),
        applied_offers: parsedOffers,
        payment_status: ord.payment_status || (ord.status === 'achitată' ? 'achitată' : 'neachitată'),
        pdf_url: ord.pdf_receipt_path ? `/receipts/${ord.pdf_receipt_path}` : null,
        items: itemsByOrderId[ord.id] || []
      };
    });
  }

  /**
   * Returnează contoare agregate ale comenzilor (pentru statisticile din Admin).
   */
  getOrderCounts() {
    const row = this.db.prepare(`
      SELECT
        SUM(CASE WHEN status NOT IN ('neconfirmată', 'expirată', 'anulată') THEN 1 ELSE 0 END) AS total,
        COALESCE(SUM(CASE WHEN status IN ('plasată', 'în preparare', 'gata', 'servită') THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN payment_status = 'achitată' THEN 1 ELSE 0 END), 0) AS paid
      FROM orders
    `).get();
    return {
      total: row ? Number(row.total || 0) : 0,
      active: row ? Number(row.active || 0) : 0,
      paid: row ? Number(row.paid || 0) : 0
    };
  }

  /**
   * Returnează statistici agregate publice (număr mese, preparate și comenzi active, fără detalii de comenzi).
   */
  getPublicStats() {
    const tablesRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM tables').get();
    const dishesRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get();
    const activeRow = this.db.prepare("SELECT COUNT(*) AS cnt FROM orders WHERE status IN ('plasată', 'în preparare', 'gata', 'servită')").get();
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
             o.payment_status, o.payment_method, o.payment_id, o.reservation_expires_at,
             o.discount_total, o.applied_offers, p.pdf_receipt_path
      FROM orders o
      LEFT JOIN payments p ON p.id = o.payment_id
      WHERE 1=1
    `;
    const params = [];

    if (activeOnly) {
      sql += " AND o.status IN ('plasată', 'în preparare', 'gata', 'servită')";
    }
    if (unpaidOnly) {
      sql += " AND o.status IN ('plasată', 'în preparare', 'gata', 'servită') AND o.payment_status != 'achitată'";
    }
    if (status) {
      sql += ' AND o.status = ?';
      params.push(status);
    } else if (!activeOnly && !unpaidOnly) {
      sql += " AND o.status NOT IN ('neconfirmată', 'expirată', 'anulată')";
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
             o.payment_status, o.payment_method, o.payment_id, o.reservation_expires_at,
             o.discount_total, o.applied_offers, p.pdf_receipt_path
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
   * Verifică dacă o masă are comenzi active neachitate și dacă toate au fost confirmate din KDS ('gata' sau 'servită').
   * Blochează solicitarea notei și încasarea când există comenzi în 'neconfirmată', 'plasată' sau 'în preparare'.
   */
  _assertTableReadyForPaymentOrBill(tableNumber, actionLabel = 'încasare') {
    const unpaidOrders = this.db.prepare(`
      SELECT id, status, total_price
      FROM orders
      WHERE table_number = ?
        AND status IN ('neconfirmată', 'plasată', 'în preparare', 'gata', 'servită')
        AND payment_status != 'achitată'
    `).all(tableNumber);

    if (unpaidOrders.length === 0) {
      throw new Error(`Masa ${tableNumber} nu are nicio consumație neachitată pentru ${actionLabel}.`);
    }

    const blockingOrders = unpaidOrders.filter(o => ['neconfirmată', 'plasată', 'în preparare'].includes(o.status));
    if (blockingOrders.length > 0) {
      const states = [...new Set(blockingOrders.map(o => o.status))].join(', ');
      const err = new Error(
        `Masa ${tableNumber} are ${blockingOrders.length} comenzi încă nefinalizate de bucătărie (${states}). Toate comenzile neachitate trebuie confirmate din KDS ca "gata" (sau "servită") înainte de ${actionLabel}.`
      );
      err.code = 'KDS_NOT_READY';
      throw err;
    }

    return unpaidOrders;
  }

  /**
   * Înregistrează plata cumulată a consumației neachitate pe masă (D-008, D-014).
   * - Card / Numerar (Casier): marchează comenzile neachitate (și eventualele comenzi online servite) ca 'achitată' și eliberează masa ('liberă').
   * - Online (Meniu / QR): marchează comenzile neachitate cu payment_status='achitată' și păstrează masa 'ocupată' dacă mai sunt comenzi nefinalizate la bucătărie/ospătar.
   */
  processPayment({ table_number, payment_method, pdf_receipt_path }) {
    if (!['Card', 'Numerar', 'Online'].includes(payment_method)) {
      throw new Error(`Metodă de plată invalidă: ${payment_method}. Permise: Card, Numerar, Online`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const now = Date.now();
      this._expireStaleReservationsInTx(now);
      const unpaidOrders = this._assertTableReadyForPaymentOrBill(table_number, 'încasare');

      let totalAmount = 0;
      const orderIds = [];
      for (const ord of unpaidOrders) {
        totalAmount += ord.total_price;
        orderIds.push(ord.id);
      }

      const paymentId = `pay-${crypto.randomUUID()}`;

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
            WHERE table_number = ? AND payment_status = 'achitată' AND status IN ('plasată', 'în preparare', 'gata', 'servită')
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
            SET status = 'liberă',
                bill_requested_method = NULL,
                bill_requested_at = NULL
            WHERE table_number = ?
          `).run(table_number);
        } else {
          this.db.prepare(`
            UPDATE tables
            SET bill_requested_method = NULL,
                bill_requested_at = NULL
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
   * Verifică dacă există cel puțin un cont pentru un rol dat (ex. 'admin', 'staff').
   */
  hasUsersByRole(role = 'admin') {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM admin_users WHERE role = ?').get(role);
    return Boolean(row && row.cnt > 0);
  }

  hasAdminUsers() {
    return this.hasUsersByRole('admin');
  }

  /**
   * Creează un cont de utilizator cu rol și parolă hashuită (scrypt + salt aleator).
   */
  createUser(username, password, role = 'staff') {
    const cleanUser = String(username || '').trim();
    const rawPass = String(password || '');
    const cleanRole = String(role || 'staff').trim();
    const validRoles = ['admin', 'staff', 'ospatar', 'bucatar', 'casier'];
    if (!validRoles.includes(cleanRole)) {
      throw new Error(`Rol invalid: ${cleanRole}. Valori permise: ${validRoles.join(', ')}`);
    }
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
      INSERT INTO admin_users (username, role, password_salt, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanUser, cleanRole, salt, hash, now);

    return { username: cleanUser, role: cleanRole, created_at: now };
  }

  createAdminUser(username, password) {
    return this.createUser(username, password, 'admin');
  }

  listUsers() {
    return this.db.prepare(`
      SELECT id, username, role, created_at
      FROM admin_users
      ORDER BY role ASC, username ASC
    `).all();
  }

  deleteUser(username) {
    const cleanUser = String(username || '').trim();
    const target = this.db.prepare('SELECT id, username, role FROM admin_users WHERE username = ?').get(cleanUser);
    if (!target) {
      throw new Error(`Utilizatorul "${cleanUser}" nu a fost găsit.`);
    }
    this.db.prepare('DELETE FROM admin_users WHERE username = ?').run(cleanUser);
    return { deleted: true, username: cleanUser };
  }

  /**
   * Verifică credențialele utilizatorului față de variabilele de mediu (admin/staff) și tabela admin_users.
   * Returnează { username, role } sau null dacă nu corespund.
   */
  verifyUserCredentials(username, password) {
    const cleanUser = String(username || '').trim();
    const rawPass = String(password || '');
    if (!cleanUser || !rawPass) return null;

    const envChecks = [
      { user: (process.env.ADMIN_USERNAME || 'admin').trim(), pass: process.env.ADMIN_PASSWORD, role: 'admin' },
      { user: (process.env.STAFF_USERNAME || 'staff').trim(), pass: process.env.STAFF_PASSWORD, role: 'staff' }
    ];
    for (const cfg of envChecks) {
      if (!cfg.pass) continue;
      if (cleanUser === cfg.user) {
        const a = crypto.createHash('sha256').update(rawPass).digest();
        const b = crypto.createHash('sha256').update(String(cfg.pass)).digest();
        if (crypto.timingSafeEqual(a, b)) {
          return { username: cleanUser, role: cfg.role };
        }
      }
    }

    const userRow = this.db.prepare('SELECT username, role, password_salt, password_hash FROM admin_users WHERE username = ?').get(cleanUser);
    if (!userRow) return null;

    const derived = crypto.scryptSync(rawPass, userRow.password_salt, 64);
    const stored = Buffer.from(userRow.password_hash, 'hex');
    if (derived.length !== stored.length) return null;
    if (!crypto.timingSafeEqual(derived, stored)) return null;
    return { username: userRow.username, role: userRow.role || 'admin' };
  }

  verifyAdminCredentials(username, password) {
    const user = this.verifyUserCredentials(username, password);
    return Boolean(user && user.role === 'admin');
  }

  /**
   * Generează raportul zilnic operațional pentru o dată calendaristică YYYY-MM-DD:
   * vânzări (total, defalcare Card/Numerar, nr. comenzi), top preparate comandate
   * și ingrediente cu stoc sub pragul minim (current_stock <= min_threshold).
   */
  getDailyReport(dateStr) {
    let cleanDate = dateStr ? String(dateStr).trim() : '';
    if (!cleanDate) {
      const now = new Date();
      cleanDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);
    if (!m) {
      throw new Error('Format dată invalid. Utilizați formatul YYYY-MM-DD (ex. 2026-12-01).');
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const startDate = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (startDate.getFullYear() !== year || startDate.getMonth() !== month - 1 || startDate.getDate() !== day) {
      throw new Error(`Dată calendaristică invalidă: ${cleanDate}.`);
    }
    const startMs = startDate.getTime();
    const endMs = new Date(year, month - 1, day + 1, 0, 0, 0, 0).getTime();

    const payStats = this.db.prepare(`
      SELECT
        COALESCE(SUM(total_amount), 0) AS total_revenue,
        COUNT(*) AS payments_count,
        COALESCE(SUM(CASE WHEN payment_method = 'Card' THEN total_amount ELSE 0 END), 0) AS card_total,
        COALESCE(SUM(CASE WHEN payment_method = 'Card' THEN 1 ELSE 0 END), 0) AS card_count,
        COALESCE(SUM(CASE WHEN payment_method = 'Numerar' THEN total_amount ELSE 0 END), 0) AS cash_total,
        COALESCE(SUM(CASE WHEN payment_method = 'Numerar' THEN 1 ELSE 0 END), 0) AS cash_count
      FROM payments
      WHERE paid_at >= ? AND paid_at < ?
    `).get(startMs, endMs);

    const ordStats = this.db.prepare(`
      SELECT
        COUNT(*) AS orders_count,
        COALESCE(SUM(CASE WHEN payment_status = 'achitată' THEN 1 ELSE 0 END), 0) AS paid_orders_count,
        COALESCE(SUM(CASE WHEN payment_status != 'achitată' THEN 1 ELSE 0 END), 0) AS unpaid_orders_count
      FROM orders
      WHERE placed_at >= ? AND placed_at < ?
        AND status NOT IN ('neconfirmată', 'expirată', 'anulată')
    `).get(startMs, endMs);

    const topDishes = this.db.prepare(`
      SELECT
        oi.dish_id,
        d.name AS dish_name,
        d.category,
        SUM(oi.quantity) AS total_quantity,
        ROUND(SUM(oi.item_price), 2) AS total_revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN dishes d ON d.id = oi.dish_id
      WHERE o.placed_at >= ? AND o.placed_at < ?
        AND o.status NOT IN ('neconfirmată', 'expirată', 'anulată')
      GROUP BY oi.dish_id, d.name, d.category
      ORDER BY total_quantity DESC, total_revenue DESC, d.name ASC
      LIMIT 10
    `).all(startMs, endMs).map(r => ({
      dish_id: r.dish_id,
      dish_name: r.dish_name,
      category: r.category,
      total_quantity: Number(r.total_quantity || 0),
      total_revenue: Number(r.total_revenue || 0)
    }));

    const lowStock = this.db.prepare(`
      SELECT id, name, unit, current_stock, min_threshold
      FROM ingredients
      WHERE current_stock <= min_threshold
      ORDER BY (current_stock - min_threshold) ASC, name ASC
    `).all().map(i => ({
      ...i,
      deficit: Math.max(0, i.min_threshold - i.current_stock)
    }));

    return {
      date: cleanDate,
      sales: {
        total_revenue: Number(Number(payStats.total_revenue || 0).toFixed(2)),
        payments_count: Number(payStats.payments_count || 0),
        card_total: Number(Number(payStats.card_total || 0).toFixed(2)),
        card_count: Number(payStats.card_count || 0),
        cash_total: Number(Number(payStats.cash_total || 0).toFixed(2)),
        cash_count: Number(payStats.cash_count || 0),
        orders_count: Number(ordStats.orders_count || 0),
        paid_orders_count: Number(ordStats.paid_orders_count || 0),
        unpaid_orders_count: Number(ordStats.unpaid_orders_count || 0)
      },
      top_dishes: topDishes,
      low_stock_ingredients: lowStock
    };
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
        DELETE FROM stock_reservations;
        DELETE FROM resource_slots;
        DELETE FROM order_items;
        DELETE FROM orders;
        DELETE FROM payments;
        UPDATE tables SET status = 'liberă', bill_requested_method = NULL, bill_requested_at = NULL;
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
