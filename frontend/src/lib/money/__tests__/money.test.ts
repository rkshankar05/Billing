import { describe, expect, it } from 'vitest';
import {
  calcBillTotals,
  calcLineTotals,
  calcMarginPct,
  calcMarkupPct,
  priceFromMarginPct,
  priceFromMarkupPct,
} from '../index';

describe('decimal.js money & pricing math', () => {
  it('computes tax-inclusive line totals accurately', () => {
    const res = calcLineTotals({
      unitPrice: '112.00',
      quantity: 2,
      discountMode: 'amount',
      discountValue: '0',
      taxPercent: '12',
      taxInclusive: true,
    });
    expect(res.lineTotal).toBe('224.00');
    expect(res.taxableAmount).toBe('200.00');
    expect(res.taxAmount).toBe('24.00');
  });

  it('computes tax-exclusive line totals with percent discount', () => {
    const res = calcLineTotals({
      unitPrice: '100.00',
      quantity: 2,
      discountMode: 'percent',
      discountValue: '10',
      taxPercent: '18',
      taxInclusive: false,
    });
    // Gross 200 - 10% = 180; + 18% GST (32.40) = 212.40
    expect(res.discountAmount).toBe('20.00');
    expect(res.taxableAmount).toBe('180.00');
    expect(res.taxAmount).toBe('32.40');
    expect(res.lineTotal).toBe('212.40');
  });

  it('computes bill-level discount across multiple lines', () => {
    const res = calcBillTotals({
      lines: [
        {
          unitPrice: '50.00',
          quantity: 2,
          discountMode: 'amount',
          discountValue: '0',
          taxPercent: '0',
          taxInclusive: true,
        },
        {
          unitPrice: '100.00',
          quantity: 1,
          discountMode: 'amount',
          discountValue: '0',
          taxPercent: '0',
          taxInclusive: true,
        },
      ],
      billDiscountMode: 'amount',
      billDiscountValue: '25.00',
    });
    expect(res.itemsSubtotal).toBe('200.00');
    expect(res.billDiscountAmount).toBe('25.00');
    expect(res.grandTotal).toBe('175.00');
  });

  it('distinguishes Margin % and Markup %', () => {
    // Cost 100, Selling 125 => Profit 25 => Margin = 25/125 = 20%, Markup = 25/100 = 25%
    expect(calcMarginPct(100, 125)).toBe('20.00');
    expect(calcMarkupPct(100, 125)).toBe('25.00');
    expect(priceFromMarginPct(100, 20)).toBe('125.00');
    expect(priceFromMarkupPct(100, 25)).toBe('125.00');
  });
});
