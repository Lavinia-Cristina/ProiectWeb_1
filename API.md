# Documentație API & Stream SSE — Restaurant Kon Tiki (P02)

> Documentație autoritară pentru contractul **[C-001](docs/agents/CONTRACTS.md#c-001--http-rest-api-sse-realtime-stream-%C8%99i-autentificare-sesiune-kon-tiki)**, generată direct din [`src/server.js`](src/server.js) și [`src/realtime/sse.js`](src/realtime/sse.js).

- **Format răspunsuri JSON:** `{ "success": true, ... }` sau `{ "success": false, "error": "<mesaj>" }`
- **Port implicit:** `3000` (`PORT`)
- **Bază de date:** SQLite (`WAL`, `DB_PATH`)

---

## 1. Autentificare și Autorizare pe Roluri (RBAC — D-010)

Sistemul folosește cookie-ul `kt_admin_session` (`HttpOnly; SameSite=Lax; Path=/`, TTL 12 ore, semnat HMAC-SHA256) pentru personal și administrare, păstrând **accesul public fără cont** pentru clienții de la mese.

| Nivel acces | Roluri acceptate | Răspuns neautentificat / insuficient |
|---|---|---|
| **Public (Client)** | Fără autentificare | Acces direct |
| **`requireStaffAccess`** | `admin`, `staff`, `ospatar`, `bucatar`, `casier` | `401` fără sesiune / `403` rol invalid (sau `STAFF_ACCESS_TOKEN` lipsă) |
| **Ospătar** | `admin`, `staff`, `ospatar` | `401` / `403` |
| **Bucătar / KDS** | `admin`, `staff`, `ospatar`, `bucatar` | `401` / `403` (`ospatar` doar `servită`; `bucatar` doar `în preparare` / `gata`) |
| **Casier** | `admin`, `staff`, `casier` | `401` / `403` |
| **`requireAdminSession`** | exclusiv `admin` | `401` neautentificat / `403` orice alt rol |

> Opțional, pentru automatizări API poate fi setat `STAFF_ACCESS_TOKEN` și transmis prin header-ul `x-staff-token`.

---

## 2. Rute HTML / SSR și Fișiere Statice

| Metodă | Rută | Acces | Descriere |
|---|---|---|---|
| `GET` | `/menu`, `/client-menu.html` | Public | Meniul digital randat SSR + JSON-LD Schema.org (`Menu`, 100 preparate, alergeni, `dietary_tags`) |
| `GET` | `/order-status` | Public | Stadiul comenzii la masă (`public/order-status.html`) |
| `GET` | `/waiter` | UI cu poartă RBAC | Tabletă ospătar (`public/waiter.html`) |
| `GET` | `/kds` | UI cu poartă RBAC | Kitchen Display System (`public/kds.html`) |
| `GET` | `/cashier` | UI cu poartă RBAC | Casă de marcat & terminal Card/Numerar (`public/cashier.html`) |
| `GET` | `/monitor` | UI cu poartă RBAC | Monitor central restaurant (`public/monitor.html`) |
| `GET` | `/admin` | UI cu poartă Admin | Administrare stocuri, raport zilnic, utilizatori, export/reset istoric (`public/admin.html`) |
| `GET` | `/qr-tables` | Public | Standuri tipăribile QR pentru mesele 1–12 (`public/qr-tables.html`) |
| `GET` | `/receipts/<file>.pdf` | Public (`X-Robots-Tag: noindex`) | Fișiere PDF statice din `data/receipts/` |

---

## 3. Stream în Timp Real — Server-Sent Events (D-002)

### `GET /api/events`
Deschide conexiune `text/event-stream` (`Cache-Control: no-cache, no-transform`, heartbeat `: heartbeat` la 20s, `retry: 3000`).  
Dacă `STAFF_ACCESS_TOKEN` este configurat și cererea nu are header valid `x-staff-token`, payload-urile sensibile sunt redactate la `{ table_number, status, time, table_freed }`.

**Evenimente emise:**
- `connected` — `{ message, time }` la conectare
- `order:new` — obiectul complet al comenzii confirmate plasate
- `order:status` — `{ order_id, status, updated }` sau `{ table_number, status: 'achitată' }`
- `table:status` — `{ table_number, status }`
- `table:bill_requested` — notificare solicitare plată la Casier
- `stock:update` — `{ order_id, reserved }` / `{ ingredient }` / `{ expired_order_ids }` / `{ cancelled_order_id }`
- `payment:done` — `{ payment_id, table_number, total_amount, payment_method, payment_status, table_freed, pdf_url }`
- `reservation:expired` — `{ order_ids, table_number? }`
- `client:table_selected` — `{ table_number }`
- `ab:event` — `{ experiment, variant, event_type }`
- `system:reset` — `{ time, scope }`

---

## 4. Rute Mese (1–12) & Statistici

### `GET /api/stats` *(Public)*
Returnează statisticile publice ale localului (`db.getPublicStats()`).

### `GET /api/client-table` *(Public)* / `POST /api/client-table` *(Public)*
Citește sau sincronizează masa activă selectată în kiosk (`{ "table_number": 1..12 }`). Emite `client:table_selected`.

### `GET /api/tables` *(Public sau Staff via `?staff=1`)*
- Fără `?staff=1`: returnează lista sanitizată pentru cele 12 mese (`table_number`, `status`, `qr_code_url`, `bill_requested_method`, `bill_requested_at`).
- Cu `?staff=1`: necesită sesiune `requireStaffAccess` (`401`/`403`).

### `POST /api/tables/:table_number/request-bill` *(Public — Client)*
Solicită nota de plată la Casier (`{ "payment_method": "Card" | "Numerar" }`, implicit `"Card"`). Emite `table:bill_requested`. Returnează `409 Conflict` (`code: "KDS_NOT_READY"`) dacă masa are comenzi neachitate în stare `'neconfirmată'`, `'plasată'` sau `'în preparare'`.

### `POST /api/tables/:table_number/status` *(Roluri: `admin`, `staff`, `ospatar`)*
Actualizează starea mesei (`"liberă"`, `"ocupată"`, `"rezervată"`). Emite `table:status`.

---

## 5. Rute Meniu, Oferte, Extra-uri & Alergeni

### `GET /api/menu` *(Public)*
Returnează `{ success: true, menu, extras, offers }`. Fiecare preparat include `is_available`, `standard_available`, `requires_omit`, `required_omit_ingredients`, `dietary_tags`, `allergens`, `recipe` (cu `in_stock` pe ingredientele secundare `is_removable`), plus `offers` annotate cu starea curentă (inclusiv `active_days` L–V `1..5` și `14:00–17:00`).

### `GET /api/offers` *(Public)* / `GET /api/extras` *(Public)* / `GET /api/allergens` *(Public)*
Returnează lista ofertelor active cu status, opțiunile extra cu stoc disponibil, respectiv cele 15 grupe oficiale de alergeni (CE 2000-13 / H.G. 751/2008).

---

## 6. Rute Comenzi & Rezervări Temporare 10 min (D-004, D-011, D-012)

### `POST /api/orders/preview` *(Public)*
Calculează pe server prețul, reducerile pe oferte prioritizate și totalul fără a crea comandă.

**Request:**
```json
{
  "items": [
    { "dish_id": "tiramisu", "quantity": 2, "extras": [], "omit_ingredients": [] }
  ]
}
```
**Response `200`:** `{ "success": true, "preview": { "subtotal": 40, "discount_total": 6, "total_price": 34, ... } }`

### `POST /api/orders` *(Public — Client / Staff)*
Plasează atomic comanda (`confirm !== false`) sau rezervă temporar stocul timp de 10 minute (`confirm: false`, status `'neconfirmată'`).
- `item.extras` acceptă atât obiecte `{ "id": "extra_smantana", "quantity": 1 }` (cantitate absolută `1..50` per linie de comandă, nemultiplicată cu `item.quantity`), cât și formatul de compatibilitate cu string-uri `["extra_smantana"]`; ID-urile duplicate sunt respinse cu `400`.
- Ignoră `client_supplied_price` (D-004).
- Respinge `pay_online: true` cu `400` (D-009 — plata cu cardul se face exclusiv la Casier).
- Respinge varianta standard cu `409` dacă un ingredient secundar (`is_removable=1`) are stoc 0 (indică varianta „fără `<ingredient>`”).
- Returnează `201 Created` cu `{ success: true, order }` sau `409 Conflict` la stoc insuficient.

### `POST /api/orders/:id/confirm` *(Public)* / `POST /api/orders/:id/cancel` *(Public)*
Confirmă o rezervare `'neconfirmată'` (trece în `'plasată'` și trimite la KDS via `order:new`; returnează `410 Gone` dacă a expirat TTL-ul de 10 minute) sau o anulează restaurând stocul.

### `GET /api/orders/table/:table_number` *(Public — Client la masă)*
Returnează comenzile active, `pending_reservations`, `unpaid_orders`, `has_unready_orders`, `can_settle_payment`, totalurile de plată și cererea de notă pentru masa `1..12`.

### `GET /api/orders` *(Roluri: `admin`, `staff`, `ospatar`, `bucatar`, `casier`)*
Suportă query params validați strict (`status`, `table_number`, `activeOnly`, `unpaidOnly`, `payment_status`, `payment_method`, `sort=asc|desc`, `limit=1..200`, `offset>=0`, `includeCounts=true`). Parametrii invalizi întorc `400`.

### `GET /api/orders/:id` *(Roluri: `admin`, `staff`, `ospatar`, `bucatar`, `casier`)*
Returnează detaliile unei comenzi (`404` dacă nu există).

### `POST /api/orders/:id/status` *(Roluri: `admin`, `staff`, `ospatar`, `bucatar`)*
Actualizează starea comenzii:
- `ospatar`: doar `'servită'` (`403` altfel)
- `bucatar`: doar `'în preparare'` și `'gata'` (`403` altfel)
- `'achitată'` este interzis direct aici (`400`; se stabilește doar prin `POST /api/payments`).

---

## 7. Rute Încasare & Notă de Plată PDF (D-007, D-009)

### `POST /api/payments/online` *(Dezactivat — `400`)*
Returnează constant `400`: plata cu cardul se procesează exclusiv prin `/cashier`.

### `POST /api/payments` *(Roluri: `admin`, `staff`, `casier`)*
Încasează consumația neachitată a mesei (`payment_method`: `"Card"` sau `"Numerar"`, opțional `card_last4` din 4 cifre), marchează automat `payment_status: "încasat"` / comenzi `'achitată'`, eliberează masa și generează `nota_plata_<id>.pdf`. Returnează `409 Conflict` (`code: "KDS_NOT_READY"`) dacă masa are comenzi neachitate încă în stare `'neconfirmată'`, `'plasată'` sau `'în preparare'` (D-014).

**Request:**
```json
{ "table_number": 4, "payment_method": "Card", "card_last4": "4242" }
```
**Response `201`:**
```json
{
  "success": true,
  "payment": { "payment_id": "...", "table_number": 4, "payment_method": "Card", "payment_status": "încasat", "total_amount": 48, "table_freed": true },
  "pdf_url": "/receipts/nota_plata_....pdf"
}
```

### `GET /api/payments` *(Roluri: `admin`, `staff`, `casier`)*
Listează ultimele 50 încasări cu `pdf_url`.

### `GET /api/receipts/:fileName` *(Public, validare strictă anti-Path Traversal)*
Servește PDF-ul doar dacă numele respectă `^(nota_plata|bon)_[a-zA-Z0-9_-]+\.pdf$` (`400` altfel, `404` dacă lipsește).

---

## 8. Rute Coduri QR (D-007)

- `GET /api/qr/:table_number` — JSON cu `qr_data_url` (DataURL PNG) pentru masa `1..12`
- `GET /api/qr/:table_number/image.png` — imagine PNG binară
- `GET /api/qr-all` — toate cele 12 coduri QR (`getBaseUrl` cu protecție împotriva `Host` Header Injection)

---

## 9. Rute Autentificare RBAC & Administrare (D-010)

| Metodă | Rută | Acces | Descriere |
|---|---|---|---|
| `GET` | `/api/auth/session`, `/api/admin/session` | Public | Returnează `{ authenticated, username, role, configured, staff_configured }` |
| `POST` | `/api/auth/login` | Public | Autentificare orice rol valid (`admin`, `staff`, `ospatar`, `bucatar`, `casier`); setează cookie `kt_admin_session` (`503` dacă nu există conturi configurate, `401` credențiale greșite) |
| `POST` | `/api/admin/login` | Public | Autentificare strictă pentru rol `admin` (`403` dacă rolul nu este `admin`) |
| `POST` | `/api/auth/logout`, `/api/admin/logout` | Public | Șterge cookie-ul `kt_admin_session` |
| `GET` | `/api/admin/daily-report?date=YYYY-MM-DD` | `admin` | Raport zilnic: total vânzări LEI, nr. comenzi, defalcare Card/Numerar, top 10 preparate, ingrediente cu `current_stock <= min_threshold` |
| `GET` | `/api/admin/users` | `admin` | Listează conturile din SQLite (`id`, `username`, `role`, `created_at` — fără hash-uri) |
| `POST` | `/api/admin/users` | `admin` | Creează utilizator cu parolă hash-uită `scrypt` (`username`, `password`, `role`) |
| `DELETE` | `/api/admin/users/:username` | `admin` | Șterge un utilizator |
| `GET` | `/api/admin/inventory` | `admin` | Inventarul complet al celor 21 ingrediente |
| `POST` | `/api/admin/restock` | `admin` | Aprovizionare ingredient (`{ ingredient_id, quantity }`); emite `stock:update` |
| `GET` | `/api/admin/history/export?format=json\|csv` | `admin` | Export comenzi, plăți și rezultate Test A/B în JSON sau CSV UTF-8 BOM (protecție CSV formula injection) |
| `POST` | `/api/admin/history/reset` | `admin` | Resetează istoricul operațional păstrând stocul și conturile; emite `system:reset` |
| `POST` | `/api/admin/reset` | `admin` | Re-populează întreaga bază cu datele de seed Kon Tiki |

---

## 10. Rute Test A/B (`extras_upsell_v1` — PATTERN-004)

- `GET /api/ab/assign?experiment=extras_upsell_v1&visitor_id=...&force=A|B` *(Public)* — alocare deterministă 50/50 pe SHA-256 (`400` la `force` invalid)
- `POST /api/ab/event` *(Public)* — înregistrează eveniment `view` sau `conversion` (`201 Created`) și emite `ab:event`
- `GET /api/ab/results?experiment=extras_upsell_v1` *(`admin`)* — statistici afișări, conversii și rată de conversie per variantă
