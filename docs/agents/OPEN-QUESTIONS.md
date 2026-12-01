# Open questions — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> Unknowns. Work that depends on an open question is out of scope until it is
> answered. Only the user answers; an agent never answers by guessing. An agent may
> write a `Proposed answer` the evidence supports; the question stays
> `investigating` until the user confirms it.
> Answered entries stay, with the answer and date, and usually become a D- or PATTERN-.
<!-- graffino-agentic:end -->

## Index
- Q-001 · Ce stack tehnologic și ce framework web vor fi folosite? · _answered_
- Q-002 · Care este scopul și funcționalitatea principală a aplicației web? · _answered_
- Q-003 · Cine și cum introduce/actualizează rețetele și stocul de ingrediente în sistem? · _answered_
- Q-004 · Care este fluxul exact pentru rezervările de mese? · _answered_
- Q-005 · Cum se realizează imprimarea fiscală dincolo de PDF-ul generat de server? · _answered_
- Q-006 · Care sunt data interviului, numele localului/persoanei intervievate, rolul și acordul acesteia pentru INTERVIEW.md? · _answered_
- Q-007 · Care este regula exactă de Happy Hour / promoții „2+1” și cum funcționează non-cumularea promoțiilor? · _answered_
- Q-008 · Cum sunt tratați modificatorii de tip „fără” (ex. fără smântână, fără ardei) asupra prețului și a scăderii din stoc? · _answered_
- Q-009 · Care este minutul (durata TTL) de expirare pentru rezervarea ingredientelor la comenzile neconfirmate? · _answered_

---

## Q-001 · Ce stack tehnologic și ce framework web vor fi folosite?
- **Status:** answered
- **Blocks:** Development setup, build/test commands, dependencies
- **Who answers:** User
- **Answer:** Node.js (Express, Server-Sent Events sau WebSocket pentru comunicare în timp real, SQLite cu suport tranzacțional ACID, generare server-side pentru coduri QR și PDF bon fiscal). Confirmat de utilizator la 2026-11-18.
- **Recorded as:** D-001

## Q-002 · Care este scopul și funcționalitatea principală a aplicației web?
- **Status:** answered
- **Blocks:** Architecture design and feature implementation
- **Who answers:** User
- **Answer:** P02: Meniu digital + comenzi cu stoc pe ingrediente. Restaurant cu 12 mese, afișare dinamică a disponibilității pe baza ingredientelor, ecran de bucătărie în timp real cu avertizare la 10-15 minute, ecran casier cu total calculat autoritar pe server și bon PDF, plată prin POS fizic sau numerar. Confirmat de utilizator la 2026-11-18.
- **Recorded as:** D-001

## Q-003 · Cine și cum introduce/actualizează rețetele și stocul de ingrediente în sistem?
- **Status:** answered
- **Blocks:** Modul dedicat de administrare stocuri și rețete
- **Who answers:** User / Client
- **Proposed answer:** Un ecran simplificat de administrare / inventar accesibil personalului sau managerului pentru setarea stocului inițial și adăugarea aprovizionării.
- **Answer:** Se implementează un ecran dedicat de tip Admin (`public/admin.html`, DS-kt-admin) pentru gestionarea și actualizarea stocului de ingrediente și a rețetelor de către personal, având la bază un set de date inițial (seed). Confirmat de utilizator la 2026-11-19.
- **Recorded as:** D-001

## Q-004 · Care este fluxul exact pentru rezervările de mese?
- **Status:** answered
- **Blocks:** Modulul de rezervări online sau interfața de rezervare pentru personal
- **Who answers:** User / Client
- **Proposed answer:** Pagină publică simplă unde clientul selectează masa (1-12), data/ora și introduce nume și telefon, blocând masa în sistem.
- **Answer:** Rezervarea se face verbal prin telefon — clientul apelează restaurantul, iar ospătarul marchează masa respectivă ca „rezervată” direct în aplicație și așază un indicator fizic pe masă în restaurant pentru a semnala celorlalți oaspeți că masa este ocupată. Confirmat de utilizator la 2026-11-19.
- **Recorded as:** CONTEXT.md

## Q-005 · Cum se realizează imprimarea fiscală dincolo de PDF-ul generat de server?
- **Status:** answered
- **Blocks:** Integrări hardware specifice pentru case de marcat
- **Who answers:** User / Client
- **Proposed answer:** Generarea PDF-ului standard pe server este suficientă pentru printare directă sau salvare, fără driver hardware nativ.
- **Answer:** Inițial tratată sub D-005 (bon fiscal PDF), cerința a fost actualizată în D-007 (care a înlocuit D-005 la 2026-11-26): la solicitarea cadrului didactic coordonator, sistemul emite și printează **Nota de Plată** în format PDF (`nota_plata_<id>.pdf`, fără elemente fiscale CUI/TVA), fără integrare hardware dedicată. Confirmat de utilizator la 2026-11-19 / actualizat 2026-11-26.
- **Recorded as:** D-007

## Q-006 · Care sunt data interviului, numele localului/persoanei intervievate, rolul și acordul acesteia pentru INTERVIEW.md?
- **Status:** answered
- **Blocks:** Completarea metadatelor oficiale din INTERVIEW.md (cerință P02)
- **Who answers:** User / Client
- **Answer:** Consemnat sincer în `INTERVIEW.md` la 2026-12-01: Local — Restaurant Kon Tiki (12 mese); Interlocutor — Ospătar de tură (anonimizat; în local personalul își schimbă rolurile între ei); Data — ~18 noiembrie 2026 (înainte de implementare). Localul nu are Happy Hour / 2+1 (regula de oferte P02 a fost definită cu cadrul didactic coordonator), iar validarea demo-ului live cu proprietarul este în așteptare.
- **Recorded as:** INTERVIEW.md

## Q-007 · Care este regula exactă de Happy Hour / promoții „2+1” și cum funcționează non-cumularea promoțiilor?
- **Status:** answered
- **Blocks:** Completarea INTERVIEW.md și eventuala logică de promoții P02
- **Who answers:** User / Client
- **Answer:** Prioritate explicită configurată în tabela `offers` (`Happy Hour` 100 > `2+1` 60 > `Procent categorie` 30), cu non-cumulare la nivel de articol (fiecare articol primește cel mult o ofertă, cea cu prioritate maximă). Confirmat de utilizator în planul Twist P02 la 2026-11-26.

## Q-008 · Cum sunt tratați modificatorii de tip „fără” (ex. fără smântână, fără ardei) asupra prețului și a scăderii din stoc?
- **Status:** answered
- **Blocks:** Completarea INTERVIEW.md și regulile de consum ingrediente P02
- **Who answers:** User / Client
- **Answer:** Modificatorul „fără <ingredient>” (permis pentru ingredientele secundare marcate `is_removable=1` în `recipe_items`) nu scade ingredientul omis din stoc, păstrează prețul preparatului neschimbat și este afișat pe tichetul KDS și pe Nota de Plată PDF. Confirmat de utilizator în planul Twist P02 la 2026-11-26.

## Q-009 · Care este minutul (durata TTL) de expirare pentru rezervarea ingredientelor la comenzile neconfirmate?
- **Status:** answered
- **Blocks:** Completarea INTERVIEW.md și politica de expirare rezervare stoc P02
- **Who answers:** User / Client
- **Answer:** Rezervarea temporară pentru comenzi neconfirmate (`status='neconfirmată'`) blochează stocul timp de 10 minute fără a trimite comanda la KDS; la confirmare trece în `plasată`, iar după 10 minute expiră automat (`expirată`) și restaurează stocul cu notificare SSE. Confirmat de utilizator în planul Twist P02 la 2026-11-26.
