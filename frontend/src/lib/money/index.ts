import Decimal from 'decimal.js';

Decimal.set({ rounding: Decimal.ROUND_HALF_UP });

export type DiscountMode = 'amount' | 'percent';

export interface LineCalcInput {
  unitPrice: string | number;
  quantity: string | number;
  discountMode: DiscountMode;
  discountValue: string | number;
  taxPercent: string | number;
  taxInclusive: boolean;
}

export interface LineCalcResult {
  grossAmount: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export function d(value: string | number | Decimal | undefined | null): Decimal {
  if (value === undefined || value === null || value === '') return new Decimal(0);
  try {
    const dec = new Decimal(value);
    return dec.isFinite() ? dec : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function round2(value: Decimal): string {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function formatINR(value: string | number | Decimal | undefined | null): string {
  const num = Number(round2(d(value)));
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function calcLineTotals(input: LineCalcInput): LineCalcResult {
  const price = Decimal.max(0, d(input.unitPrice));
  const qty = Decimal.max(0, d(input.quantity));
  const taxRate = Decimal.max(0, d(input.taxPercent));
  const rawDisc = Decimal.max(0, d(input.discountValue));

  const gross = price.mul(qty);
  const disc =
    input.discountMode === 'percent'
      ? gross.mul(Decimal.min(100, rawDisc)).div(100)
      : Decimal.min(gross, rawDisc);

  const afterDiscount = Decimal.max(0, gross.minus(disc));

  let taxable: Decimal;
  let tax: Decimal;
  let total: Decimal;

  if (input.taxInclusive && taxRate.gt(0)) {
    const divisor = new Decimal(1).plus(taxRate.div(100));
    taxable = afterDiscount.div(divisor);
    tax = afterDiscount.minus(taxable);
    total = afterDiscount;
  } else {
    taxable = afterDiscount;
    tax = taxable.mul(taxRate).div(100);
    total = taxable.plus(tax);
  }

  return {
    grossAmount: round2(gross),
    discountAmount: round2(disc),
    taxableAmount: round2(taxable),
    taxAmount: round2(tax),
    lineTotal: round2(total),
  };
}

export interface BillCalcInput {
  lines: LineCalcInput[];
  billDiscountMode: DiscountMode;
  billDiscountValue: string | number;
}

export interface BillCalcResult {
  itemsSubtotal: string;
  itemDiscountTotal: string;
  billDiscountAmount: string;
  taxableTotal: string;
  taxTotal: string;
  grandTotal: string;
}

export function calcBillTotals(input: BillCalcInput): BillCalcResult {
  let itemsSubtotal = new Decimal(0);
  let itemDiscountTotal = new Decimal(0);
  let taxableSum = new Decimal(0);
  let taxSum = new Decimal(0);
  let preBillTotal = new Decimal(0);

  for (const line of input.lines) {
    const res = calcLineTotals(line);
    itemsSubtotal = itemsSubtotal.plus(res.grossAmount);
    itemDiscountTotal = itemDiscountTotal.plus(res.discountAmount);
    taxableSum = taxableSum.plus(res.taxableAmount);
    taxSum = taxSum.plus(res.taxAmount);
    preBillTotal = preBillTotal.plus(res.lineTotal);
  }

  const rawBillDisc = Decimal.max(0, d(input.billDiscountValue));
  const billDisc =
    input.billDiscountMode === 'percent'
      ? preBillTotal.mul(Decimal.min(100, rawBillDisc)).div(100)
      : Decimal.min(preBillTotal, rawBillDisc);

  // Proportionally scale taxable & tax if bill-level discount is applied
  let finalTaxable = taxableSum;
  let finalTax = taxSum;
  if (billDisc.gt(0) && preBillTotal.gt(0)) {
    const ratio = Decimal.max(0, preBillTotal.minus(billDisc)).div(preBillTotal);
    finalTaxable = taxableSum.mul(ratio);
    finalTax = taxSum.mul(ratio);
  }

  const grandTotal = Decimal.max(0, preBillTotal.minus(billDisc));

  return {
    itemsSubtotal: round2(itemsSubtotal),
    itemDiscountTotal: round2(itemDiscountTotal),
    billDiscountAmount: round2(billDisc),
    taxableTotal: round2(finalTaxable),
    taxTotal: round2(finalTax),
    grandTotal: round2(grandTotal),
  };
}

/**
 * Margin % = (SellingPrice - CostPrice) / SellingPrice * 100
 */
export function calcMarginPct(costPrice: string | number, sellingPrice: string | number): string {
  const cost = d(costPrice);
  const price = d(sellingPrice);
  if (price.lte(0)) return '0.00';
  return round2(price.minus(cost).div(price).mul(100));
}

/**
 * Markup % = (SellingPrice - CostPrice) / CostPrice * 100
 */
export function calcMarkupPct(costPrice: string | number, sellingPrice: string | number): string {
  const cost = d(costPrice);
  const price = d(sellingPrice);
  if (cost.lte(0)) return '0.00';
  return round2(price.minus(cost).div(cost).mul(100));
}

/**
 * Compute Selling Price from Cost + desired Margin %
 */
export function priceFromMarginPct(costPrice: string | number, marginPct: string | number): string {
  const cost = d(costPrice);
  const margin = d(marginPct);
  if (margin.gte(100)) return round2(cost);
  const denom = new Decimal(1).minus(margin.div(100));
  if (denom.lte(0)) return round2(cost);
  return round2(cost.div(denom));
}

/**
 * Compute Selling Price from Cost + desired Markup %
 */
export function priceFromMarkupPct(costPrice: string | number, markupPct: string | number): string {
  const cost = d(costPrice);
  const markup = d(markupPct);
  return round2(cost.mul(new Decimal(1).plus(markup.div(100))));
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t] ?? ''}${o ? ` ${ONES[o] ?? ''}` : ''}`.trim();
}

function intToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(num / 10_000_000);
  const lakh = Math.floor((num % 10_000_000) / 100_000);
  const thousand = Math.floor((num % 100_000) / 1_000);
  const hundred = Math.floor((num % 1_000) / 100);
  const rest = num % 100;

  if (crore > 0) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred] ?? ''} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ').trim();
}

export function amountInWordsINR(value: string | number | Decimal | undefined | null): string {
  const fixed = round2(Decimal.max(0, d(value)));
  const [rupeesStr = '0', paiseStr = '00'] = fixed.split('.');
  const rupees = Number.parseInt(rupeesStr, 10) || 0;
  const paise = Number.parseInt(paiseStr, 10) || 0;
  const rupeePart = `Rupees ${intToIndianWords(rupees)}`;
  if (paise > 0) {
    return `${rupeePart} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeePart} Only`;
}
