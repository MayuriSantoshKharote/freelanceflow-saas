const PDFDocument = require('pdfkit');

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

function formatMinorCurrency(amountMinor, currency = 'USD') {
  const numeric = amountMinor / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${currency} ${numeric.toFixed(2)}`;
  }
}

function formatHours(seconds) {
  return (seconds / 3600).toFixed(2);
}

function formatDate(value) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toISOString().slice(0, 10);
}

// Escape all user-entered strings so printable HTML cannot run scripts
function renderInvoiceHtml(invoice, owner) {
  const safeInvoiceNumber = escapeHtml(invoice.invoiceNumber);
  const safeStatus = escapeHtml(invoice.status);
  const safeCurrency = escapeHtml(invoice.currency);
  const safeSellerName = escapeHtml(owner?.name || 'Freelancer');
  const safeSellerEmail = escapeHtml(owner?.email || '');
  const safeClientName = escapeHtml(invoice.client?.name || '');
  const safeClientEmail = escapeHtml(invoice.client?.email || '');
  const safeClientPhone = invoice.client?.phone ? escapeHtml(invoice.client.phone) : '';
  const safeNotes = invoice.notes ? escapeHtml(invoice.notes) : '';
  const safeVoidReason = invoice.voidReason ? escapeHtml(invoice.voidReason) : '';

  const rowsHtml = (invoice.lines || [])
    .map((line) => {
      const desc = escapeHtml(line.description);
      const hours = escapeHtml(formatHours(line.seconds));
      const rate = escapeHtml(formatMinorCurrency(line.rateMinor, invoice.currency));
      const amount = escapeHtml(formatMinorCurrency(line.amountMinor, invoice.currency));
      return `<tr><td>${desc}</td><td>${hours}</td><td>${rate}/hr</td><td>${amount}</td></tr>`;
    })
    .join('\n');

  const subtotalFormatted = escapeHtml(formatMinorCurrency(invoice.totalMinor, invoice.currency));
  const taxFormatted = escapeHtml(formatMinorCurrency(0, invoice.currency));
  const totalFormatted = subtotalFormatted;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Invoice ${safeInvoiceNumber}</title>
  <style>
    body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; padding: 32px; max-width: 840px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { margin: 0 0 4px 0; font-size: 24px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 4px; font-size: 12px; font-weight: 700; background: #f3f4f6; border: 1px solid #d1d5db; }
    .parties { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
    .party h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; margin: 0 0 6px 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
    td, th { text-align: left; border-bottom: 1px solid #e5e7eb; padding: 10px 8px; }
    th { font-size: 12px; text-transform: uppercase; color: #6b7280; }
    .totals { margin-left: auto; width: 320px; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #f3f4f6; }
    .totals-row.grand { font-weight: 700; font-size: 17px; border-top: 2px solid #111827; border-bottom: none; padding-top: 10px; }
    .meta-note { margin-top: 24px; padding: 12px; background: #f9fafb; border-radius: 6px; font-size: 13px; color: #4b5563; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Invoice ${safeInvoiceNumber}</h1>
      <div>Issued: ${escapeHtml(formatDate(invoice.issuedAt))} &middot; Currency: ${safeCurrency}</div>
      ${invoice.paidAt ? `<div>Paid: ${escapeHtml(formatDate(invoice.paidAt))}</div>` : ''}
      ${invoice.voidedAt ? `<div>Voided: ${escapeHtml(formatDate(invoice.voidedAt))}${safeVoidReason ? ` (${safeVoidReason})` : ''}</div>` : ''}
    </div>
    <span class="badge">${safeStatus}</span>
  </header>

  <section class="parties">
    <div class="party">
      <h2>From</h2>
      <div><strong>${safeSellerName}</strong></div>
      <div>${safeSellerEmail}</div>
    </div>
    <div class="party">
      <h2>Bill To</h2>
      <div><strong>${safeClientName}</strong></div>
      <div>${safeClientEmail}</div>
      ${safeClientPhone ? `<div>${safeClientPhone}</div>` : ''}
    </div>
  </section>

  <table>
    <thead>
      <tr>
        <th>Description</th>
        <th>Hours</th>
        <th>Rate</th>
        <th>Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <section class="totals">
    <div class="totals-row"><span>Subtotal</span><span>${subtotalFormatted}</span></div>
    <div class="totals-row"><span>Tax (Demo - Non-Statutory)</span><span>${taxFormatted}</span></div>
    <div class="totals-row grand"><span>Total (${safeCurrency})</span><span>${totalFormatted}</span></div>
  </section>

  ${safeNotes ? `<div class="meta-note"><strong>Notes:</strong> ${safeNotes}</div>` : ''}
  <div class="meta-note">Tax: ${taxFormatted} (Demo - Non-Statutory). Totals are computed from immutable server-issued line snapshots.</div>
</body>
</html>`;
}

function renderInvoicePdfBuffer(invoice, owner) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).font('Helvetica-Bold').text(`Invoice ${invoice.invoiceNumber}`, {
      continued: false,
    });
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#4b5563')
      .text(
        `Status: ${invoice.status}   |   Issued: ${formatDate(invoice.issuedAt)}   |   Currency: ${invoice.currency}`
      );
    if (invoice.paidAt) {
      doc.text(`Paid: ${formatDate(invoice.paidAt)}`);
    }
    if (invoice.voidedAt) {
      doc.text(
        `Voided: ${formatDate(invoice.voidedAt)}${invoice.voidReason ? ` (${invoice.voidReason})` : ''}`
      );
    }

    doc.moveDown(1.2).fillColor('#111827');

    const startY = doc.y;
    doc.fontSize(9).font('Helvetica-Bold').text('FROM', 50, startY);
    doc
      .fontSize(10)
      .font('Helvetica')
      .text(owner?.name || 'Freelancer', 50, startY + 14)
      .text(owner?.email || '', 50, startY + 28);

    doc.fontSize(9).font('Helvetica-Bold').text('BILL TO', 320, startY);
    doc
      .fontSize(10)
      .font('Helvetica')
      .text(invoice.client?.name || '', 320, startY + 14)
      .text(invoice.client?.email || '', 320, startY + 28);
    if (invoice.client?.phone) {
      doc.text(invoice.client.phone, 320, startY + 42);
    }

    doc.y = startY + 70;
    doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#d1d5db').stroke();
    doc.moveDown(0.8);

    const headerY = doc.y;
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#374151');
    doc.text('DESCRIPTION', 50, headerY, { width: 245 });
    doc.text('HOURS', 300, headerY, { width: 65, align: 'right' });
    doc.text('RATE', 375, headerY, { width: 80, align: 'right' });
    doc.text('AMOUNT', 465, headerY, { width: 80, align: 'right' });

    doc.y = headerY + 18;
    doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#e5e7eb').stroke();
    doc.moveDown(0.5);

    doc.fontSize(10).font('Helvetica').fillColor('#111827');
    for (const line of invoice.lines || []) {
      if (doc.y > 720) {
        doc.addPage();
      }
      const rowY = doc.y;
      doc.text(line.description, 50, rowY, { width: 245 });
      const textBottom = doc.y;
      doc.text(formatHours(line.seconds), 300, rowY, { width: 65, align: 'right' });
      doc.text(`${formatMinorCurrency(line.rateMinor, invoice.currency)}/hr`, 375, rowY, {
        width: 80,
        align: 'right',
      });
      doc.text(formatMinorCurrency(line.amountMinor, invoice.currency), 465, rowY, {
        width: 80,
        align: 'right',
      });

      doc.y = Math.max(textBottom, rowY + 16) + 6;
      doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#f3f4f6').stroke();
      doc.moveDown(0.5);
    }

    doc.moveDown(0.8);
    const subtotalText = formatMinorCurrency(invoice.totalMinor, invoice.currency);
    const taxText = formatMinorCurrency(0, invoice.currency);

    doc.fontSize(10).font('Helvetica');
    doc.text(`Subtotal: ${subtotalText}`, 320, doc.y, { width: 225, align: 'right' });
    doc.moveDown(0.3);
    doc.text(`Tax (Demo - Non-Statutory): ${taxText}`, 320, doc.y, {
      width: 225,
      align: 'right',
    });
    doc.moveDown(0.4);
    doc.fontSize(12).font('Helvetica-Bold');
    doc.text(`Total (${invoice.currency}): ${subtotalText}`, 320, doc.y, {
      width: 225,
      align: 'right',
    });

    if (invoice.notes) {
      doc.moveDown(1.5).fontSize(10).font('Helvetica-Bold').text('Notes:', 50);
      doc.font('Helvetica').fillColor('#374151').text(invoice.notes, 50, doc.y, { width: 495 });
    }

    doc.moveDown(1.5);
    doc
      .fontSize(8)
      .font('Helvetica')
      .fillColor('#6b7280')
      .text(
        'Generated by FreelanceFlow. Tax: $0.00 (Demo - Non-Statutory). Invoice lines are immutable snapshots.',
        50,
        doc.y,
        { width: 495 }
      );

    doc.end();
  });
}

module.exports = {
  escapeHtml,
  formatMinorCurrency,
  renderInvoiceHtml,
  renderInvoicePdfBuffer,
};
