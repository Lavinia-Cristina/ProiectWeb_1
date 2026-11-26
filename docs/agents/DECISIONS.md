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
- D-008 · Consum cumulativ pe masă cu plată la casier sau online din meniu/QR și Notă de Plată PDF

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

## D-008 · Consum cumulativ pe masă cu plată la casier sau online din meniu/QR și Notă de Plată PDF
- **Status:** approved
- **Rule:** Clientul poate achita online (simulat cu cardul) din Meniul Digital / meniul QR atât la plasarea comenzii, cât și pentru consumația activă neachitată a mesei. Comenzile achitate online la plasare intră în bucătărie cu starea `plasată` și `payment_status='achitată'`, păstrând masa `ocupată` până la servire/eliberare; casierul încasează doar consumația rămasă neachitată pe masă și emite Nota de Plată PDF, iar lista completă a comenzilor și a plăților este gestionată în ecranul Admin.
- **Why:** Permite plata online din meniu și meniul QR fără a elibera prematur masa sau a dubla încasarea la casier, mutând istoricul comenzilor în Admin conform cerințelor din 2026-11-26.
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-11-26 (înlocuiește D-006).
- **Confirmed:** 2026-11-26
