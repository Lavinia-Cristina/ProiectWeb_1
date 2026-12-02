# Patterns — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> How we build things here. Copy only `approved` entries. `candidate` = seen once or
> not yet confirmed; agents add these freely. Promotion needs the user's OK.
<!-- graffino-agentic:end -->

## Index
- PATTERN-005 · Acces public fără cont pentru Client și poartă RBAC pe roluri pentru personal și Admin · approved
- PATTERN-002 · Alertă cromatică în două trepte pentru comenzi la bucătărie · candidate
- PATTERN-003 · Flux continuu de preparare în maxim 15 minute cu auto-escaladare pe KDS · candidate

---

## PATTERN-005 · Acces public fără cont pentru Client și poartă RBAC pe roluri pentru personal și Admin
- **Status:** approved
- **How:** Ecranele și API-urile pentru Client (`/menu`, `/client-menu.html`, `/order-status.html`, plasare comandă, solicitare plată la Casier) rămân accesibile direct fără autentificare. Ecranele de personal și administrare (`/waiter`, `/kds`, `/cashier`, `/monitor`, `/admin`) sunt protejate pe server prin `requireRoles(...)` cu cookie `HttpOnly` semnat HMAC (`401`/`403`) și un helper UI comun (`initRoleAuthGate`) care afișează poarta de autentificare până la verificarea rolului.
- **Example:** `app.get('/api/admin/daily-report', requireRoles('admin'), ...)` și `initRoleAuthGate({ allowedRoles: ['admin', 'staff', 'casier'] })`.
- **Confirmed:** 2026-12-01

## PATTERN-002 · Alertă cromatică în două trepte pentru comenzi la bucătărie
- **Status:** candidate
- **How:** Timpul de preparare este cronometrat dinamic din timestamp-ul plasării (`placed_at`); la depășirea a 10 minute tichetul devine galben/portocaliu (atenționare), iar la depășirea a 15 minute devine roșu aprins (critic).
- **Example:** `const isWarning = elapsed >= 10 && elapsed < 15; const isCritical = elapsed >= 15;`

## PATTERN-003 · Flux continuu de preparare în maxim 15 minute cu auto-escaladare pe KDS
- **Status:** candidate
- **How:** Mâncarea se prepară în flux continuu în bucătărie în maximum 15 minute, fără timpi morți sau pauze pasive. Pe ecranul KDS, tichetele sunt ordonate automat prin auto-escaladare: comenzile care depășesc 15 minute (critice) și cele aflate în atenționare (10–15 minute) sunt mutate prioritar la începutul liniei pentru a fi finalizate imediat de bucătar.
- **Example:** `AvailabilityService.prioritizeKdsOrders(orders, currentMinute)`
