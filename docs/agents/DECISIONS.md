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

---

## D-001 · Node.js și Express pentru backend
- **Status:** approved
- **Rule:** Backend-ul aplicației va fi dezvoltat pe platforma Node.js folosind framework-ul Express.
- **Why:** Oferă simplitate în dezvoltare, performanță ridicată și suport nativ pentru stream-uri și conexiuni în timp real (SSE/WebSocket).
- **Evidence:** Decizie agreată cu utilizatorul în interviul de arhitectură din 2026-11-18.
- **Confirmed:** 2026-11-18

## D-002 · Transmitere comenzi în timp real via SSE sau WebSocket
- **Status:** approved
- **Rule:** Transmiterea comenzilor și actualizarea stărilor către Kitchen Display și ecranele meselor se realizează prin Server-Sent Events (SSE) sau WebSocket, fără reîncărcare de pagină (refresh) și fără polling la secundă.
- **Why:** Necesar pentru operativitatea restaurantului, eliminând latența și consumul inutil de resurse prin polling repetat.
- **Evidence:** Cerință tehnică specifică P02 menționată de utilizator la 2026-11-18.
- **Confirmed:** 2026-11-18

## D-004 · Calcul autoritar al prețurilor pe server și test anti-manipulare
- **Status:** approved
- **Rule:** Totalul comenzii se calculează exclusiv pe server din prețurile oficiale din baza de date; clientul trimite doar identificatorii preparatelor și cantitățile/extra-urile. Sistemul va include un test automatizat dedicat ce atestă că orice valoare de preț transmisă de client este ignorată.
- **Why:** Asigură integritatea financiară a plăților și previne fraudarea comenzilor din interfața web.
- **Evidence:** Cerință tehnică specifică P02 menționată de utilizator la 2026-11-18.
- **Confirmed:** 2026-11-18

## D-007 · Generare server-side pentru coduri QR și Note de Plată PDF
- **Status:** approved
- **Rule:** Generarea codurilor QR aferente celor 12 mese și generarea documentului de Notă de Plată se realizează direct pe server în format PDF (`nota_plata_<id>.pdf`, fără elemente fiscale gen Bon Fiscal / CUI / TVA), cu opțiune de printare directă din interfață și descărcare PDF.
- **Why:** La solicitarea cadrului didactic coordonator, sistemul emite și printează Nota de Plată, nu bonul fiscal.
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-11-26 (înlocuiește D-005).
- **Confirmed:** 2026-11-26

## D-009 · Plată cu cardul și numerar exclusiv prin Casier, marcare automată Încasat la generarea Notei de Plată și interfață Kiosk touch
- **Status:** approved
- **Rule:** Plata cu cardul și plata numerar se efectuează exclusiv prin ecranul Casier (`/cashier`), fără auto-încasare online directă din Meniul Digital sau Stadiul Comenzii; din ecranele de client, utilizatorul poate doar plasa comanda și solicita plata cu cardul sau numerar la Casier. În ecranul Casier, generarea Notei de Plată marchează imediat consumația neachitată a mesei ca `încasat` (`status='achitată'`, `payment_status='achitată'`), eliberează masa și emite PDF-ul (`nota_plata_<id>.pdf`) cu mențiunea `STATUS: ÎNCASAT` (fără opțiune de emitere a unei note neachitate). Toate ecranele aplicației sunt optimizate pentru terminale Kiosk touch mari (landscape și portrait, ținte tactile ≥ 56px, layout adaptiv pe ecran lat).
- **Why:** Centralizează toate încasările (inclusiv plata cu cardul) la Casier, elimină ambiguitatea dintre generarea notei și încasare și optimizează operarea pe ecrane tactile mari de tip Kiosk.
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-12-01 (înlocuiește D-008).
- **Confirmed:** 2026-12-01

## D-010 · Autentificare și autorizare pe roluri (RBAC) cu sesiune HttpOnly pe server pentru personal și administrator
- **Status:** approved
- **Rule:** Toate rutele de personal și administrare (`/waiter`, `/kds`, `/cashier`, `/monitor`, `/admin` și endpoint-urile `/api/orders`, `/api/orders/:id/status`, `/api/payments`, `/api/tables?staff=1`, `/api/tables/:n/status`, `/api/admin/*`, `/api/ab/results`) sunt protejate pe server prin autentificare cu parole hash-uite (`scrypt` + salt aleator) și sesiune cookie `HttpOnly` semnată HMAC, cu verificare strictă de rol (`admin` și `staff`, plus roluri granulare `ospatar`, `bucatar`, `casier`): `401` pentru neautentificat și `403` pentru rol insuficient. Accesul Client (`/menu`, `/client-menu.html`, `/order-status.html`, plasarea comenzilor, rezervarea de 10 min și solicitarea plății la Casier) rămâne public fără cont. Credențialele inițiale se configurează prin variabile de mediu sau conturi create din Admin, fără parole hardcodate în Git.
- **Why:** Îndeplinește Cerințele Tehnice Comune privind autentificarea și autorizarea reală pe minim 2 roluri verificate pe server, protejând operațiunile de personal și datele de administrare.
- **Evidence:** Aprobat de utilizator în planul Pasul 2 la 2026-12-01.
- **Confirmed:** 2026-12-01
