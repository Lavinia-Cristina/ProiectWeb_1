/**
 * src/services/pdfService.js
 * Serviciu server-side pentru generarea Notei de Plată în format PDF (D-007, D-008).
 * Utilizează pachetul 'pdfkit' pentru emiterea Notei de Plată consolidate (fără elemente fiscale de bon).
 */

const PDFDocument = require('pdfkit');
const fs = require('node:fs');
const path = require('node:path');

// Identificare fonturi TrueType cu suport complet Unicode (diacritice românești: ă, î, â, ș, ț)
const WIN_ARIAL = 'C:/Windows/Fonts/arial.ttf';
const WIN_ARIAL_BOLD = 'C:/Windows/Fonts/arialbd.ttf';
const hasUnicodeFont = fs.existsSync(WIN_ARIAL) && fs.existsSync(WIN_ARIAL_BOLD);

// Fallback normalizare diacritice în cazul în care fontul Unicode nu este disponibil
function sanitizeText(str) {
  if (!str) return '';
  if (hasUnicodeFont) return String(str);
  return String(str)
    .replace(/ă/g, 'a').replace(/Ă/g, 'A')
    .replace(/â/g, 'a').replace(/Â/g, 'A')
    .replace(/î/g, 'i').replace(/Î/g, 'I')
    .replace(/ș/g, 's').replace(/Ș/g, 'S')
    .replace(/ț/g, 't').replace(/Ț/g, 'T');
}

function formatPaymentMethodLabel(method) {
  if (method === 'Card') return 'Card (prin Casier / POS)';
  if (method === 'Online') return 'Card (Casier)';
  return 'Numerar (Casier)';
}

class PDFService {
  /**
   * Generează fișierul PDF pentru Nota de Plată consolidată a unei mese.
   *
   * @param {object} payment
   * @param {string} payment.payment_id
   * @param {number} payment.table_number
   * @param {string} payment.payment_method - 'Card' | 'Numerar' | 'Online'
   * @param {number} payment.total_amount
   * @param {number} payment.paid_at
   * @param {Array<object>} orders - comenzile incluse în nota de plată
   * @param {string} [customReceiptsDir]
   * @returns {Promise<{ filePath: string, fileName: string }>}
   */
  static generateBillPDF(payment, orders = [], customReceiptsDir) {
    return new Promise((resolve, reject) => {
      try {
        const receiptsDir = customReceiptsDir || path.join(__dirname, '../../data/receipts');
        if (!fs.existsSync(receiptsDir)) {
          fs.mkdirSync(receiptsDir, { recursive: true });
        }

        const fileName = `nota_plata_${payment.payment_id}.pdf`;
        const filePath = path.join(receiptsDir, fileName);

        // Document dimensionat stil notă de plată (lățime 80mm ~ 240pt)
        const doc = new PDFDocument({
          size: [240, 650],
          margin: 15
        });

        const fontRegular = hasUnicodeFont ? WIN_ARIAL : 'Helvetica';
        const fontBold = hasUnicodeFont ? WIN_ARIAL_BOLD : 'Helvetica-Bold';

        const writeStream = fs.createWriteStream(filePath);
        doc.pipe(writeStream);

        // Antet Notă de Plată (fără elemente fiscale gen Bon Fiscal / CUI / TVA)
        doc.font(fontBold).fontSize(14).text('RESTAURANT KON TIKI', { align: 'center' });
        doc.font(fontRegular).fontSize(8).text(sanitizeText('Str. Restaurantului nr. 12, Sector 1'), { align: 'center' });
        doc.moveDown(0.5);

        doc.font(fontBold).fontSize(11).text(sanitizeText('*** NOTĂ DE PLATĂ · ÎNCASAT ***'), { align: 'center' });
        doc.moveDown(0.5);

        // Date identificare notă
        const dateStr = new Date(payment.paid_at || Date.now()).toLocaleString('ro-RO');
        const methodLabel = formatPaymentMethodLabel(payment.payment_method);
        doc.font(fontRegular).fontSize(8);
        doc.text(sanitizeText(`ID Notă: ${payment.payment_id}`));
        doc.text(sanitizeText(`Data / Ora: ${dateStr}`));
        doc.text(sanitizeText(`Masă: Masa ${payment.table_number} (12 Mese Local)`));
        doc.text(sanitizeText(`Status: ÎNCASAT`));
        doc.text(sanitizeText(`Metodă Plată: ${methodLabel}${payment.card_last4 ? ` (**** ${payment.card_last4})` : ''}`));
        doc.moveDown(0.5);

        // Linie despărțitoare
        doc.text('----------------------------------------------------');
        doc.font(fontBold).fontSize(8).text(sanitizeText('ARTICOLE CONSUMATE'));
        doc.font(fontRegular).fontSize(8).text('----------------------------------------------------');

        // Articole cumulate din comenzi
        let totalItemsCount = 0;
        for (const ord of orders) {
          if (!ord.items) continue;
          for (const it of ord.items) {
            totalItemsCount += it.quantity;
            const lineTotal = Number(it.item_price).toFixed(2);
            doc.font(fontBold).fontSize(8);
            doc.text(sanitizeText(`${it.quantity}x ${it.dish_name || it.name || it.dish_id}`));
            doc.font(fontRegular).fontSize(8);

            // Modificatori "fără" afișați sub preparat
            if (it.omitted_ingredients && it.omitted_ingredients.length > 0) {
              const omitText = it.omitted_ingredients.map(o => `Fără ${sanitizeText(o.name)}`).join(', ');
              doc.fontSize(7).fillColor('#555555').text(`   ${omitText}`);
              doc.fontSize(8).fillColor('#000000');
            }

            // Extras afișate sub preparat
            if (it.extras && it.extras.length > 0) {
              const extrasText = it.extras.map(e => `+ ${e.quantity ? `${e.quantity}x ` : ''}${sanitizeText(e.name)}`).join(', ');
              doc.fontSize(7).fillColor('#555555').text(`   ${extrasText}`);
              doc.fontSize(8).fillColor('#000000');
            }

            // Ofertă și reducere aplicată pe server
            if (it.applied_offer && Number(it.discount_amount) > 0) {
              doc.fontSize(7).fillColor('#2d6a4f').text(
                sanitizeText(`   Ofertă: ${it.applied_offer.name} (-${Number(it.discount_amount).toFixed(2)} LEI)`)
              );
              doc.fontSize(8).fillColor('#000000');
            }

            doc.text(sanitizeText(`   Valoare: ${lineTotal} LEI`));
            doc.moveDown(0.2);
          }
        }

        if (totalItemsCount === 0) {
          doc.text(sanitizeText(`Consumație masă: ${Number(payment.total_amount).toFixed(2)} LEI`));
        }

        // Linie despărțitoare
        doc.text('----------------------------------------------------');
        doc.moveDown(0.3);

        // Total autoritar server
        const totalVal = Number(payment.total_amount).toFixed(2);
        doc.font(fontBold).fontSize(11).text(sanitizeText(`TOTAL DE PLATĂ: ${totalVal} LEI`), { align: 'right' });
        doc.moveDown(0.5);

        doc.font(fontBold).fontSize(8);
        doc.text(sanitizeText('STATUS NOTĂ: ÎNCASAT'));
        doc.text(sanitizeText(`ACHITAT PRIN: ${methodLabel.toUpperCase()}${payment.card_last4 ? ` (**** ${payment.card_last4})` : ''}`));
        doc.moveDown(0.5);

        doc.font(fontRegular).fontSize(7);
        doc.text(sanitizeText('Notă de plată emisă pentru consumația mesei.'));
        doc.text(sanitizeText('Calculul valoric este autoritar pe server.'));
        doc.moveDown(0.5);

        doc.font(fontBold).fontSize(9).text(sanitizeText('VĂ MULȚUMIM PENTRU VIZITĂ!'), { align: 'center' });
        doc.font(fontRegular).fontSize(8).text(sanitizeText('Vă așteptăm din nou la Restaurant Kon Tiki!'), { align: 'center' });

        doc.end();

        writeStream.on('finish', () => {
          resolve({ filePath, fileName });
        });

        writeStream.on('error', (err) => {
          reject(err);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  // Alias pentru compatibilitate cu apeluri existente
  static generateReceiptPDF(payment, orders = [], customReceiptsDir) {
    return PDFService.generateBillPDF(payment, orders, customReceiptsDir);
  }
}

module.exports = PDFService;
