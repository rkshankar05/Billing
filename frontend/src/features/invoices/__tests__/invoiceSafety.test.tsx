import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Bill, ShopSettings } from '@/lib/types/domain';
import { InvoicePrintView } from '../InvoicePrintView';

const sampleBill: Bill = {
  id: 'b-1',
  billNumber: 'INV-9001',
  idempotencyKey: 'k-1',
  createdAt: '2026-12-10T10:00:00.000Z',
  cashierName: 'Amit',
  paymentMethod: 'cash',
  status: 'completed',
  taxInclusive: true,
  items: [
    {
      id: 'li-1',
      name: 'Classmate Notebook',
      unit: 'pcs',
      quantity: 2,
      returnedQuantity: 0,
      unitPrice: '65.00',
      taxPercent: '12',
      discountAmount: '0.00',
      taxableAmount: '116.07',
      taxAmount: '13.93',
      lineTotal: '130.00',
    },
  ],
  itemsSubtotal: '130.00',
  itemDiscountTotal: '0.00',
  billDiscountAmount: '0.00',
  taxableTotal: '116.07',
  taxTotal: '13.93',
  grandTotal: '130.00',
  amountPaid: '150.00',
  changeDue: '20.00',
  balanceDue: '0.00',
  grossProfit: '44.00',
};

const sampleSettings: ShopSettings = {
  shopName: 'Test Store',
  shopCategory: 'general_retail',
  phone: '9999999999',
  address: 'Main Road',
  gstin: '',
  currencySymbol: '₹',
  taxInclusive: true,
  defaultPaperSize: '80mm',
  cashierMaxDiscountPct: 10,
  invoiceFooter: 'Thank you!',
  setupCompleted: true,
};

describe('InvoicePrintView', () => {
  it('renders bill details and never exposes cost or profit', () => {
    const { container } = render(
      <InvoicePrintView bill={sampleBill} settings={sampleSettings} paperSize="80mm" />
    );
    expect(screen.getByText('INV-9001')).toBeInTheDocument();
    expect(screen.getByText('Classmate Notebook')).toBeInTheDocument();
    expect(container.textContent).not.toContain('44.00');
    expect(container.textContent?.toLowerCase()).not.toContain('profit');
    expect(container.textContent?.toLowerCase()).not.toContain('cost');
  });
});
