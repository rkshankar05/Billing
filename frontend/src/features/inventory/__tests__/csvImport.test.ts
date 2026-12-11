import { describe, expect, it } from 'vitest';
import { parseImportFileDetailed } from '../csvExcel';

describe('CSV / Excel inventory import parser', () => {
  it('parses UTF-8 BOM, flexible headers, currency symbols, percentage tax, and blank costPrice', async () => {
    const csv =
      '\uFEFFProduct Name,Barcode,HSN Code,Category,Selling Price,Cost Price,Tax %,Qty,Unit\n' +
      '"Amul Butter 500g",8901262010016,0405,Dairy,"₹275.00",,"5%",12,pack\n' +
      'Invalid Row,123,0000,Dairy,abc,10,5,1,pcs\n';

    const file = new File([csv], 'inventory.csv', { type: 'text/csv' });
    const res = await parseImportFileDetailed(file);

    expect(res.validRows).toHaveLength(1);
    expect(res.errors).toHaveLength(1);
    expect(res.validRows[0]).toMatchObject({
      name: 'Amul Butter 500g',
      barcode: '8901262010016',
      hsnCode: '0405',
      category: 'Dairy',
      sellingPrice: '275.00',
      costPrice: undefined,
      taxPercent: '5',
      stockQty: 12,
      unit: 'pack',
    });
    expect(res.errors[0]?.rowNumber).toBe(3);
  });
});
