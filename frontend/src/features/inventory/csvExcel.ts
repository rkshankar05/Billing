import type { Product, ShopCategory } from '@/lib/types/domain';

export function exportProductsCsv(products: Product[], includeCost: boolean) {
  const headers = [
    'Name',
    'Barcode',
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
      p.category,
      p.productType,
      p.unit,
      p.sellingPrice,
      ...(includeCost ? [p.costPrice ?? '0.00'] : []),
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
    Category: p.category,
    ProductType: p.productType,
    Unit: p.unit,
    SellingPrice: Number(p.sellingPrice),
    ...(includeCost ? { CostPrice: Number(p.costPrice ?? 0) } : {}),
    TaxPercent: Number(p.taxPercent),
    StockQty: p.stockQty,
    MinStockAlert: p.minStockAlert,
    ISBN: p.isbn ?? '',
    Author: p.author ?? '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
  XLSX.writeFile(wb, `inventory-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function parseImportFile(
  file: File
): Promise<Omit<Product, 'id' | 'updatedAt'>[]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  let rawRows: Record<string, unknown>[] = [];

  if (ext === 'csv') {
    const text = await file.text();
    rawRows = parseSimpleCsv(text);
  } else {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.SheetNames[0];
    if (firstSheet && wb.Sheets[firstSheet]) {
      rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]!);
    }
  }

  return rawRows
    .map((r) => {
      const name = String(r.Name ?? r.name ?? '').trim();
      if (!name) return null;
      const sellingPrice = String(r.SellingPrice ?? r.sellingPrice ?? r.Price ?? r.price ?? '0');
      const costPrice = r.CostPrice ?? r.costPrice;
      const productType = (String(
        r.ProductType ?? r.productType ?? 'general_retail'
      ) as ShopCategory);

      return {
        name,
        barcode: String(r.Barcode ?? r.barcode ?? '').trim() || undefined,
        category: String(r.Category ?? r.category ?? 'General Retail').trim(),
        productType,
        unit: String(r.Unit ?? r.unit ?? 'pcs').trim(),
        sellingPrice: Number(sellingPrice || 0).toFixed(2),
        costPrice: costPrice !== undefined ? Number(costPrice || 0).toFixed(2) : undefined,
        taxPercent: String(r.TaxPercent ?? r.taxPercent ?? '0'),
        stockQty: Math.max(0, Number(r.StockQty ?? r.stockQty ?? 0) || 0),
        minStockAlert: Math.max(0, Number(r.MinStockAlert ?? r.minStockAlert ?? 5) || 5),
        isbn: String(r.ISBN ?? r.isbn ?? '').trim() || undefined,
        author: String(r.Author ?? r.author ?? '').trim() || undefined,
        publisher: String(r.Publisher ?? r.publisher ?? '').trim() || undefined,
      } satisfies Omit<Product, 'id' | 'updatedAt'>;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

function parseSimpleCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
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
