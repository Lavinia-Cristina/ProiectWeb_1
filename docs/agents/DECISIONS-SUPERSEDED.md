# Decisions superseded — ProiectWeb_1

<!-- graffino-agentic:begin v1 -->
> Decisions that no longer apply. **Never obeyed**; read only to explain old code or a
> past choice. Each points to the entry that replaced it. `ledger-lint.py --fix`
> keeps this file in sync: superseded entries move here from `DECISIONS.md`, and
> their index lines move here from its index.
<!-- graffino-agentic:end -->

## Index
- D-005 · Generare server-side pentru coduri QR și bonuri fiscale PDF · _superseded-by D-007_
- D-006 · Consum cumulativ pe masă și bon fiscal unic la încasare · _superseded-by D-008_

---

## D-005 · Generare server-side pentru coduri QR și bonuri fiscale PDF
- **Status:** superseded-by D-007
- **Rule:** Generarea codurilor QR aferente celor 12 mese și generarea documentelor pentru bonul fiscal se realizează direct pe server în format PDF (utilizând biblioteci Node.js precum qrcode și pdfkit).
- **Why:** Elimină dependențele de servicii externe pentru QR și oferă un format standard descărcabil și tipăribil pentru bonul fiscal.
- **Evidence:** Cerință tehnică specifică P02 menționată de utilizator la 2026-11-18.

## D-006 · Consum cumulativ pe masă și bon fiscal unic la încasare
- **Status:** superseded-by D-008
- **Rule:** Toate articolele comandate succesiv pe o masă activă se cumulează pe masa respectivă; casierul încasează întreaga consumație a mesei pe un singur document bon fiscal PDF la finalul servirii, moment în care masa devine liberă.
- **Why:** Asigură fluxul operațional corect din restaurant unde oaspeții pot comanda suplimentar pe parcursul mesei și achită o singură notă de plată consolidată.
- **Evidence:** Confirmat de utilizator în sesiunea din 2026-11-19 (opțiunea A).
