import { Store } from 'lucide-react';
import { amountInWordsINR, d, formatINR, round2 } from '@/lib/money';
import type { Bill, PaperSize, ShopSettings } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

interface InvoicePrintViewProps {
  bill: Bill;
  settings: ShopSettings | null;
  paperSize: PaperSize;
}

/**
 * Customer-facing Indian GST Tax Invoice / Bill of Supply for A4, 80mm, and 58mm thermal paper.
 * Supports modern dark-branded layout and classic receipt layout; strictly excludes cost price and profit.
 */
export function InvoicePrintView({ bill, settings, paperSize }: InvoicePrintViewProps) {
  const isA4 = paperSize === 'a4';
  const showHsn = settings?.showHsnOnInvoice !== false;
  const showGstSplit = settings?.showGstBreakdown !== false;
  const showWords = settings?.showAmountInWords !== false;
  const showLogo = settings?.showLogoOnInvoice !== false;
  const showCustomer = settings?.showCustomerOnInvoice !== false;
  const isTaxInvoice = Boolean(settings?.gstin?.trim());
  const isModern = (settings?.invoiceTemplate ?? 'modern') === 'modern';
  const brandColor = settings?.brandColor || '#171717';

  const taxTotalDec = d(bill.taxTotal);
  const cgst = round2(taxTotalDec.div(2));
  const sgst = round2(taxTotalDec.minus(cgst));
  const totalDisc = round2(d(bill.itemDiscountTotal).plus(d(bill.billDiscountAmount)));

  const sheetClass =
    paperSize === '58mm'
      ? 'print-sheet-58mm max-w-[230px] text-[11px]'
      : paperSize === '80mm'
      ? 'print-sheet-80mm max-w-[320px] text-xs'
      : 'print-sheet-a4 max-w-2xl text-sm';

  const footerText = settings?.invoiceFooter?.trim() || 'Thank you! Visit again.';

  return (
    <div
      className={`mx-auto bg-white text-slate-900 border border-slate-300 rounded-lg overflow-hidden shadow-xs ${sheetClass}`}
    >
      {/* Header */}
      {isModern ? (
        <div
          className="px-4 py-4 text-center text-white space-y-1"
          style={{ backgroundColor: brandColor }}
        >
          {showLogo && (
            <div className="flex justify-center mb-1.5">
              {settings?.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={settings.shopName || 'Shop Logo'}
                  className={`object-contain rounded-lg bg-white/10 p-0.5 ${
                    isA4 ? 'h-12 max-w-[140px]' : 'h-10 max-w-[100px]'
                  }`}
                />
              ) : (
                <div className="inline-flex items-center justify-center rounded-lg border border-white/25 bg-white/10 p-2">
                  <Store className={isA4 ? 'h-6 w-6 text-white' : 'h-5 w-5 text-white'} />
                </div>
              )}
            </div>
          )}
          <h3 className={`font-bold leading-tight tracking-tight ${isA4 ? 'text-xl' : 'text-base'}`}>
            {settings?.shopName || 'Your Business'}
          </h3>
          {settings?.tagline && (
            <p className="text-[11px] text-white/85 leading-snug">{settings.tagline}</p>
          )}
          {settings?.address && (
            <p className="text-[11px] text-white/85 leading-snug">{settings.address}</p>
          )}
          {(settings?.gstin || settings?.phone) && (
            <p className="text-[10px] text-white/80 tracking-wide">
              {settings?.gstin ? `GSTIN: ${settings.gstin}` : ''}
              {settings?.gstin && settings?.phone ? ' · ' : ''}
              {settings?.phone ? `Ph: ${settings.phone}` : ''}
            </p>
          )}
        </div>
      ) : (
        <div className="px-4 pt-4 pb-2 text-center border-b border-dashed border-slate-400">
          {showLogo && settings?.logoUrl && (
            <img
              src={settings.logoUrl}
              alt={settings.shopName || 'Shop Logo'}
              className={`mx-auto mb-1 object-contain ${isA4 ? 'h-12 max-w-[140px]' : 'h-9 max-w-[96px]'}`}
            />
          )}
          <h3 className="font-bold text-base leading-tight">{settings?.shopName || 'Your Business'}</h3>
          {settings?.tagline && <p className="text-[11px] text-slate-600">{settings.tagline}</p>}
          {settings?.address && <p className="text-[11px] text-slate-700">{settings.address}</p>}
          <p className="text-[11px] text-slate-700">
            {settings?.phone ? `Ph: ${settings.phone}` : ''}
            {settings?.phone && settings?.gstin ? ' | ' : ''}
            {settings?.gstin ? `GSTIN: ${settings.gstin}` : ''}
          </p>
        </div>
      )}

      {/* Body */}
      <div className="p-4 space-y-3">
        {/* Invoice Meta */}
        <div className="space-y-1">
          <div className="flex items-center justify-between font-bold tracking-wide text-slate-900">
            <span className="uppercase text-[11px]">{isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}</span>
            <span className="tabular-nums text-[12px]">#{bill.billNumber}</span>
          </div>
          <p className="text-[11px] text-slate-500">{formatDateTime(bill.createdAt)}</p>
          {showCustomer && (
            <p className="text-[11px] text-slate-800 pt-0.5">
              Customer:{' '}
              <span className="font-medium">
                {bill.customerName || 'Walk-in'}
                {bill.customerMobile ? ` (${bill.customerMobile})` : ''}
              </span>
            </p>
          )}
        </div>

        {/* Items Table */}
        <table className="w-full border-collapse">
          <thead>
            <tr
              className={
                isModern
                  ? 'text-left text-white text-[10px] uppercase tracking-wider'
                  : 'text-left border-b border-t border-dashed border-slate-400 text-[10px] uppercase'
              }
              style={isModern ? { backgroundColor: brandColor } : undefined}
            >
              <th className="py-1.5 px-2 font-semibold">ITEM</th>
              {isA4 && showHsn && <th className="py-1.5 px-2 font-semibold whitespace-nowrap">HSN</th>}
              <th className="py-1.5 px-2 text-center font-semibold whitespace-nowrap">QTY</th>
              {isA4 && <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">GST%</th>}
              <th className="py-1.5 px-2 text-right font-semibold whitespace-nowrap">AMT</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {bill.items.map((item) => (
              <tr key={item.id}>
                <td className="py-1.5 px-2 align-top">
                  <div className="font-medium text-slate-900">{item.name}</div>
                  {showHsn && item.hsnCode && !isA4 && (
                    <div className="text-[10px] text-slate-500">HSN: {item.hsnCode}</div>
                  )}
                  {item.batchNo && (
                    <div className="text-[10px] text-slate-500">Batch: {item.batchNo}</div>
                  )}
                </td>
                {isA4 && showHsn && (
                  <td className="py-1.5 px-2 align-top text-slate-600 tabular-nums">
                    {item.hsnCode || '-'}
                  </td>
                )}
                <td className="py-1.5 px-2 text-center align-top tabular-nums text-slate-800">
                  {item.quantity}
                </td>
                {isA4 && (
                  <td className="py-1.5 px-2 text-right align-top tabular-nums text-slate-700">
                    {item.taxPercent}%
                  </td>
                )}
                <td className="py-1.5 px-2 text-right align-top font-medium tabular-nums text-slate-900">
                  {Number(item.lineTotal).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Summary */}
        <div className="border-t border-slate-200 pt-2.5 space-y-1.5 text-[12px]">
          <div className="flex justify-between text-slate-700">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatINR(bill.itemsSubtotal)}</span>
          </div>
          {Number(totalDisc) > 0 && (
            <div className="flex justify-between text-slate-700">
              <span>Discount</span>
              <span className="tabular-nums">-{formatINR(totalDisc)}</span>
            </div>
          )}
          {showGstSplit ? (
            Number(bill.taxTotal) > 0 && (
              <>
                <div className="flex justify-between text-slate-700">
                  <span>CGST</span>
                  <span className="tabular-nums">{formatINR(cgst)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>SGST</span>
                  <span className="tabular-nums">{formatINR(sgst)}</span>
                </div>
              </>
            )
          ) : (
            Number(bill.taxTotal) > 0 && (
              <div className="flex justify-between text-slate-700">
                <span>GST ({bill.taxInclusive ? 'Included' : 'Added'})</span>
                <span className="tabular-nums">{formatINR(bill.taxTotal)}</span>
              </div>
            )
          )}
        </div>

        {/* Highlighted Total Pill */}
        {isModern ? (
          <div
            className="rounded-xl px-4 py-3 text-white flex items-center justify-between"
            style={{ backgroundColor: brandColor }}
          >
            <span className="text-xs font-bold tracking-wider uppercase">TOTAL</span>
            <span className={`font-bold tabular-nums ${isA4 ? 'text-xl' : 'text-lg'}`}>
              {formatINR(bill.grandTotal)}
            </span>
          </div>
        ) : (
          <div className="flex justify-between font-bold text-sm border-t border-dashed border-slate-400 pt-1.5">
            <span>GRAND TOTAL</span>
            <span className="tabular-nums">{formatINR(bill.grandTotal)}</span>
          </div>
        )}

        {/* Payment Method & Savings */}
        <div className="space-y-1.5 text-[12px]">
          <div className="flex items-center justify-between text-slate-700">
            <span>Payment method</span>
            <span className="font-bold uppercase text-slate-900">{bill.paymentMethod}</span>
          </div>
          {Number(bill.changeDue) > 0 && (
            <div className="flex justify-between text-[11px] text-slate-700">
              <span>Change Returned</span>
              <span className="tabular-nums">{formatINR(bill.changeDue)}</span>
            </div>
          )}
          {Number(bill.balanceDue) > 0 && (
            <div className="flex justify-between text-[11px] font-semibold text-slate-900">
              <span>Balance Due (Credit)</span>
              <span className="tabular-nums">{formatINR(bill.balanceDue)}</span>
            </div>
          )}
          {Number(totalDisc) > 0 && (
            <p className="text-center font-bold text-slate-900 pt-1">
              You saved {formatINR(totalDisc)}
            </p>
          )}
        </div>

        {isA4 && showWords && (
          <div className="pt-1.5 border-t border-slate-200 text-[11px] text-slate-700">
            <strong>Amount in Words:</strong> {amountInWordsINR(bill.grandTotal)}
          </div>
        )}

        {settings?.upiId && (
          <div className="rounded border border-dashed border-slate-300 px-2 py-1 text-center text-[11px] text-slate-800">
            <strong>Pay via UPI:</strong> {settings.upiId}
          </div>
        )}

        {isA4 && (
          <div className="pt-4 flex justify-end text-[11px] text-slate-700">
            <div className="text-right">
              <p className="font-semibold">For {settings?.shopName || 'Your Business'}</p>
              <p className="mt-5 border-t border-slate-400 pt-1">Authorized Signatory</p>
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 pt-2.5 text-center text-[11px] text-slate-600">
          {footerText}
        </div>
      </div>
    </div>
  );
}
