# Fișă de Predare (`SUBMISSION.md`) — P02: Meniu Digital + Comenzi cu Stoc pe Ingrediente

- **Proiect:** ProiectWeb_1 — Restaurant Kon Tiki (12 mese)
- **Temă:** P02 — Meniu Digital + Comenzi cu Stoc pe Ingrediente
- **Repository:** `Lavinia-Cristina/ProiectWeb_1` (branch `main`)
- **Live URL:** https://meniurestaurant.onrender.com
- **Repo:** https://github.com/Lavinia-Cristina/ProiectWeb_1
- **Conturi de test:** `admin` / `admindemo` · `staff` / `staffdemo`
- **Rulare locală:** `docker compose up` (vezi `README.md`)
- **Comanda de teste:** `npm test`
- **Data actualizării:** 2026-12-01

---

## 1. Rezumat Executiv & Stadiu Sincer

Aplicația acoperă integral fluxul operațional al unui restaurant cu **12 mese** (Client mobil QR/Kiosk, Ospătar, Kitchen Display System, Casier, Monitor sală, Admin), implementând atomicitatatea stocurilor pe SQLite (`WAL`), comunicarea în timp real prin `SSE`, calculul autoritar al prețurilor pe server, sistemul Twist P02 (oferte prioritizate cu non-cumulare, modificatori „fără” și rezervare temporară la 10 minute) și autorizarea RBAC verificată pe server.

| Element evaluat | Status | Observație sinceră |
|---|---|---|
| Specificație P02 & Cerințe Tehnice Comune | **COMPLET** | Verificat prin 8 suite / **61 teste automate** (`pass 61, fail 0, skipped 0`) |
| Twist P02 (Oferte, „Fără” la stoc 0, Rezervare 10m) | **COMPLET** | Verificat unitar și API în `tests/offersAndReservations.test.js` & `tests/p02Completion.test.js` |
| Interviu de domeniu (`INTERVIEW.md`) | **COMPLET (cu notă onestă)** | Restaurant Kon Tiki, Ospătar de tură (anonimizat), ~18 nov 2026; precizat că localul nu are Happy Hour |
| Validare demo live cu proprietarul | **PARTIAL** | Demo-ul live cu proprietarul nu a fost efectuat încă până la termen (consemnat în `INTERVIEW.md`) |
| Deploy producție & Live URL | **ÎN AȘTEPTARE (Pasul 5)** | `Dockerfile` și `docker-compose.yml` pregătite; URL-ul public se va completa după deploy |

---

## 2. Matricea Cerințelor & Dovezi Exacte (Cod + Teste)

### 2.1. Cerințe Funcționale P02
| Cerință | Implementare (Cod) | Dovadă Verificare (Teste) |
|---|---|---|
| Meniu digital accesibil prin QR & SSR Schema.org | `src/server.js` (`/menu`, `/api/menu`, `/api/qr*`), `src/services/qrService.js`, `public/client-menu.html`, `public/qr-tables.html` | `tests/apiIntegration.test.js` (#2, #6, #13) |
| Alergeni (15 grupe CE 2000-13) + filtre combinabile dietă | `src/services/allergenService.js` (`computeDietaryTags`), `src/db/seed.js`, `public/client-menu.html` (`#filter-gluten-free`, `#filter-lactose-free`, `#filter-egg-free`, `#filter-vegetarian`) | `tests/p02Completion.test.js` (#1) |
| Scădere atomică stoc pe ingrediente & anti-manipulare preț | `src/db/database.js` (`placeOrderAtomic` cu `BEGIN IMMEDIATE`), `src/services/availabilityService.js` | `tests/atomicStock.test.js` (#1–#5), `tests/apiIntegration.test.js` (#3) |
| Streaming în timp real (SSE, fără polling) & KDS alertă 10–15 min | `src/realtime/sse.js` (`/api/events`), `src/services/availabilityService.js` (`getKdsAlertStatus`, `prioritizeKdsOrders`), `public/kds.html`, `public/order-status.html`, `public/monitor.html` | `tests/apiIntegration.test.js` (#4, #8), `tests/availabilityService.test.js` (#8, #9) |
| Plată exclusiv la Casier (Card POS / Numerar) & Notă de Plată PDF | `src/server.js` (`POST /api/payments`, `POST /api/payments/online` -> `400`), `src/services/pdfService.js`, `public/cashier.html` | `tests/apiIntegration.test.js` (#5, #9, #10, #12), `tests/securityAndValidation.test.js` (#4, #6, #7) |
| Raport zilnic operațional (`GET /api/admin/daily-report`) | `src/db/database.js` (`getDailyReport`), `src/server.js`, `public/admin.html` (`#daily-report-section`) | `tests/p02Completion.test.js` (#2) |
| Happy Hour cu zile ale săptămânii (`active_days`) | `src/services/offerService.js` (`isDayInActiveDays`), `src/db/database.js` (`offers.active_days`), `src/db/seed.js` (`[1,2,3,4,5]`, `14:00–17:00`) | `tests/p02Completion.test.js` (#3) |
| Optimizare Kiosk touch mare (`D-009`) | `docs/design/DESIGN.md`, `public/*.html` (ținte tactile ≥ 56px, layout adaptiv) | `tests/apiIntegration.test.js` (#12) |

### 2.2. Cerințe Twist P02
| Cerință Twist | Implementare (Cod) | Dovadă Verificare (Teste) |
|---|---|---|
| Conflict & non-cumulare oferte (`Happy Hour` 100 > `2+1` 60 > `Procent categorie` 30) | `src/services/offerService.js`, `src/db/database.js` (`previewOrderPricing`, `placeOrderAtomic`) | `tests/offersAndReservations.test.js` (5 teste conflict & API) |
| Modificator „fără `<ingredient>`” + disponibilitate parțială la stoc 0 (`is_removable=1`) | `src/services/availabilityService.js` (`calculateDishAvailability`), `src/db/database.js` (`standard_available`, `requires_omit`), `public/client-menu.html`, `public/waiter.html` | `tests/offersAndReservations.test.js` (test „fără”), `tests/p02Completion.test.js` (#4) |
| Rezervare temporară ingrediente TTL 10 min (`confirm: false`) | `src/db/database.js` (`stock_reservations`, `confirmOrderReservation`, `cancelOrderReservation`, `expireStaleReservations`), `src/server.js` (sweeper + `/confirm`, `/cancel`) | `tests/offersAndReservations.test.js` (test rezervare 10 min + `410 Gone`) |

### 2.3. Cerințe Tehnice Comune & Securitate
| Cerință | Implementare (Cod) | Dovadă Verificare (Teste) |
|---|---|---|
| RBAC pe minim 2 roluri verificate pe server (`admin`, `staff`, `ospatar`, `bucatar`, `casier`; Client public) | `src/server.js` (`requireRoles`, `kt_admin_session` cookie `HttpOnly` HMAC, `/api/auth/*`, `/api/admin/users`), `src/db/database.js` (`scrypt`), `public/js/app.js` (`initRoleAuthGate`) | `tests/p02Completion.test.js` (#5), `tests/adminAuthAndHistory.test.js` (#1–#4), `tests/securityAndValidation.test.js` (#10) |
| Validare input, mașină de stări, anti-Path Traversal, anti-Host Header Injection, CSV formula safe | `src/server.js`, `src/db/database.js` | `tests/securityAndValidation.test.js` (#1–#11) |
| Experiment A/B (`extras_upsell_v1`) & Export/Reset istoric | `src/db/database.js`, `src/server.js` (`/api/ab/*`, `/api/admin/history/*`), `public/admin.html`, `public/client-menu.html` | `tests/abTesting.test.js` (#1–#5), `tests/adminAuthAndHistory.test.js` (#3) |

---

## 3. Registre Agentice & Documentație de Referință

- **Decizii aprobate (9):** [`docs/agents/DECISIONS.md`](docs/agents/DECISIONS.md) (`D-001`, `D-002`, `D-004`, `D-007`, `D-009`, `D-010`, `D-011`, `D-012`, `D-013`) + decizii înlocuite în [`docs/agents/DECISIONS-SUPERSEDED.md`](docs/agents/DECISIONS-SUPERSEDED.md)
- **Contract API:** [`docs/agents/CONTRACTS.md`](docs/agents/CONTRACTS.md) (`C-001`) și [`API.md`](API.md)
- **Tipare & Arhitectură:** [`docs/agents/PATTERNS.md`](docs/agents/PATTERNS.md), [`docs/agents/ARCHITECTURE.md`](docs/agents/ARCHITECTURE.md)
- **Întrebări & Propuneri Respinse:** [`docs/agents/OPEN-QUESTIONS.md`](docs/agents/OPEN-QUESTIONS.md) (`Q-001`..`Q-009`), [`docs/agents/REJECTED.md`](docs/agents/REJECTED.md)
- **Input uman & Jurnal AI:** [`INTERVIEW.md`](INTERVIEW.md), [`AI_LOG.md`](AI_LOG.md)
- **Meniu complet:** [`MENU.md`](MENU.md)

---

## 4. Rezultate Verificare Pre-Predare

- **`npm test`:** `tests 61, suites 8, pass 61, fail 0, cancelled 0, skipped 0`
- **`python3 docs/agents/tools/ledger-lint.py`:** `✓ ledger ok`
- **CI GitHub Actions:** `.github/workflows/ci.yml` (`node:24`, rulează `npm test` și `ledger-lint.py`)


## Ce nu am terminat și de ce
- Validarea demo-ului live împreună cu proprietarul localului (marcat `PARTIAL`): termenul predării nu a permis o nouă vizită la local după deploy; aplicația este pregătită pe URL-ul live pentru demo.
## Cum verifici twist-ul în 2 minute
1. Deschide `https://meniurestaurant.onrender.com/menu?masa=1` și adaugă în coș 3× *Bere Ursus* (în intervalul L–V 14:00–17:00 se aplică automat Happy Hour `-20%` cu prioritate `100` în loc de `2+1`, fără cumulare; în afara intervalului se aplică `2+1`).
2. În modalul de comandă bifează un modificator „fără” (ex. *fără smântână* la *Ciorbă de burtă*) și alege plasare cu rezervare temporară (`10 min`) sau confirmare directă.
3. Autentifică-te pe `/kds` cu `staff` / `staffdemo` și verifică apariția instantanee prin SSE; pe `/admin` (`admin` / `admindemo`) epuizează un ingredient secundar și observă că preparatul rămâne disponibil exclusiv în varianta „fără”.