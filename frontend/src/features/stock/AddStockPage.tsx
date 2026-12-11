import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import { PackagePlus, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api/client';
import { d, formatINR, round2 } from '@/lib/money';
import type { PaginatedResponse, Product, StockPurchase } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

interface StockRow {
  productId: string;
  productName: string;
  quantity: number;
  costPrice: string;
  sellingPrice: string;
  batchNo: string;
  expiryDate: string;
}

export function AddStockPage() {
  const { isAdmin, user } = useAuth();
  const queryClient = useQueryClient();

  const [supplierName, setSupplierName] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: prodData, isFetching: searchingProducts } = useQuery({
    queryKey: ['products-all-for-stock', user?.shopId, debouncedQ],
    queryFn: () =>
      apiFetch<PaginatedResponse<Product>>(
        `/api/products?q=${encodeURIComponent(debouncedQ)}&page=1&pageSize=30`
      ),
  });

  const { data: purchases = [] } = useQuery({
    queryKey: ['purchases', user?.shopId],
    queryFn: () => apiFetch<StockPurchase[]>('/api/purchases'),
  });

  const products = prodData?.items ?? [];

  const totalCostPreview = useMemo(() => {
    let total = new Decimal(0);
    for (const r of rows) {
      const cp = r.costPrice.trim();
      if (!cp) continue;
      const n = Number(cp);
      if (Number.isFinite(n) && n >= 0) {
        total = total.plus(d(cp).mul(Math.max(1, r.quantity)));
      }
    }
    return round2(total);
  }, [rows]);

  const addRow = (target?: Product) => {
    const prod = target ?? products.find((p) => p.id === selectedProdId) ?? products[0];
    if (!prod) return;
    setErrorMsg(null);
    setRows((prev) => [
      ...prev,
      {
        productId: prod.id,
        productName: prod.name,
        quantity: 10,
        costPrice: prod.costPrice ?? '',
        sellingPrice: prod.sellingPrice ?? '',
        batchNo: '',
        expiryDate: '',
      },
    ]);
  };

  const validateRows = (): string | null => {
    for (const r of rows) {
      if (!Number.isInteger(r.quantity) || r.quantity < 1) {
        return `Quantity must be at least 1 for ${r.productName}.`;
      }
      if (isAdmin && r.costPrice.trim()) {
        const c = Number(r.costPrice);
        if (!Number.isFinite(c) || c < 0) {
          return `Invalid cost price "${r.costPrice}" for ${r.productName}.`;
        }
      }
      if (isAdmin && r.sellingPrice.trim()) {
        const s = Number(r.sellingPrice);
        if (!Number.isFinite(s) || s < 0) {
          return `Invalid selling price "${r.sellingPrice}" for ${r.productName}.`;
        }
      }
    }
    return null;
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const validationErr = validateRows();
      if (validationErr) {
        return Promise.reject(new Error(validationErr));
      }
      return apiFetch<StockPurchase>('/api/purchases', {
        method: 'POST',
        body: {
          supplierName: supplierName.trim() || 'Direct Supplier',
          invoiceRef: invoiceRef.trim() || `PO-${Date.now().toString().slice(-5)}`,
          items: rows.map((r) => ({
            productId: r.productId,
            productName: r.productName,
            quantity: r.quantity,
            costPrice: isAdmin && r.costPrice.trim() ? r.costPrice.trim() : undefined,
            sellingPrice: isAdmin && r.sellingPrice.trim() ? r.sellingPrice.trim() : undefined,
            batchNo: r.batchNo.trim() || undefined,
            expiryDate: r.expiryDate.trim() || undefined,
          })),
        },
      });
    },
    onSuccess: () => {
      setSupplierName('');
      setInvoiceRef('');
      setRows([]);
      setErrorMsg(null);
      setMessage('Stock added to inventory successfully.');
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-valuation'] });
      void queryClient.invalidateQueries({ queryKey: ['products-all-for-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-product-search'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save stock purchase');
    },
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-primary" />
            <CardTitle>Purchase / Add Stock</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {message && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
              {message}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive">
              {errorMsg}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-sm font-medium">Supplier Name</label>
              <Input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g., Mahaveer Distributors"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Supplier Bill / Invoice Ref</label>
              <Input
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="e.g., INV-4421"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="relative">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search product by name, barcode, or ISBN..."
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={selectedProdId || products[0]?.id || ''}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="h-10 flex-1 min-w-[220px] rounded-lg border border-input bg-card px-3 text-sm"
              >
                {products.length === 0 ? (
                  <option value="">
                    {searchingProducts ? 'Searching products...' : 'No matching products'}
                  </option>
                ) : (
                  products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stockQty} {p.unit} · {formatINR(p.sellingPrice)})
                    </option>
                  ))
                )}
              </select>
              <Button
                type="button"
                variant="outline"
                onClick={() => addRow()}
                disabled={products.length === 0}
              >
                <Plus className="h-4 w-4" />
                Add Item
              </Button>
            </div>
          </div>

          {rows.length > 0 && (
            <div className="overflow-x-auto border border-border rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 w-24">Qty</th>
                    {isAdmin && <th className="px-3 py-2 w-28">Cost (₹)</th>}
                    {isAdmin && <th className="px-3 py-2 w-28">Selling (₹)</th>}
                    <th className="px-3 py-2 w-32">Batch No</th>
                    <th className="px-3 py-2 w-36">Expiry</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r, idx) => (
                    <tr key={`${r.productId}-${idx}`}>
                      <td className="px-3 py-2 font-medium">{r.productName}</td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min={1}
                          value={r.quantity}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                  : row
                              )
                            )
                          }
                          className="h-9"
                        />
                      </td>
                      {isAdmin && (
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            step="0.01"
                            min={0}
                            value={r.costPrice}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, costPrice: e.target.value } : row
                                )
                              )
                            }
                            className="h-9"
                          />
                        </td>
                      )}
                      {isAdmin && (
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            step="0.01"
                            min={0}
                            value={r.sellingPrice}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, sellingPrice: e.target.value } : row
                                )
                              )
                            }
                            className="h-9"
                          />
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <Input
                          value={r.batchNo}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, batchNo: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Optional"
                          className="h-9"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="date"
                          value={r.expiryDate}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, expiryDate: e.target.value } : row
                              )
                            )
                          }
                          className="h-9"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {isAdmin && rows.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                Total Purchase Cost:{' '}
                <span className="font-bold text-foreground tabular-nums">
                  {formatINR(totalCostPreview)}
                </span>
              </p>
            ) : (
              <span />
            )}
            <Button
              size="lg"
              disabled={rows.length === 0 || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Stock Entry'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Stock Purchases</CardTitle>
        </CardHeader>
        <CardContent>
          {purchases.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock purchases recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {purchases.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">{p.supplierName}</p>
                    <p className="text-xs text-muted-foreground">
                      Ref: {p.invoiceRef} · {formatDateTime(p.purchasedAt)} · {p.items.length} item(s)
                    </p>
                  </div>
                  {isAdmin && p.totalCost && (
                    <span className="font-bold tabular-nums">{formatINR(p.totalCost)}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
