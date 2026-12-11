import { amountInWordsINR, d, round2 } from '@/lib/money';
import type { Bill, PaperSize, ShopSettings } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return [23, 23, 23];
}

async function loadImageAsDataUrl(url: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' | 'WEBP' } | null> {
  try {
    if (url.startsWith('data:image/')) {
      const fmt = url.includes('image/png') ? 'PNG' : url.includes('image/jpeg') ? 'JPEG' : 'WEBP';
      return { dataUrl: url, format: fmt };
    }
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(blob);
    });
    const fmt = blob.type.includes('png') ? 'PNG' : blob.type.includes('jpeg') ? 'JPEG' : 'WEBP';
    return { dataUrl, format: fmt };
  } catch {
    return null;
  }
}

/**
 * Generates an Indian GST Tax Invoice PDF strictly in the browser using lazy-loaded jsPDF.
 * Matches the modern branded receipt design (logo, tagline, dark header, table bar, TOTAL pill, footer).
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
  const estHeight = isThermal ? Math.max(155, 115 + bill.items.length * 9) : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, estHeight],
  });

  const margin = isThermal ? 4 : 14;
  const maxX = widthMm - margin;
  const contentW = widthMm - margin * 2;
  const [r, g, b] = hexToRgb(settings?.brandColor || '#171717');

  const isTaxInvoice = Boolean(settings?.gstin?.trim());
  const showHsn = settings?.showHsnOnInvoice !== false;
  const showGstSplit = settings?.showGstBreakdown !== false;
  const showWords = settings?.showAmountInWords !== false;
  const showLogo = settings?.showLogoOnInvoice !== false;
  const showCustomer = settings?.showCustomerOnInvoice !== false;
  const shopName = settings?.shopName || 'Your Business';
  const footerText = settings?.invoiceFooter?.trim() || 'Thank you! Visit again.';

  const logoImg = showLogo && settings?.logoUrl ? await loadImageAsDataUrl(settings.logoUrl) : null;

  // Dark Branded Header Block
  const headerTop = 0;
  let headerH = isThermal ? 24 : 34;
  if (logoImg || showLogo) headerH += isThermal ? 10 : 14;
  if (settings?.tagline) headerH += isThermal ? 4 : 5;
  if (settings?.address) headerH += isThermal ? 5 : 6;
  if (settings?.gstin || settings?.phone) headerH += isThermal ? 4 : 5;

  doc.setFillColor(r, g, b);
  doc.rect(0, headerTop, widthMm, headerH, 'F');

  let y = isThermal ? 5 : 8;
  if (logoImg) {
    const imgSize = isThermal ? 10 : 14;
    try {
      doc.addImage(logoImg.dataUrl, logoImg.format, widthMm / 2 - imgSize / 2, y, imgSize, imgSize);
      y += imgSize + 2.5;
    } catch {
      y += 2;
    }
  } else if (showLogo) {
    const boxSize = isThermal ? 7 : 10;
    doc.setDrawColor(255, 255, 255);
    doc.roundedRect(widthMm / 2 - boxSize / 2, y, boxSize, boxSize, 1.5, 1.5, 'S');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isThermal ? 7 : 9);
    doc.text(shopName.slice(0, 1).toUpperCase(), widthMm / 2, y + boxSize * 0.68, { align: 'center' });
    y += boxSize + 3;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 11 : 17);
  doc.text(shopName, widthMm / 2, y, { align: 'center', maxWidth: contentW });
  y += isThermal ? 4.5 : 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7 : 9);
  if (settings?.tagline) {
    doc.text(settings.tagline, widthMm / 2, y, { align: 'center', maxWidth: contentW });
    y += isThermal ? 4 : 5;
  }
  if (settings?.address) {
    doc.text(settings.address, widthMm / 2, y, { align: 'center', maxWidth: contentW });
    y += isThermal ? 4.5 : 5.5;
  }
  if (settings?.gstin || settings?.phone) {
    const line = [
      settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
      settings?.phone ? `Ph: ${settings.phone}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    doc.text(line, widthMm / 2, y, { align: 'center', maxWidth: contentW });
  }

  // Body
  doc.setTextColor(15, 23, 42);
  y = headerH + (isThermal ? 5 : 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 8 : 10.5);
  doc.text(isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY', margin, y);
  doc.text(`#${bill.billNumber}`, maxX, y, { align: 'right' });
  y += isThermal ? 4 : 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7 : 9);
  doc.setTextColor(100, 116, 139);
  doc.text(formatDateTime(bill.createdAt), margin, y);
  y += isThermal ? 4 : 5.5;

  doc.setTextColor(15, 23, 42);
  if (showCustomer) {
    doc.text(
      `Customer: ${bill.customerName || 'Walk-in'}${bill.customerMobile ? ` (${bill.customerMobile})` : ''}`,
      margin,
      y
    );
    y += isThermal ? 4.5 : 6;
  }

  // Dark Table Header Bar
  const barH = isThermal ? 5.5 : 7;
  doc.setFillColor(r, g, b);
  doc.rect(margin, y, contentW, barH, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 7 : 9);
  const textY = y + barH * 0.68;
  doc.text('ITEM', margin + 1.5, textY);
  doc.text('QTY', isThermal ? widthMm * 0.62 : 132, textY, { align: 'center' });
  doc.text('AMT', maxX - 1.5, textY, { align: 'right' });
  y += barH + (isThermal ? 4 : 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7.5 : 9.5);

  for (const item of bill.items) {
    const hsnTag = showHsn && item.hsnCode ? ` [HSN:${item.hsnCode}]` : '';
    const rawName = `${item.name}${!isThermal ? hsnTag : ''}`;
    const label = rawName.length > (isThermal ? 22 : 52)
      ? `${rawName.slice(0, isThermal ? 20 : 50)}..`
      : rawName;
    doc.text(label, margin + 1.5, y);
    doc.text(`${item.quantity}`, isThermal ? widthMm * 0.62 : 132, y, { align: 'center' });
    doc.text(`${Number(item.lineTotal).toFixed(2)}`, maxX - 1.5, y, { align: 'right' });
    y += isThermal ? 4.8 : 6.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, maxX, y);
  y += isThermal ? 4.5 : 6.5;

  const addSummaryRow = (label: string, val: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isThermal ? 7.5 : 9.5);
    doc.text(label, margin, y);
    doc.text(val, maxX, y, { align: 'right' });
    y += isThermal ? 4.2 : 5.8;
  };

  addSummaryRow('Subtotal', `Rs.${bill.itemsSubtotal}`);
  const totalDisc = round2(d(bill.itemDiscountTotal).plus(d(bill.billDiscountAmount)));
  if (Number(totalDisc) > 0) {
    addSummaryRow('Discount', `-Rs.${totalDisc}`);
  }
  if (Number(bill.taxTotal) > 0) {
    if (showGstSplit) {
      const taxDec = d(bill.taxTotal);
      const cgst = round2(taxDec.div(2));
      const sgst = round2(taxDec.minus(cgst));
      addSummaryRow('CGST', `Rs.${cgst}`);
      addSummaryRow('SGST', `Rs.${sgst}`);
    } else {
      addSummaryRow('GST', `Rs.${bill.taxTotal}`);
    }
  }

  // Dark Rounded TOTAL Pill
  y += 1.5;
  const pillH = isThermal ? 9 : 12;
  doc.setFillColor(r, g, b);
  doc.roundedRect(margin, y, contentW, pillH, 2.2, 2.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 8 : 11);
  doc.text('TOTAL', margin + 3, y + pillH * 0.64);
  doc.setFontSize(isThermal ? 11 : 15);
  doc.text(`Rs.${bill.grandTotal}`, maxX - 3, y + pillH * 0.67, { align: 'right' });
  y += pillH + (isThermal ? 5 : 7);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7.5 : 9.5);
  doc.text('Payment method', margin, y);
  doc.setFont('helvetica', 'bold');
  doc.text(bill.paymentMethod.toUpperCase(), maxX, y, { align: 'right' });
  y += isThermal ? 4.5 : 6;

  if (Number(bill.changeDue) > 0) {
    addSummaryRow('Change Returned', `Rs.${bill.changeDue}`);
  }
  if (Number(bill.balanceDue) > 0) {
    addSummaryRow('Balance Due', `Rs.${bill.balanceDue}`);
  }
  if (Number(totalDisc) > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isThermal ? 8 : 10);
    doc.text(`You saved Rs.${totalDisc}`, widthMm / 2, y, { align: 'center' });
    y += isThermal ? 4.5 : 6;
  }

  if (!isThermal && showWords) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Amount in Words: ${amountInWordsINR(bill.grandTotal)}`, margin, y, {
      maxWidth: contentW,
    });
    y += 6;
  }

  if (settings?.upiId) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isThermal ? 7 : 8.5);
    doc.text(`Pay via UPI: ${settings.upiId}`, widthMm / 2, y, { align: 'center' });
    y += isThermal ? 4.5 : 6;
  }

  if (!isThermal) {
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`For ${shopName} (Authorized Signatory)`, maxX, y, { align: 'right' });
    y += 6;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, maxX, y);
  y += isThermal ? 4 : 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 6.8 : 8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(footerText, widthMm / 2, y, { align: 'center', maxWidth: contentW });

  doc.save(`${bill.billNumber}-${paperSize}.pdf`);
}
