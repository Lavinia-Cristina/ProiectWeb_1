# Architecture — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> How this repo is built, generated from the code at backfill and kept current by
> whoever changes the structure. The code wins: when this page is wrong, fix it.
<!-- graffino-agentic:end -->

## Overview
Aplicație web pentru restaurant (**Restaurant Kon Tiki**, 12 mese — **P02**) bazată pe Node.js/Express, SQLite în mod `WAL` cu tranzacții atomice locale (`D-013`), comunicare în timp real prin Server-Sent Events (`D-002`) și autentificare RBAC cu sesiuni `HttpOnly` pe server (`D-010`).

```text
[Client QR / Kiosk Touch]                     [Ospătar / KDS / Casier / Monitor / Admin]
  (acces public fără cont)                      (sesiune HttpOnly RBAC: 401/403 - D-010)
          │                                                       │
          └───────────────► HTTP REST (Express) ◄─────────────────┘
                                    │
         ┌──────────────────────────┼───────────────────────────────────┐
         ▼                          ▼                                   ▼
   [SSE Hub (/api/events)]    [Servicii Domeniu]                 [SQLite WAL DB]
   - order:new / status       - OfferService (D-011)             - tables, ingredients, dishes
   - stock:update             - AvailabilityService (D-012)      - recipe_items (is_removable)
   - table:bill_requested     - AllergenService (dietary_tags)   - orders, order_items, offers
   - payment:done             - QRService & PDFService (D-007)   - stock_reservations, payments
   - reservation:expired                                         - admin_users (scrypt)
```

## Parts
| Part | Path | Responsibility | Talks to |
|---|---|---|---|
| Server Core | `src/server.js` | Rutare Express, SSR `/menu`, middleware RBAC (`requireRoles`), API REST complet, sweeper expirare rezervări | Services / Realtime / DB |
| Database | `src/db/database.js`, `src/db/seed.js` | Schemă SQLite (`WAL`), seed Kon Tiki (12 mese, 21 ingrediente, 100 preparate, 7 extra-uri, 3 oferte), `placeOrderAtomic`, `stock_reservations`, `getDailyReport`, `admin_users` | Services |
| Realtime | `src/realtime/sse.js` | Stream SSE (`/api/events`), heartbeat la 20s și redactare payload când `STAFF_ACCESS_TOKEN` e activ | Server Core / UI |
| Offer Service | `src/services/offerService.js` | Evaluare oferte prioritizate (`Happy Hour` L–V `14:00–17:00` via `active_days` > `2+1` > `Procent categorie`), non-cumulare (`D-011`) | Database / Server Core |
| Availability & Allergen | `src/services/availabilityService.js`, `src/services/allergenService.js` | Calcul disponibilitate standard vs. „fără `<ingredient>`” (`D-012`), prioritizare KDS, 15 grupe alergeni și `dietary_tags` | Database / Server Core |
| Document Services | `src/services/qrService.js`, `src/services/pdfService.js` | Generare QR mese 1–12 și Note de Plată PDF `STATUS: ÎNCASAT` (`D-007`, `D-009`) | Server Core |
| Public / UI Kiosk | `public/*.html`, `public/js/app.js` | Meniu digital SSR/filtre dietă, Stadiu comandă, Ospătar, KDS, Casier card/numerar, Monitor, Admin (inventar, raport zilnic cu defalcare extra-uri, utilizatori, export/reset) cu `initRoleAuthGate` și ținte tactile Kiosk ≥ 56px | Server Core (REST + SSE) |

## Data flow
1. **Meniu & filtre dietă:** Clientul deschide `/menu` (SSR + JSON-LD) sau `GET /api/menu` ➔ Serverul calculează dinamic din stoc `is_available`, `standard_available`, `requires_omit`, `required_omit_ingredients` (`D-012`), `dietary_tags` și statusul ofertelor (`D-011`).
2. **Comandă sau rezervare 10 min:** Clientul (public) sau Ospătarul (autentificat) trimite `POST /api/orders` (cu `confirm: true` sau `confirm: false` pentru rezervare 10 min) ➔ `pay_online: true` este respins (`400`, `D-009`) ➔ Serverul calculează autoritar totalul și reducerile (`D-004`, `D-011`) și execută `BEGIN IMMEDIATE` pe SQLite: scade ingredientele (omițând ingredientele secundare din `omit_ingredients`, `D-012`) și blochează varianta standard dacă un ingredient secundar are stoc 0 (`409`).
3. **KDS & servire:** Comenzile confirmate intră în `plasată` și sunt emise prin SSE (`order:new`) către KDS (escaladate la 10–15 min și ≥15 min, `PATTERN-002`, `PATTERN-003`). Bucătarul (`bucatar`/`staff`/`admin`) trece comanda în `în preparare` / `gata`, iar Ospătarul (`ospatar`/`staff`/`admin`) în `servită` prin `POST /api/orders/:id/status` (`401`/`403` fără rol valid).
4. **Solicitare plată & încasare exclusivă la Casier (`D-009`):** Clientul solicită nota la Casier (`POST /api/tables/:n/request-bill` cu `Card` sau `Numerar`). Casierul (`casier`/`staff`/`admin`) încasează consumația mesei via `POST /api/payments` ➔ marcarea automată `status='achitată'`, `payment_status='încasat'`, eliberarea mesei (`liberă`) și emiterea `nota_plata_<id>.pdf` (`D-007`).
5. **Administrare & raport zilnic (`D-010`):** Administratorul (`admin`) accesează `/api/admin/daily-report` (cu defalcare `top_dishes` exclusiv pe preparate și `top_extras`), `/api/admin/inventory`, `/api/admin/restock`, `/api/admin/users` și `/api/admin/history/export` (JSON/CSV).

## State and storage
| What | Where | Owner | Notes |
|---|---|---|---|
| Mese, Ingrediente, Rețete | `data/restaurant.db` | SQLite (`WAL`) | `tables`, `ingredients`, `dishes`, `recipe_items` (`is_removable`), `dish_extras` |
| Oferte & Rezervări stoc | `data/restaurant.db` | SQLite (`WAL`) | `offers` (`active_days`, `priority`), `stock_reservations` (TTL 10 min, `expires_at`) |
| Comenzi și Plăți | `data/restaurant.db` | SQLite (`WAL`) | `orders` (`applied_offers`, `discount_total`), `order_items` (`omitted_ingredients`), `payments` (`Card`/`Numerar`) |
| Conturi RBAC & Sesiuni | `data/restaurant.db` | SQLite (`WAL`) | `admin_users` (`role`, `scrypt`), `admin_config` (secret HMAC sesiune) |
| Note de Plată PDF | `data/receipts/` | Server Core | Fișiere `nota_plata_<id>.pdf` generate la încasare în Casier |

## Configuration
| Name | Where set | Used by | Notes |
|---|---|---|---|
| `PORT` | `.env` / `docker-compose.yml` | Server Core | Port HTTP (implicit `3000`) |
| `DB_PATH` | `.env` / `docker-compose.yml` | Database | Calea SQLite (implicit `data/restaurant.db`, `/app/data/restaurant.db` în Docker) |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | `.env` / `docker-compose.yml` | Server Core / DB | Credențiale rol `admin` (fără parolă implicită în Git) |
| `STAFF_USERNAME`, `STAFF_PASSWORD` | `.env` / `docker-compose.yml` | Server Core / DB | Credențiale rol `staff` pentru `/waiter`, `/kds`, `/cashier`, `/monitor` |
| `SESSION_SECRET` | `.env` / `docker-compose.yml` | Server Core | Secret semnare cookie `kt_admin_session` (altfel generat în `admin_config`) |
| `BASE_URL` | `.env` / `docker-compose.yml` | QR Service | URL public de bază pentru codurile QR |
| `STAFF_ACCESS_TOKEN` | `.env` / `docker-compose.yml` | Server Core / SSE | Token API opțional (`x-staff-token`) pentru automatizări |

## Build, deploy, runtime
- Runtime: Node.js (>= 18; `node:24-slim` în `Dockerfile`) + volum persistent `./data:/app/data` în `docker-compose.yml`.
- Teste automate: `npm test` (`node --test tests/**/*.test.js` — 7 suite, 60 teste).
- Linter registre agentice: `python3 docs/agents/tools/ledger-lint.py`.

## Boundaries
Boundary rules and API contracts are defined in `docs/agents/CONTRACTS.md` (`C-001`) and `API.md`.
