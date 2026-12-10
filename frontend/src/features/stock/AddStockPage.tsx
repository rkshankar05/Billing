import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api/client';
import { formatINR } from '@/lib/money';
import type { PaginatedResponse, Product, StockPurchase } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

interface StockRow {
  productId: string;
  productName: string;
  quantity: number;
  costPrice: string;
  batchNo: string;
  expiryDate: string;
}

export function AddStockPage() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [supplierName, setSupplierName] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const { data: prodData } = useQuery({
    queryKey: ['products-all-for-stock'],
    queryFn: () => apiFetch<PaginatedResponse<Product>>('/api/products?page=1&pageSize=100'),
  });

  const { data: purchases = [] } = useQuery({
    queryKey: ['purchases'],
    queryFn: () => apiFetch<StockPurchase[]>('/api/purchases'),
  });

  const products = prodData?.items ?? [];

  const addRow = () => {
    const prod = products.find((p) => p.id === selectedProdId) ?? products[0];
    if (!prod) return;
    setRows((prev) => [
      ...prev,
      {
        productId: prod.id,
        productName: prod.name,
        quantity: 10,
        costPrice: prod.costPrice ?? '',
        batchNo: '',
        expiryDate: '',
      },
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<StockPurchase>('/api/purchases', {
        method: 'POST',
        body: {
          supplierName: supplierName.trim() || 'Direct Supplier',
          invoiceRef: invoiceRef.trim() || `PO-${Date.now().toString().slice(-5)}`,
          items: rows.map((r) => ({
            productId: r.productId,
            productName: r.productName,
            quantity: r.quantity,
            costPrice: isAdmin && r.costPrice ? r.costPrice : undefined,
            batchNo: r.batchNo.trim() || undefined,
            expiryDate: r.expiryDate.trim() || undefined,
          })),
        },
      }),
    onSuccess: () => {
      setSupplierName('');
      setInvoiceRef('');
      setRows([]);
      setMessage('Stock added to inventory successfully.');
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-all-for-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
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

          <div className="flex flex-wrap gap-2 items-center pt-1">
            <select
              value={selectedProdId || products[0]?.id || ''}
              onChange={(e) => setSelectedProdId(e.target.value)}
              className="h-10 flex-1 min-w-[220px] rounded-lg border border-input bg-card px-3 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Current: {p.stockQty} {p.unit})
                </option>
              ))}
            </select>
            <Button type="button" variant="outline" onClick={addRow} disabled={products.length === 0}>
              <Plus className="h-4 w-4" />
              Add Item
            </Button>
          </div>

          {rows.length > 0 && (
            <div className="overflow-x-auto border border-border rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 w-24">Qty</th>
                    {isAdmin && <th className="px-3 py-2 w-28">Cost (₹)</th>}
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
                                i === idx ? { ...row, quantity: Number(e.target.value) || 1 } : row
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

          <div className="flex justify-end">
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
