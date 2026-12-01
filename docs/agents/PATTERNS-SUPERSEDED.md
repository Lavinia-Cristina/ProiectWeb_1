# Patterns superseded — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> Patterns that no longer apply. **Never obeyed**; read only to explain old code or a
> past choice. Each points to the entry that replaced it. `ledger-lint.py --fix`
> keeps this file in sync: superseded entries move here from `PATTERNS.md`, and
> their index lines move here from its index.
<!-- graffino-agentic:end -->

## Index
- PATTERN-001 · Rutare directă pe roluri fără autentificare blocantă · superseded-by PATTERN-005

---

## PATTERN-001 · Rutare directă pe roluri fără autentificare blocantă
- **Status:** superseded-by PATTERN-005
- **How:** Fiecare ecran funcțional este accesibil direct printr-un URL dedicat (`/menu`, `/order-status`, `/waiter`, `/kds`, `/cashier`, `/admin`, `/monitor`), fără formulare de login cu sesiuni care pot expira în timpul unei demonstrații academice.
- **Example:** Rute statice Express (`app.use('/kds', ...)`), cu selector rapid de masă sau rol direct în interfață.
