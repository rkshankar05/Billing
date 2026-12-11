import type { Product, ShopCategory } from '@/lib/types/domain';

export interface ImportRowError {
  rowNumber: number;
  name: string;
  reason: string;
}

export interface ParsedImportResult {
  validRows: Omit<Product, 'id' | 'updatedAt'>[];
  errors: ImportRowError[];
}

export function exportProductsCsv(products: Product[], includeCost: boolean) {
  const headers = [
    'Name',
    'Barcode',
    'HSNCode',
    'Category',
    'ProductType',
    'Unit',
    'SellingPrice',
    ...(includeCost ? ['CostPrice'] : []),
    'TaxPercent',
    'StockQty',
    'MinStockAlert',
    'ISBN',
    'Author',
    'Publisher',
  ];

  const escape = (v: string | number | undefined) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = products.map((p) =>
    [
      p.name,
      p.barcode ?? '',
      p.hsnCode ?? '',
      p.category,
      p.productType,
      p.unit,
      p.sellingPrice,
      ...(includeCost ? [p.costPrice ?? ''] : []),
      p.taxPercent,
      p.stockQty,
      p.minStockAlert,
      p.isbn ?? '',
      p.author ?? '',
      p.publisher ?? '',
    ]
      .map(escape)
      .join(',')
  );

  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inventory-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportProductsExcel(products: Product[], includeCost: boolean) {
  const XLSX = await import('xlsx');
  const rows = products.map((p) => ({
    Name: p.name,
    Barcode: p.barcode ?? '',
    HSNCode: p.hsnCode ?? '',
    Category: p.category,
    ProductType: p.productType,
    Unit: p.unit,
    SellingPrice: Number(p.sellingPrice),
    ...(includeCost ? { CostPrice: p.costPrice ? Number(p.costPrice) : '' } : {}),
    TaxPercent: Number(p.taxPercent),
    StockQty: p.stockQty,
    MinStockAlert: p.minStockAlert,
    ISBN: p.isbn ?? '',
    Author: p.author ?? '',
    Publisher: p.publisher ?? '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
  XLSX.writeFile(wb, `inventory-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const TEMPLATE_SAMPLE_ROWS = [
  {
    Name: 'Paracetamol 500mg Strip',
    Barcode: '8901234567890',
    HSNCode: '3004',
    Category: 'Medicines',
    ProductType: 'pharmacy',
    Unit: 'strip',
    SellingPrice: 28,
    CostPrice: 19.5,
    TaxPercent: 12,
    StockQty: 50,
    MinStockAlert: 10,
    ISBN: '',
    Author: '',
    Publisher: '',
  },
  {
    Name: 'Classmate A4 Notebook 180p',
    Barcode: '8902519001234',
    HSNCode: '4820',
    Category: 'Stationery',
    ProductType: 'stationery',
    Unit: 'pcs',
    SellingPrice: 65,
    CostPrice: 46,
    TaxPercent: 12,
    StockQty: 30,
    MinStockAlert: 5,
    ISBN: '',
    Author: '',
    Publisher: 'ITC',
  },
];

export function downloadImportTemplateCsv(includeCost: boolean) {
  const headers = [
    'Name',
    'Barcode',
    'HSNCode',
    'Category',
    'ProductType',
    'Unit',
    'SellingPrice',
    ...(includeCost ? ['CostPrice'] : []),
    'TaxPercent',
    'StockQty',
    'MinStockAlert',
    'ISBN',
    'Author',
    'Publisher',
  ];
  const lines = TEMPLATE_SAMPLE_ROWS.map((r) =>
    [
      r.Name,
      r.Barcode,
      r.HSNCode,
      r.Category,
      r.ProductType,
      r.Unit,
      r.SellingPrice,
      ...(includeCost ? [r.CostPrice] : []),
      r.TaxPercent,
      r.StockQty,
      r.MinStockAlert,
      r.ISBN,
      r.Author,
      r.Publisher,
    ].join(',')
  );
  const csv = [headers.join(','), ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vyaparbill-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadImportTemplateExcel(includeCost: boolean) {
  const XLSX = await import('xlsx');
  const rows = TEMPLATE_SAMPLE_ROWS.map((r) => {
    if (includeCost) return r;
    const { CostPrice: _cp, ...rest } = r;
    return rest;
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template');
  XLSX.writeFile(wb, 'vyaparbill-import-template.xlsx');
}

function normalizeHeader(key: string): string {
  return key
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function pickField(normRow: Record<string, unknown>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = normRow[alias];
    if (val !== undefined && val !== null) {
      const s = String(val).trim();
      if (s !== '') return s;
    }
  }
  return '';
}

function parseCleanNumber(raw: string): number | null {
  if (!raw.trim()) return null;
  const cleaned = raw
    .replace(/₹/g, '')
    .replace(/\brs\.?/gi, '')
    .replace(/,/g, '')
    .replace(/%/g, '')
    .trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

export async function parseImportFileDetailed(file: File): Promise<ParsedImportResult> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  let rawRows: Record<string, unknown>[] = [];

  if (ext === 'csv') {
    const text = await readFileText(file);
    rawRows = parseSimpleCsv(text);
  } else {
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (firstSheet && wb.Sheets[firstSheet]) {
        rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]!, {
          defval: '',
        });
      }
    } catch {
      throw new Error('Could not read Excel file. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  }

  const validRows: Omit<Product, 'id' | 'updatedAt'>[] = [];
  const errors: ImportRowError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-based + header row
    const norm: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      const nk = normalizeHeader(k);
      if (nk) norm[nk] = v;
    }

    const name = pickField(norm, ['name', 'productname', 'itemname', 'item', 'title']);
    if (!name) {
      errors.push({ rowNumber, name: '(blank)', reason: 'Missing product name' });
      return;
    }

    const sellingRaw = pickField(norm, ['sellingprice', 'price', 'mrp', 'rate', 'saleprice']);
    const sellingNum = sellingRaw ? parseCleanNumber(sellingRaw) : 0;
    if (sellingNum === null || sellingNum < 0) {
      errors.push({ rowNumber, name, reason: `Invalid selling price "${sellingRaw}"` });
      return;
    }

    const costRaw = pickField(norm, ['costprice', 'cost', 'purchaseprice', 'buyprice']);
    let costFormatted: string | undefined;
    if (costRaw !== '') {
      const costNum = parseCleanNumber(costRaw);
      if (costNum === null || costNum < 0) {
        errors.push({ rowNumber, name, reason: `Invalid cost price "${costRaw}"` });
        return;
      }
      costFormatted = costNum.toFixed(2);
    }

    const taxRaw = pickField(norm, ['taxpercent', 'tax', 'gst', 'gstpercent', 'taxrate']);
    const taxNum = taxRaw ? parseCleanNumber(taxRaw) : 0;
    if (taxNum === null || taxNum < 0 || taxNum > 100) {
      errors.push({ rowNumber, name, reason: `Invalid tax % "${taxRaw}"` });
      return;
    }

    const stockRaw = pickField(norm, ['stockqty', 'stock', 'qty', 'quantity', 'openingstock']);
    const stockNum = stockRaw ? parseCleanNumber(stockRaw) : 0;
    if (stockNum === null || stockNum < 0) {
      errors.push({ rowNumber, name, reason: `Invalid stock quantity "${stockRaw}"` });
      return;
    }

    const minStockRaw = pickField(norm, ['minstockalert', 'minstock', 'reorderlevel', 'alertqty']);
    const minStockNum = minStockRaw ? parseCleanNumber(minStockRaw) : 5;
    if (minStockNum === null || minStockNum < 0) {
      errors.push({ rowNumber, name, reason: `Invalid min stock alert "${minStockRaw}"` });
      return;
    }

    const productType = (pickField(norm, ['producttype', 'type', 'shoptype']) ||
      'general_retail') as ShopCategory;

    validRows.push({
      name,
      barcode: pickField(norm, ['barcode', 'sku', 'code', 'itemcode']) || undefined,
      hsnCode: pickField(norm, ['hsncode', 'hsn', 'sac', 'hsnsac']) || undefined,
      category: pickField(norm, ['category', 'cat', 'group']),
      productType,
      unit: pickField(norm, ['unit', 'uom']) || 'pcs',
      sellingPrice: sellingNum.toFixed(2),
      costPrice: costFormatted,
      taxPercent: String(taxNum),
      stockQty: Math.round(stockNum),
      minStockAlert: Math.round(minStockNum),
      isbn: pickField(norm, ['isbn']) || undefined,
      author: pickField(norm, ['author']) || undefined,
      publisher: pickField(norm, ['publisher', 'brand', 'manufacturer']) || undefined,
    });
  });

  return { validRows, errors };
}

export async function parseImportFile(
  file: File
): Promise<Omit<Product, 'id' | 'updatedAt'>[]> {
  const result = await parseImportFileDetailed(file);
  return result.validRows;
}

function parseSimpleCsv(text: string): Record<string, string>[] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]!);
  return lines.slice(1).map((line) => {
    const vals = splitCsvLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h.trim()] = (vals[i] ?? '').trim();
    });
    return obj;
  });
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}
