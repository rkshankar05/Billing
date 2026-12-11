import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { apiFetch } from '@/lib/api/client';
import { formatINR } from '@/lib/money';
import type { Product, ProductImportResponse } from '@/lib/types/domain';
import {
  downloadImportTemplateCsv,
  downloadImportTemplateExcel,
  parseImportFileDetailed,
  type ImportRowError,
} from './csvExcel';

interface Props {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onImported: (summaryText: string) => Promise<void> | void;
}

export function ImportInventoryModal({ open, isAdmin, onClose, onImported }: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<Omit<Product, 'id' | 'updatedAt'>[]>([]);
  const [parseErrors, setParseErrors] = useState<ImportRowError[]>([]);
  const [mode, setMode] = useState<'create' | 'upsert'>('create');
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resetState = () => {
    setFileName(null);
    setRows([]);
    setParseErrors([]);
    setMode('create');
    setErrorMsg(null);
  };

  const handleClose = () => {
    if (submitting) return;
    resetState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setErrorMsg(null);
    try {
      const parsed = await parseImportFileDetailed(file);
      setFileName(file.name);
      setRows(parsed.validRows);
      setParseErrors(parsed.errors);
      if (parsed.validRows.length === 0 && parsed.errors.length === 0) {
        setErrorMsg('No data rows found in this file. Download the sample template to see the expected format.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse file');
      setRows([]);
      setParseErrors([]);
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async () => {
    if (rows.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<ProductImportResponse>('/api/products/import', {
        method: 'POST',
        body: { products: rows, mode },
      });
      const parts: string[] = [];
      if (res.imported > 0) parts.push(`${res.imported} added`);
      if ((res.updated ?? 0) > 0) parts.push(`${res.updated} updated`);
      if ((res.skipped ?? 0) > 0) parts.push(`${res.skipped} skipped`);
      const summary = parts.length > 0 ? `Import complete: ${parts.join(', ')}.` : 'Import complete.';
      resetState();
      await onImported(summary);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} title="Import Inventory (CSV / Excel)">
      <div className="space-y-4">
        {/* Template download & file picker */}
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <FileSpreadsheet className="h-4 w-4 text-primary" />
              <span>Upload `.csv`, `.xlsx`, or `.xls` file</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadImportTemplateCsv(isAdmin)}
              >
                <Download className="h-3.5 w-3.5" />
                Sample CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void downloadImportTemplateExcel(isAdmin)}
              >
                <Download className="h-3.5 w-3.5" />
                Sample Excel
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Supports flexible headers like <code>Name</code> / <code>Product Name</code>,{' '}
            <code>SellingPrice</code> / <code>MRP</code>, <code>Category</code>, <code>StockQty</code> /{' '}
            <code>Qty</code>, <code>TaxPercent</code> / <code>GST %</code>, <code>HSNCode</code>, and{' '}
            <code>Barcode</code>.
          </p>

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={parsing || submitting}
            >
              <Upload className="h-4 w-4" />
              {parsing ? 'Reading file...' : fileName ? 'Choose Another File' : 'Select CSV / Excel File'}
            </Button>
            {fileName && <span className="text-xs text-muted-foreground truncate">{fileName}</span>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Import mode selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            If Barcode or Name Already Exists
          </label>
          <div className="grid sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`rounded-lg border p-2.5 text-left text-xs transition-colors cursor-pointer ${
                mode === 'create'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              <p className="font-semibold">Add as new products</p>
              <p className="mt-0.5 opacity-80">Always insert every row as a new inventory item.</p>
            </button>
            <button
              type="button"
              onClick={() => setMode('upsert')}
              className={`rounded-lg border p-2.5 text-left text-xs transition-colors cursor-pointer ${
                mode === 'upsert'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              <p className="font-semibold">Update stock &amp; prices if matched</p>
              <p className="mt-0.5 opacity-80">Adds stock &amp; updates price if barcode/name exists; otherwise creates new.</p>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {errorMsg}
          </div>
        )}

        {/* Validation summary */}
        {(rows.length > 0 || parseErrors.length > 0) && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                {rows.length} ready to import
              </Badge>
              {parseErrors.length > 0 && (
                <Badge variant="warning" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {parseErrors.length} skipped
                </Badge>
              )}
            </div>

            {parseErrors.length > 0 && (
              <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs space-y-1">
                {parseErrors.map((err, idx) => (
                  <p key={`${err.rowNumber}-${idx}`}>
                    <strong>Row {err.rowNumber}</strong> ({err.name}): {err.reason}
                  </p>
                ))}
              </div>
            )}

            {rows.length > 0 && (
              <div className="max-h-56 overflow-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 text-left uppercase text-muted-foreground sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Price</th>
                      {isAdmin && <th className="px-3 py-2 text-right">Cost</th>}
                      <th className="px-3 py-2 text-right">Stock</th>
                      <th className="px-3 py-2 text-right">Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.slice(0, 50).map((r, i) => (
                      <tr key={`${r.name}-${i}`}>
                        <td className="px-3 py-1.5 font-medium">{r.name}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{r.category || '—'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(r.sellingPrice)}</td>
                        {isAdmin && (
                          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                            {r.costPrice ? formatINR(r.costPrice) : '—'}
                          </td>
                        )}
                        <td className="px-3 py-1.5 text-right tabular-nums">
                          {r.stockQty} {r.unit}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{r.taxPercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 50 && (
                  <p className="px-3 py-1.5 text-[11px] text-muted-foreground border-t border-border">
                    Showing first 50 of {rows.length} valid rows.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={rows.length === 0 || submitting}
          >
            {submitting ? 'Importing...' : `Import ${rows.length} Product${rows.length === 1 ? '' : 's'}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
