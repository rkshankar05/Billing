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
 * Strictly excludes cost price and profit.
 */
export function InvoicePrintView({ bill, settings, paperSize }: InvoicePrintViewProps) {
  const isA4 = paperSize === 'a4';
  const showHsn = settings?.showHsnOnInvoice !== false;
  const showGstSplit = settings?.showGstBreakdown !== false;
  const showWords = settings?.showAmountInWords !== false;
  const isTaxInvoice = Boolean(settings?.gstin?.trim());

  const taxTotalDec = d(bill.taxTotal);
  const cgst = round2(taxTotalDec.div(2));
  const sgst = round2(taxTotalDec.minus(cgst));
  const totalDisc = round2(d(bill.itemDiscountTotal).plus(d(bill.billDiscountAmount)));

  const sheetClass =
    paperSize === '58mm'
      ? 'print-sheet-58mm max-w-[230px] text-[11px]'
      : paperSize === '80mm'
      ? 'print-sheet-80mm max-w-[310px] text-xs'
      : 'print-sheet-a4 max-w-2xl text-sm';

  return (
    <div
      className={`mx-auto bg-white text-black border border-slate-300 rounded-lg p-4 shadow-xs ${sheetClass}`}
    >
      <div className="flex items-center justify-between border-b border-slate-300 pb-1 mb-2 text-[10px] font-bold tracking-wider uppercase text-slate-700">
        <span>{isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}</span>
        {isA4 && <span className="font-normal">Original for Recipient</span>}
      </div>

      <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
        {settings?.logoUrl && (
          <img
            src={settings.logoUrl}
            alt={settings.shopName || 'Shop Logo'}
            className={`mx-auto mb-1 object-contain ${isA4 ? 'h-12 max-w-[140px]' : 'h-9 max-w-[96px]'}`}
          />
        )}
        <h3 className="font-bold text-base leading-tight">
          {settings?.shopName || 'Retail Store'}
        </h3>
        {settings?.address && <p className="text-[11px] text-slate-700">{settings.address}</p>}
        <p className="text-[11px] text-slate-700">
          {settings?.phone ? `Ph: ${settings.phone}` : ''}
          {settings?.phone && settings?.gstin ? ' | ' : ''}
          {settings?.gstin ? `GSTIN: ${settings.gstin}` : ''}
        </p>
      </div>

      <div className="flex justify-between text-[11px] mb-2">
        <div>
          <p>
            <strong>Invoice:</strong> {bill.billNumber}
          </p>
          <p>
            <strong>Pay:</strong> {bill.paymentMethod.toUpperCase()}
          </p>
        </div>
        <div className="text-right">
          <p>{formatDateTime(bill.createdAt)}</p>
          {bill.customerName && (
            <p>
              {bill.customerName} {bill.customerMobile ? `(${bill.customerMobile})` : ''}
            </p>
          )}
        </div>
      </div>

      <table className="w-full border-t border-b border-dashed border-slate-400 my-2">
        <thead>
          <tr className="text-left border-b border-slate-300">
            <th className="py-1 pr-2">Item</th>
            {isA4 && showHsn && <th className="py-1 px-2 whitespace-nowrap">HSN</th>}
            <th className="py-1 pl-2 text-right whitespace-nowrap">Qty</th>
            <th className="py-1 pl-2 text-right whitespace-nowrap">Rate</th>
            {isA4 && <th className="py-1 pl-2 text-right whitespace-nowrap">GST%</th>}
            <th className="py-1 pl-2 text-right whitespace-nowrap">Amt</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((item) => (
            <tr key={item.id} className="border-b border-slate-100">
              <td className="py-1 pr-2">
                <div>{item.name}</div>
                {!isA4 && showHsn && item.hsnCode && (
                  <div className="text-[10px] text-slate-600">HSN: {item.hsnCode}</div>
                )}
                {item.batchNo && (
                  <div className="text-[10px] text-slate-600">Batch: {item.batchNo}</div>
                )}
              </td>
              {isA4 && showHsn && (
                <td className="py-1 px-2 text-xs text-slate-600 whitespace-nowrap">
                  {item.hsnCode || '—'}
                </td>
              )}
              <td className="py-1 pl-2 text-right tabular-nums whitespace-nowrap">{item.quantity}</td>
              <td className="py-1 pl-2 text-right tabular-nums whitespace-nowrap">{item.unitPrice}</td>
              {isA4 && (
                <td className="py-1 pl-2 text-right tabular-nums whitespace-nowrap">
                  {item.taxPercent}%
                </td>
              )}
              <td className="py-1 pl-2 text-right tabular-nums font-medium whitespace-nowrap">
                {item.lineTotal}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="space-y-0.5 text-right tabular-nums">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatINR(bill.itemsSubtotal)}</span>
        </div>
        {Number(totalDisc) > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{formatINR(totalDisc)}</span>
          </div>
        )}
        <div className="flex justify-between text-[11px] text-slate-700">
          <span>Taxable Value</span>
          <span>{formatINR(bill.taxableTotal)}</span>
        </div>
        {Number(bill.taxTotal) > 0 && showGstSplit ? (
          <>
            <div className="flex justify-between text-[11px] text-slate-700">
              <span>CGST ({bill.taxInclusive ? 'Incl.' : 'Add.'})</span>
              <span>{formatINR(cgst)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-700">
              <span>SGST ({bill.taxInclusive ? 'Incl.' : 'Add.'})</span>
              <span>{formatINR(sgst)}</span>
            </div>
          </>
        ) : (
          Number(bill.taxTotal) > 0 && (
            <div className="flex justify-between text-[11px] text-slate-700">
              <span>GST ({bill.taxInclusive ? 'Included' : 'Added'})</span>
              <span>{formatINR(bill.taxTotal)}</span>
            </div>
          )
        )}
        <div className="flex justify-between font-bold text-sm border-t border-dashed border-slate-400 pt-1 mt-1">
          <span>GRAND TOTAL</span>
          <span>{formatINR(bill.grandTotal)}</span>
        </div>
        {Number(bill.changeDue) > 0 && (
          <div className="flex justify-between text-[11px]">
            <span>Change Returned</span>
            <span>{formatINR(bill.changeDue)}</span>
          </div>
        )}
        {Number(bill.balanceDue) > 0 && (
          <div className="flex justify-between text-[11px] font-semibold">
            <span>Balance Due (Credit)</span>
            <span>{formatINR(bill.balanceDue)}</span>
          </div>
        )}
      </div>

      {isA4 && showWords && (
        <div className="mt-2 pt-1.5 border-t border-slate-200 text-[11px] text-slate-700">
          <strong>Amount in Words:</strong> {amountInWordsINR(bill.grandTotal)}
        </div>
      )}

      {settings?.upiId && (
        <div className="mt-2 rounded border border-dashed border-slate-400 px-2 py-1 text-center text-[11px] text-slate-800">
          <strong>Pay via UPI:</strong> {settings.upiId}
        </div>
      )}

      {isA4 && (
        <div className="mt-5 flex justify-end text-[11px] text-slate-700">
          <div className="text-right">
            <p className="font-semibold">For {settings?.shopName || 'Retail Store'}</p>
            <p className="mt-5 border-t border-slate-400 pt-1">Authorized Signatory</p>
          </div>
        </div>
      )}

      {settings?.invoiceFooter && (
        <p className="text-center text-[10px] text-slate-600 border-t border-dashed border-slate-400 mt-3 pt-2">
          {settings.invoiceFooter}
        </p>
      )}
    </div>
  );
}
