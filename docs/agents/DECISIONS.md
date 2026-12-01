# Decisions — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> Constraints the code must obey. Status: `approved` (obey) · `proposed` (do not
> build on it) · `superseded-by <ID>` (kept to explain old code).
> Adding or changing an entry needs the user's OK (AGENTS.md → The gate).
<!-- graffino-agentic:end -->

## Index
- D-001 · Node.js și Express pentru backend
- D-002 · Transmitere comenzi în timp real via SSE sau WebSocket
- D-004 · Calcul autoritar al prețurilor pe server și test anti-manipulare
- D-007 · Generare server-side pentru coduri QR și Note de Plată PDF
- D-009 · Plată cu cardul și numerar exclusiv prin Casier, marcare automată Încasat la generarea Notei de Plată și interfață Kiosk touch
- D-010 · Autentificare și autorizare pe roluri (RBAC) cu sesiune HttpOnly pe server pentru personal și administrator
- D-011 · Motor de oferte cu prioritate explicită, zile active și non-cumulare pe articol
- D-012 · Modificatori „fără <ingredient>”, disponibilitate parțială la stoc 0 și rezervare temporară la 10 min
- D-013 · Persistență embedded SQLite în mod WAL cu volum persistent și tranzacții locale
- D-014 · Blocare plată și solicitare notă înainte de confirmarea KDS („gata”) și cantități independente per Extra

---

## D-001 · Node.js și Express pentru backend
- **Status:** approved
- **Date:** 2026-11-18
- **Rule:** Backend-ul aplicației va fi dezvoltat pe platforma Node.js folosind framework-ul Express.
- **Why:** Oferă simplitate în dezvoltare, performanță ridicată și suport nativ pentru stream-uri și conexiuni în timp real (SSE/WebSocket).
- **Rejected:** Backend Python/FastAPI sau arhitectură separată multi-serviciu (complexitate nejustificată pentru 12 mese).
- **Evidence:** Decizie agreată cu utilizatorul în interviul de arhitectură din 2026-11-18 (`AI_LOG.md`, `package.json`, `src/server.js`).
- **Source:** Interviu tehnic inițial (2026-11-18) & `src/server.js`
- **Confirmed:** 2026-11-18

## D-002 · Transmitere comenzi în timp real via SSE sau WebSocket
- **Status:** approved
- **Date:** 2026-11-18
- **Rule:** Transmiterea comenzilor și actualizarea stărilor către Kitchen Display și ecranele meselor se realizează prin Server-Sent Events (SSE) sau WebSocket, fără reîncărcare de pagină (refresh) și fără polling la secundă.
- **Why:** Necesar pentru operativitatea restaurantului, eliminând latența și consumul inutil de resurse prin polling repetat.
- **Rejected:** Polling HTTP periodic din browser (`setInterval` la secundă) sau reîncărcare manuală a paginii KDS.
- **Evidence:** Cerință tehnică specifică P02 menționată de utilizator la 2026-11-18, implementată în `src/realtime/sse.js` și verificată în `tests/apiIntegration.test.js` (#8).
- **Source:** Cerințe tehnice P02 & `src/realtime/sse.js`
- **Confirmed:** 2026-11-18

## D-004 · Calcul autoritar al prețurilor pe server și test anti-manipulare
- **Status:** approved
- **Date:** 2026-11-18
- **Rule:** Totalul comenzii se calculează exclusiv pe server din prețurile oficiale din baza de date; clientul trimite doar identificatorii preparatelor și cantitățile/extra-urile. Sistemul va include un test automatizat dedicat ce atestă că orice valoare de preț transmisă de client este ignorată.
- **Why:** Asigură integritatea financiară a plăților și previne fraudarea comenzilor din interfața web.
- **Rejected:** Calculul prețului/totalului exclusiv în frontend sau acceptarea unui câmp de total trimis de client.
- **Evidence:** Cerință tehnică specifică P02 menționată de utilizator la 2026-11-18, implementată în `src/db/database.js` și testată în `tests/atomicStock.test.js` (#1) și `tests/offersAndReservations.test.js`.
- **Source:** Cerințe tehnice P02 & `src/db/database.js`
- **Confirmed:** 2026-11-18

## D-007 · Generare server-side pentru coduri QR și Note de Plată PDF
- **Status:** approved
- **Date:** 2026-11-26
- **Rule:** Generarea codurilor QR aferente celor 12 mese și generarea documentului de Notă de Plată se realizează direct pe server în format PDF (`nota_plata_<id>.pdf`, fără elemente fiscale gen Bon Fiscal / CUI / TVA), cu opțiune de printare directă din interfață și descărcare PDF.
- **Why:** La solicitarea cadrului didactic coordonator, sistemul emite și printează Nota de Plată, nu bonul fiscal.
- **Rejected:** Emiterea unui Bon Fiscal cu elemente fiscale (CUI, TVA), API-uri externe QR sau integrări cu drivere hardware de casă de marcat (înlocuiește D-005).
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-11-26; implementat în `src/services/pdfService.js`, `src/services/qrService.js` și testat în `tests/apiIntegration.test.js`.
- **Source:** Îndrumare cadru didactic coordonator (2026-11-26) & `src/services/pdfService.js`
- **Confirmed:** 2026-11-26

## D-009 · Plată cu cardul și numerar exclusiv prin Casier, marcare automată Încasat la generarea Notei de Plată și interfață Kiosk touch
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** Plata cu cardul și plata numerar se efectuează exclusiv prin ecranul Casier (`/cashier`), fără auto-încasare online directă din Meniul Digital sau Stadiul Comenzii; din ecranele de client, utilizatorul poate doar plasa comanda și solicita plata cu cardul sau numerar la Casier. În ecranul Casier, generarea Notei de Plată marchează imediat consumația neachitată a mesei ca `încasat` (`status='achitată'`, `payment_status='achitată'`), eliberează masa și emite PDF-ul (`nota_plata_<id>.pdf`) cu mențiunea `STATUS: ÎNCASAT` (fără opțiune de emitere a unei note neachitate). Toate ecranele aplicației sunt optimizate pentru terminale Kiosk touch mari (landscape și portrait, ținte tactile ≥ 56px, layout adaptiv pe ecran lat).
- **Why:** Centralizează toate încasările (inclusiv plata cu cardul) la Casier, elimină ambiguitatea dintre generarea notei și încasare și optimizează operarea pe ecrane tactile mari de tip Kiosk.
- **Rejected:** Auto-încasarea online cu cardul din meniul client (`pay_online: true` — înlocuiește D-008) și generarea unei Note de Plată PDF înainte de marcarea încasării.
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-12-01; verificat prin `tests/apiIntegration.test.js` (#5, #9, #10, #12) și `tests/securityAndValidation.test.js` (#6).
- **Source:** Decizie utilizator (2026-12-01) & `public/cashier.html`, `src/server.js`
- **Confirmed:** 2026-12-01

## D-010 · Autentificare și autorizare pe roluri (RBAC) cu sesiune HttpOnly pe server pentru personal și administrator
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** Toate rutele de personal și administrare (`/waiter`, `/kds`, `/cashier`, `/monitor`, `/admin` și endpoint-urile `/api/orders`, `/api/orders/:id/status`, `/api/payments`, `/api/tables?staff=1`, `/api/tables/:n/status`, `/api/admin/*`, `/api/ab/results`) sunt protejate pe server prin autentificare cu parole hash-uite (`scrypt` + salt aleator) și sesiune cookie `HttpOnly` semnată HMAC, cu verificare strictă de rol (`admin` și `staff`, plus roluri granulare `ospatar`, `bucatar`, `casier`): `401` pentru neautentificat și `403` pentru rol insuficient. Accesul Client (`/menu`, `/client-menu.html`, `/order-status.html`, plasarea comenzilor, rezervarea de 10 min și solicitarea plății la Casier) rămâne public fără cont. Credențialele inițiale se configurează prin variabile de mediu sau conturi create din Admin, fără parole hardcodate în Git.
- **Why:** Îndeplinește Cerințele Tehnice Comune privind autentificarea și autorizarea reală pe minim 2 roluri verificate pe server, protejând operațiunile de personal și datele de administrare.
- **Rejected:** Accesul deschis neautentificat pe rutele operaționale (PATTERN-001 înlocuit de PATTERN-005), ascunderea doar în UI sau stocarea de parole implicite hardcodate în cod.
- **Evidence:** Aprobat de utilizator în planul Pasul 2 la 2026-12-01; verificat prin `tests/p02Completion.test.js` (#2, #5) și `tests/adminAuthAndHistory.test.js`.
- **Source:** Cerințe Tehnice Comune P02 & `src/server.js`, `src/db/database.js`
- **Confirmed:** 2026-12-01

## D-011 · Motor de oferte cu prioritate explicită, zile active și non-cumulare pe articol
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** Sistemul aplică un motor de oferte prioritizat, cu non-cumulare la nivel de articol: fiecare articol din comandă primește cel mult o singură ofertă eligibilă — cea cu prioritatea numerică maximă (`Happy Hour` = 100 > `2+1` = 60 > `Procent pe categorie` = 30). Oferta `Happy Hour` este evaluată atât după intervalul orar (`14:00–17:00`), cât și după zilele săptămânii configurate în `offers.active_days` (Luni–Vineri, `[1,2,3,4,5]`).
- **Why:** Respectă cerința P02 privind Happy Hour condiționat de zilele săptămânii și Twist-ul P02 privind rezolvarea deterministă a conflictelor între promoții pe server.
- **Rejected:** Cumularea mai multor promoții pe același articol sau aplicarea Happy Hour exclusiv după oră (inclusiv în weekend), fără câmpul `active_days`.
- **Evidence:** Regula de oferte definită la îndrumarea cadrului didactic coordonator (`INTERVIEW.md`, `Q-007`), implementată în `src/services/offerService.js` și verificată în `tests/offersAndReservations.test.js` (#1–#5) și `tests/p02Completion.test.js` (#3).
- **Source:** Twist P02 & cerințe P02; `src/services/offerService.js`, `src/db/seed.js`
- **Confirmed:** 2026-12-01

## D-012 · Modificatori „fără <ingredient>”, disponibilitate parțială la stoc 0 și rezervare temporară la 10 min
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** (1) Modificatorii „fără <ingredient>” sunt permiși exclusiv pentru ingredientele secundare marcate `is_removable = 1` în `recipe_items`; ingredientul omis nu este scăzut din stoc, iar prețul preparatului rămâne nemodificat. Dacă toate ingredientele obligatorii (`is_removable = 0`) sunt în stoc, dar un ingredient secundar are stoc 0, preparatul rămâne comandabil exclusiv în varianta „fără <ingredient>” (`standard_available = false`, `requires_omit = true`), blocând varianta standard pe server și în UI. (2) Comenzile create cu `confirm: false` inițiază o rezervare temporară de stoc în `stock_reservations` cu TTL de 10 minute (`status = 'neconfirmată'`), exclusă din KDS până la confirmare (`POST /api/orders/:id/confirm`), cu restaurare automată a stocului la expirare (`410 Gone`) sau anulare.
- **Why:** Implementează cerințele Twist P02 („burger fără brânză disponibil când varianta standard nu e” și rezervare temporară a ingredientelor 10 min) fără blocarea prematură a vânzărilor sau a bucătăriei.
- **Rejected:** Scăderea/modificarea prețului la omiterea unui ingredient, permiterea omiterii ingredientului principal (`is_removable = 0`) sau blocarea nedefinită a stocului pentru comenzi neconfirmate.
- **Evidence:** Confirmat prin `Q-008`, `Q-009` și planul Pasul 2; implementat în `src/services/availabilityService.js`, `src/db/database.js`, `src/server.js` și verificat în `tests/offersAndReservations.test.js` și `tests/p02Completion.test.js` (#4).
- **Source:** Twist P02; `src/services/availabilityService.js`, `src/db/database.js`, `public/client-menu.html`, `public/waiter.html`
- **Confirmed:** 2026-12-01

## D-013 · Persistență embedded SQLite în mod WAL cu volum persistent și tranzacții locale
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** Persistența datelor (mese, stocuri, rețete, comenzi, rezervări temporare, plăți, oferte, evenimente A/B, conturi utilizatori) folosește modulul nativ `node:sqlite` (`DatabaseSync`) în mod `WAL` (`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000`), cu fișierul stocat pe volum persistent (`DB_PATH`, implicit `./data/restaurant.db` / `/app/data/restaurant.db` în Docker) și tranzacții `BEGIN IMMEDIATE` / `ROLLBACK` pentru scăderea atomică a stocurilor.
- **Why:** Oferă atomicitatate garantată la plasarea concomitentă a comenzilor fără costul operațional al unui server de baze de date separat, fiind ușor de implementat, testat în memorie/`os.tmpdir()` și rulat într-un singur container Docker.
- **Rejected:** Server extern PostgreSQL/MySQL în container suplimentar sau stocare în fișiere JSON fără locking tranzacțional.
- **Evidence:** Implementat în `src/db/database.js`, configurat pentru deploy în `docker-compose.yml` (`./data:/app/data`), verificat împotriva double-booking și stoc negativ în `tests/atomicStock.test.js` și `tests/offersAndReservations.test.js`.
- **Source:** `src/db/database.js`, `docker-compose.yml`, `REJECTED.md`
- **Confirmed:** 2026-12-01

## D-014 · Blocare plată și solicitare notă înainte de confirmarea KDS („gata”) și cantități independente per Extra
- **Status:** approved
- **Date:** 2026-12-01
- **Rule:** (1) Nicio masă nu poate solicita nota de plată la Casier (`POST /api/tables/:table_number/request-bill`) și nu poate fi încasată (`processPayment` / `POST /api/payments`) cât timp are comenzi active neachitate în stare `neconfirmată`, `plasată` sau `în preparare`; toate comenzile neachitate ale mesei trebuie confirmate din KDS ca `gata` (sau `servită`), serverul returnând HTTP `409 Conflict` (`code: "KDS_NOT_READY"`) în caz contrar, iar UI-ul Casier/Client actualizându-se automat prin SSE. (2) Opțiunile Extra pot fi comandate cu cantitate independentă per linie de comandă (`{ id, quantity }`, nemultiplicată cu `item.quantity`), păstrând compatibilitatea pentru vechiul format array de string-uri `['extra_id']` și respingerea ID-urilor duplicate.
- **Why:** Previne încasarea prematură a comenzilor neconfirmate de bucătărie și permite comandarea unui număr diferit de extra-uri față de numărul de porții (ex. 2× preparat + 1× extra).
- **Rejected:** Încasarea înainte de confirmarea KDS „gata” și cuplarea obligatorie a cantității de Extra cu numărul de porții ale preparatului.
- **Evidence:** Aprobat de utilizator în planul din 2026-12-01; implementat în `src/db/database.js`, `src/server.js`, `src/services/offerService.js`, `src/services/pdfService.js`, `public/cashier.html`, `public/client-menu.html`, `public/order-status.html`, `public/waiter.html`; verificat prin `tests/apiIntegration.test.js` (#5, #10, #14), `tests/atomicStock.test.js` (#6) și `tests/securityAndValidation.test.js` (#6, #12).
- **Source:** Cerință operațională utilizator (2026-12-01) & `src/db/database.js`, `src/server.js`
- **Confirmed:** 2026-12-01
