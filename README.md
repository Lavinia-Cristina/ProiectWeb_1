# P02: Meniu Digital + Comenzi cu Stoc pe Ingrediente — Restaurant Kon Tiki

Aplicație web completă pentru **Restaurant Kon Tiki** (**12 mese**), optimizată pentru telefon mobil și **terminale Kiosk touch mari** (`D-009`), cu transmitere în timp real către bucătărie (`SSE`), gestiune atomică a stocului pe ingrediente în SQLite (`WAL`), motor de oferte prioritizat (`D-011`), modificatori „fără” cu rezervare temporară la 10 minute (`D-012`) și autentificare RBAC verificată pe server (`D-010`).

---

## 1. Arhitectură & Flux de Date

```text
+-----------------------------------+          +------------------------------------+
| Client (Mobil QR / Kiosk Touch)   |          | Personal & Admin (Cookie HttpOnly) |
| /menu, /order-status              |          | /waiter, /kds, /cashier,           |
| (acces public fără cont)          |          | /monitor, /admin                   |
+-----------------+-----------------+          +------------------+-----------------+
                  |                                               |
                  +-------------------+   +-----------------------+
                                      |   |
                                      v   v  HTTP REST + RBAC (401/403)
                             +--------+---+--------+
                             | Express Server      |
                             | (src/server.js)     |
                             +--+---+---+---+---+--+
                                |   |   |   |   |
         +----------------------+   |   |   |   +--------------------+
         | SSE (/api/events)        |   |   |                        |
         v                          v   |   v                        v
+--------+---------+   +------------+---+--+--------+    +-----------+-----------+
| sseHub           |   | Servicii Domeniu           |    | SQLite (node:sqlite)  |
| - order:new      |   | - OfferService (D-011)     |    | WAL + BEGIN IMMEDIATE |
| - order:status   |   | - AvailabilityService(D-12)|    | - tables, dishes      |
| - stock:update   |   | - AllergenService          |    | - ingredients, offers |
| - payment:done   |   | - QRService / PDFService   |    | - stock_reservations  |
| - bill_requested |   |   (nota_plata_<id>.pdf)    |    | - orders, payments    |
+------------------+   +----------------------------+    | - admin_users         |
                                                         +-----------------------+
```

---

## 2. Funcționalități & Reguli P02 Implementate

- **Meniu Digital SSR + Schema.org + Filtre Dietă (`GET /menu`, `/api/menu`):**
  - **100 preparate**, **14 categorii**, **21 ingrediente** în stoc (`cupă`, `bucată`, `porție`, `coșuleț`), **7 opțiuni extra** și **15 grupe oficiale de alergeni** (CE 2000-13 / H.G. 751/2008), catalogate în [`MENU.md`](MENU.md).
  - Filtre rapide combinabile cu căutarea text și categoriile: *Fără gluten*, *Fără lactoză*, *Fără ouă*, *Vegetarian / Post* (`dietary_tags`).
- **Disponibilitate dinamică & Twist „fără `<ingredient>`” (`D-012`):**
  - Dacă un ingredient obligatoriu (`is_removable = 0`) lipsește din stoc, preparatul devine indisponibil.
  - Dacă toate ingredientele obligatorii sunt în stoc, dar un ingredient secundar (`is_removable = 1`, ex. *smântână*, *brânză*) ajunge la stoc `0`, preparatul rămâne comandabil **exclusiv** în varianta „fără `<ingredient>`” (`standard_available: false`, `requires_omit: true`), blocând varianta standard atât pe server, cât și în UI (`client-menu.html`, `waiter.html`).
- **Rezervare temporară de stoc la 10 minute (`D-012`):**
  - Comenzile trimise cu `confirm: false` inițiază o rezervare temporară (`status = 'neconfirmată'`, tabel `stock_reservations`), blocând ingredientele timp de 10 minute fără a polua KDS-ul; confirmarea (`/confirm`) le trimite în bucătărie, iar neconfirmarea după TTL expiră automat (`410 Gone`) și restaurează stocul via SSE.
- **Motor de oferte prioritizat cu zile active & non-cumulare (`D-011`):**
  - Fiecare articol primește cel mult o ofertă — cea cu prioritate maximă: `Happy Hour` (`priority: 100`, **Luni–Vineri `[1,2,3,4,5]` între `14:00–17:00`**) > `2+1` (`priority: 60`) > `Procent pe categorie` (`priority: 30`).
- **Prețuri autoritare pe server & atomicitatate (`D-004`, `D-013`):**
  - Orice `client_supplied_price` este ignorat; scăderea stocului se face în tranzacție `BEGIN IMMEDIATE` pe SQLite `WAL`.
- **Kitchen Display System & Monitor (`D-002`, `PATTERN-002`, `PATTERN-003`):**
  - Sincronizare instantanee via SSE (`/api/events`), fără polling; auto-escaladare vizuală la `10–15 min` (atenționare) și `>= 15 min` (critic).
- **Încasare exclusivă la Casier & Notă de Plată PDF (`D-007`, `D-009`):**
  - Plata cu cardul (`POS Fizic`) și numerarul se încasează exclusiv prin `/cashier` (`POST /api/payments`), nu din meniul client (`/api/payments/online` și `pay_online: true` sunt respinse cu `400`).
  - Generarea Notei de Plată marchează automat consumația ca `încasat`, eliberează masa și generează `nota_plata_<id>.pdf` (`STATUS: ÎNCASAT`, fără elemente fiscale CUI/TVA).
- **Raport zilnic, Inventar & Export/Reset (`public/admin.html`):**
  - `GET /api/admin/daily-report?date=YYYY-MM-DD`: total vânzări (LEI), nr. comenzi, defalcare Card/Numerar, top 10 preparate comandate (`top_dishes`, exclusiv valoarea preparatelor fără extra-uri), extra-uri comandate agregate (`top_extras`: cantitate și valoare) și ingrediente sub pragul minim (`current_stock <= min_threshold`).
  - Export istoric CSV/JSON (`comenzi` și `plăți`) cu reset operațional controlat.

---

## 3. Roluri RBAC & Securitate (`D-010`)

| Rol / Nivel | Ecrane & Rute Permise | Verificare Server |
|---|---|---|
| **Public (Client la masă)** | `/menu`, `/client-menu.html`, `/order-status.html`, `/api/menu`, `POST /api/orders`, `/api/orders/table/:n`, `/api/tables/:n/request-bill` | Fără cont sau parolă |
| **`ospatar`** | `/waiter`, `/monitor`, `GET /api/orders`, `POST /api/tables/:n/status`, `POST /api/orders/:id/status` (doar `'servită'`) | Cookie `kt_admin_session` (`401`/`403`) |
| **`bucatar`** | `/kds`, `/monitor`, `GET /api/orders`, `POST /api/orders/:id/status` (doar `'în preparare'` / `'gata'`) | Cookie `kt_admin_session` (`401`/`403`) |
| **`casier`** | `/cashier`, `/monitor`, `GET /api/orders`, `POST /api/payments`, `GET /api/payments` | Cookie `kt_admin_session` (`401`/`403`) |
| **`staff`** | Toate ecranele operaționale (`/waiter`, `/kds`, `/cashier`, `/monitor`) | Cookie `kt_admin_session` (`401`/`403`) |
| **`admin`** | Acces complet, inclusiv `/admin`, `/api/admin/daily-report`, `/api/admin/users`, `/api/admin/inventory`, `/api/admin/restock`, `/api/admin/history/*` | Cookie `kt_admin_session` (`401`/`403`) |

---

## 4. Variabile de Mediu (`.env.example` & `docker-compose.yml`)

Copiază [`.env.example`](.env.example) în `.env` (nu comite niciodată `.env` în Git!):

| Variabilă | Implicit | Descriere |
|---|---|---|
| `PORT` | `3000` | Portul HTTP al serverului Express |
| `DB_PATH` | `data/restaurant.db` | Calea către baza de date SQLite (`/app/data/restaurant.db` în Docker) |
| `ADMIN_USERNAME` | `admin` | Numele utilizatorului inițial cu rol `admin` |
| `ADMIN_PASSWORD` | *(gol — obligatoriu setat local/deploy)* | Parola rolului `admin` |
| `STAFF_USERNAME` | `staff` | Numele contului operațional cu rol `staff` |
| `STAFF_PASSWORD` | *(gol — setat local/deploy)* | Parola contului operațional `staff` (conturi granulare se pot crea și din `/admin`) |
| `SESSION_SECRET` | *(generat automat în SQLite)* | Secret HMAC pentru semnarea cookie-urilor `kt_admin_session` |
| `BASE_URL` | *(auto din `Host` local permis)* | URL-ul public folosit în codurile QR (ex. `https://exemplu.ro`) |
| `STAFF_ACCESS_TOKEN` | *(opțional)* | Token suplimentar `x-staff-token` pentru automatizări API/SSE |

---

## 5. Rulare Locală & Cu Docker

### Pornire rapidă cu Docker Compose
```bash
cp .env.example .env
# Setează ADMIN_PASSWORD și STAFF_PASSWORD în .env
docker compose up -d --build
```
Containerul expune portul `3000` (`${PORT:-3000}:3000`), persistă baza de date SQLite și PDF-urile în `./data:/app/data` și include `HEALTHCHECK` pe `/api/tables`.

### Pornire locală (Node.js >= 18; testat pe Node 24 cu `node:sqlite`)
```bash
npm install
cp .env.example .env          # completează ADMIN_PASSWORD și STAFF_PASSWORD
npm run seed                  # populează baza SQLite Kon Tiki (12 mese, 100 preparate)
npm start                     # pornește serverul pe http://localhost:3000
```

### Verificări automate
```bash
npm test                                    # rulează toate cele 7 suite (60 teste)
python3 docs/agents/tools/ledger-lint.py    # verifică integritatea registrelor (✓ ledger ok)
```

---

## 6. Documentație & Registre

- [`API.md`](API.md) — Specificația completă a endpoint-urilor REST, RBAC și a stream-ului SSE (`C-001`)
- [`MENU.md`](MENU.md) — Inventarul celor 100 de preparate, 21 ingrediente, 7 extra-uri și 15 grupe de alergeni
- [`INTERVIEW.md`](INTERVIEW.md) — Consemnarea interviului de domeniu (Restaurant Kon Tiki, date reale și note sincere)
- [`AI_LOG.md`](AI_LOG.md) — Jurnalul complet al sesiunilor și interacțiunilor AI
- [`SUBMISSION.md`](SUBMISSION.md) — Fișa finală de predare și matricea dovezilor P02
- [`docs/agents/`](docs/agents/DECISIONS.md) — Registrele de decizii (`DECISIONS.md`), tipare (`PATTERNS.md`), contracte (`CONTRACTS.md`), întrebări (`OPEN-QUESTIONS.md`) și arhitectură (`ARCHITECTURE.md`)

---

## 7. Starea Curentă a Proiectului

- **Live URL:** https://meniurestaurant.onrender.com (deploy Docker pe Render)
- **Finalizat și verificat automat:** Toate cele 5 cerințe funcționale P02 + Twist P02 + Cerințe Tehnice Comune (filtre alergeni/dietă, raport zilnic cu defalcare preparate vs. extra-uri, Happy Hour L–V `14:00–17:00`, disponibilitate „fără `<ingredient>`” la stoc 0, rezervare 10 min, RBAC `401`/`403` pe server, blocare plată înainte de confirmarea KDS `gata` cu `409`, cantități independente per Extra, Casier exclusiv Card/Numerar + PDF, Kiosk touch, Docker + CI GitHub Actions cu **60/60 teste trecute**).
- **Parțial / În așteptare:** Validarea demo-ului live împreună cu proprietarul localului (neefectuată până la termen, consemnată sincer în [`INTERVIEW.md`](INTERVIEW.md)).
