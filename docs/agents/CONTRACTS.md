# Contracts — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> Promises across a boundary. **Provided:** this repo owns the contract; the text
> lives here only. **Consumed:** a link to the provider's entry plus the fields this
> repo relies on. **External:** what we rely on from a third-party service.
> Changing a provided contract is a PROPOSAL (AGENTS.md → The gate) and the plan
> lists the consumers' files too. Status: `approved` · `proposed` · `superseded-by`.
<!-- graffino-agentic:end -->

## Index
- C-001 · HTTP REST API, SSE Realtime Stream și Autentificare Sesiune Kon Tiki · provided

---

## Provided

### C-001 · HTTP REST API, SSE Realtime Stream și Autentificare Sesiune Kon Tiki
- **Status:** approved
- **Interface:** Documentația completă este în [API.md](../../API.md). Acoperă rutele HTML/SSR (`/menu`, `/order-status`, `/waiter`, `/kds`, `/cashier`, `/monitor`, `/admin`, `/qr-tables`), stream-ul SSE (`GET /api/events`), endpoint-urile REST JSON (`/api/tables*`, `/api/menu`, `/api/offers`, `/api/extras`, `/api/allergens`, `/api/orders*`, `/api/payments*`, `/api/qr*`, `/api/auth/*`, `/api/admin/*`, inclusiv raportul zilnic `/api/admin/daily-report` cu `top_dishes` exclusiv pe preparate și `top_extras`), autentificarea cookie `kt_admin_session` (`HttpOnly`, `SameSite=Lax`, semnat HMAC) cu verificări `401`/`403` pe roluri (`admin`, `staff`, `ospatar`, `bucatar`, `casier`), blocajul HTTP `409` (`KDS_NOT_READY`) înainte de confirmarea KDS `gata`, suportul `{ id, quantity }` / `['extra_id']` în `item.extras` și structura uniformă `{ success: boolean, ... }`.
- **Evidence:** Implementat în `src/server.js` și `src/realtime/sse.js`, documentat în [API.md](../../API.md), verificat prin `tests/apiIntegration.test.js`, `tests/p02Completion.test.js`, `tests/adminAuthAndHistory.test.js`, `tests/offersAndReservations.test.js` și `tests/securityAndValidation.test.js`.
- **Source:** `src/server.js`, `src/realtime/sse.js`, [API.md](../../API.md)
- **Consumers:** `public/js/app.js`, `public/client-menu.html`, `public/order-status.html`, `public/waiter.html`, `public/kds.html`, `public/cashier.html`, `public/monitor.html`, `public/admin.html`, `public/qr-tables.html`, `tests/*.test.js`
- **Confirmed:** 2026-12-02

## Consumed

## External
