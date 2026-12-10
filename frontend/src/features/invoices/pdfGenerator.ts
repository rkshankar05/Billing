import { amountInWordsINR, d, round2 } from '@/lib/money';
import type { Bill, PaperSize, ShopSettings } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

/**
 * Generates an Indian GST Tax Invoice PDF strictly in the browser using lazy-loaded jsPDF.
 * Never uploads the PDF and never includes cost or profit fields.
 */
export async function downloadBillPdf(
  bill: Bill,
  settings: ShopSettings | null,
  paperSize: PaperSize = 'a4'
) {
  const { jsPDF } = await import('jspdf');
  const isThermal = paperSize === '58mm' || paperSize === '80mm';
  const widthMm = paperSize === '58mm' ? 58 : paperSize === '80mm' ? 80 : 210;
  const estHeight = isThermal ? Math.max(135, 95 + bill.items.length * 11) : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, estHeight],
  });

  const margin = isThermal ? 4 : 14;
  const maxX = widthMm - margin;
  let y = isThermal ? 7 : 14;

  const isTaxInvoice = Boolean(settings?.gstin?.trim());
  const showHsn = settings?.showHsnOnInvoice !== false;
  const showGstSplit = settings?.showGstBreakdown !== false;
  const showWords = settings?.showAmountInWords !== false;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 7.5 : 10);
  doc.text(isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY', widthMm / 2, y, { align: 'center' });
  y += isThermal ? 4 : 6;

  const shopName = settings?.shopName || 'Retail Shop';
  doc.setFontSize(isThermal ? 10 : 16);
  doc.text(shopName, widthMm / 2, y, { align: 'center' });
  y += isThermal ? 4 : 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7 : 9);
  if (settings?.address) {
    doc.text(settings.address, widthMm / 2, y, { align: 'center', maxWidth: widthMm - margin * 2 });
    y += isThermal ? 4 : 5;
  }
  if (settings?.phone || settings?.gstin) {
    const line = [
      settings?.phone ? `Ph: ${settings.phone}` : '',
      settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    doc.text(line, widthMm / 2, y, { align: 'center' });
    y += isThermal ? 4 : 6;
  }

  doc.line(margin, y, maxX, y);
  y += isThermal ? 4 : 6;

  doc.setFontSize(isThermal ? 7.5 : 10);
  doc.text(`Bill: ${bill.billNumber}`, margin, y);
  doc.text(formatDateTime(bill.createdAt), maxX, y, { align: 'right' });
  y += isThermal ? 4 : 5;

  if (bill.customerName || bill.customerMobile) {
    doc.text(
      `Customer: ${bill.customerName || 'Walk-in'} ${bill.customerMobile ? `(${bill.customerMobile})` : ''}`,
      margin,
      y
    );
    y += isThermal ? 4 : 5;
  }

  doc.text(`Payment: ${bill.paymentMethod.toUpperCase()}`, margin, y);
  y += isThermal ? 4 : 6;
  doc.line(margin, y, maxX, y);
  y += isThermal ? 4 : 6;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 7 : 9.5);
  doc.text('Item', margin, y);
  doc.text('Qty', isThermal ? widthMm * 0.56 : 120, y, { align: 'right' });
  doc.text('Total', maxX, y, { align: 'right' });
  y += isThermal ? 3.5 : 5;
  doc.setFont('helvetica', 'normal');

  for (const item of bill.items) {
    const hsnTag = showHsn && item.hsnCode ? ` [HSN:${item.hsnCode}]` : '';
    const rawName = `${item.name}${!isThermal ? hsnTag : ''}`;
    const label = rawName.length > (isThermal ? 20 : 48)
      ? `${rawName.slice(0, isThermal ? 18 : 46)}..`
      : rawName;
    doc.text(label, margin, y);
    doc.text(`${item.quantity}`, isThermal ? widthMm * 0.56 : 120, y, { align: 'right' });
    doc.text(`Rs.${item.lineTotal}`, maxX, y, { align: 'right' });
    y += isThermal ? 4.5 : 6;
  }

  doc.line(margin, y, maxX, y);
  y += isThermal ? 4 : 6;

  const addSummaryRow = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? (isThermal ? 9 : 12) : (isThermal ? 7.5 : 9.5));
    doc.text(label, margin, y);
    doc.text(`Rs.${val}`, maxX, y, { align: 'right' });
    y += isThermal ? 4.5 : 6;
  };

  addSummaryRow('Subtotal', bill.itemsSubtotal);
  const totalDisc = round2(d(bill.itemDiscountTotal).plus(d(bill.billDiscountAmount)));
  if (Number(totalDisc) > 0) {
    addSummaryRow('Discount', `-${totalDisc}`);
  }
  addSummaryRow('Taxable Value', bill.taxableTotal);
  if (Number(bill.taxTotal) > 0) {
    if (showGstSplit) {
      const taxDec = d(bill.taxTotal);
      const cgst = round2(taxDec.div(2));
      const sgst = round2(taxDec.minus(cgst));
      addSummaryRow('CGST', cgst);
      addSummaryRow('SGST', sgst);
    } else {
      addSummaryRow('Tax (GST)', bill.taxTotal);
    }
  }
  addSummaryRow('GRAND TOTAL', bill.grandTotal, true);

  if (Number(bill.changeDue) > 0) {
    addSummaryRow('Change Returned', bill.changeDue);
  }
  if (Number(bill.balanceDue) > 0) {
    addSummaryRow('Balance Due', bill.balanceDue);
  }

  if (!isThermal && showWords) {
    y += 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Amount in Words: ${amountInWordsINR(bill.grandTotal)}`, margin, y, {
      maxWidth: widthMm - margin * 2,
    });
    y += 6;
  }

  if (settings?.upiId) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isThermal ? 7 : 8.5);
    doc.text(`Pay via UPI: ${settings.upiId}`, widthMm / 2, y, { align: 'center' });
    y += isThermal ? 4 : 6;
  }

  if (!isThermal) {
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`For ${shopName} (Authorized Signatory)`, maxX, y, { align: 'right' });
    y += 6;
  }

  if (settings?.invoiceFooter) {
    y += 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isThermal ? 6.5 : 8.5);
    doc.text(settings.invoiceFooter, widthMm / 2, y, {
      align: 'center',
      maxWidth: widthMm - margin * 2,
    });
  }

  doc.save(`${bill.billNumber}-${paperSize}.pdf`);
}
