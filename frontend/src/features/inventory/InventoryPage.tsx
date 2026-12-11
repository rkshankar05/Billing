import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import {
  Box,
  Calculator,
  Download,
  Edit2,
  Grid,
  List,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/AuthContext';
import { PricingCalculator } from '@/features/pricing/PricingCalculator';
import { useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api/client';
import { calcMarginPct, d, formatINR, round2 } from '@/lib/money';
import type { PaginatedResponse, Product } from '@/lib/types/domain';
import { exportProductsCsv, exportProductsExcel, parseImportFile } from './csvExcel';
import { ProductFormModal } from './ProductFormModal';

const LazyProduct3DModal = React.lazy(() => import('@/features/viewer3d/Product3DModal'));

export function InventoryPage() {
  const { t } = useTranslation();
  const { isAdmin, user } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [showCalc, setShowCalc] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [viewerProduct, setViewerProduct] = useState<Product | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: categoryList = [] } = useQuery({
    queryKey: ['product-categories', user?.shopId],
    queryFn: () => apiFetch<string[]>('/api/products/categories'),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['products', user?.shopId, debouncedQ, categoryFilter, stockFilter, page],
    queryFn: () =>
      apiFetch<PaginatedResponse<Product>>(
        `/api/products?q=${encodeURIComponent(debouncedQ)}&category=${encodeURIComponent(categoryFilter)}&stockFilter=${stockFilter}&page=${page}&pageSize=12`
      ),
  });

  const { data: allProductsForVal } = useQuery({
    queryKey: ['products-valuation', user?.shopId],
    enabled: isAdmin,
    queryFn: () => apiFetch<PaginatedResponse<Product>>('/api/products?page=1&pageSize=200'),
  });

  const stockValuation = useMemo(() => {
    const list = allProductsForVal?.items ?? [];
    let unitsLeft = 0;
    let costVal = new Decimal(0);
    let retailVal = new Decimal(0);
    for (const p of list) {
      const qty = Math.max(0, p.stockQty);
      unitsLeft += qty;
      retailVal = retailVal.plus(d(p.sellingPrice).mul(qty));
      costVal = costVal.plus(d(p.costPrice ?? '0').mul(qty));
    }
    const grossMargin = retailVal.minus(costVal);
    const marginPct = retailVal.gt(0) ? round2(grossMargin.div(retailVal).mul(100)) : '0.00';
    return {
      unitsLeft,
      costVal: round2(costVal),
      retailVal: round2(retailVal),
      grossMargin: round2(grossMargin),
      marginPct,
    };
  }, [allProductsForVal]);

  const saveMutation = useMutation({
    mutationFn: async (payload: Omit<Product, 'id' | 'updatedAt'>) => {
      if (editingProduct) {
        return apiFetch<Product>(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: payload,
        });
      }
      return apiFetch<Product>('/api/products', {
        method: 'POST',
        body: payload,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-valuation'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-product-search'] });
      void queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/products/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-valuation'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-product-search'] });
      void queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const products = await parseImportFile(file);
      if (products.length === 0) {
        setStatusMsg('No valid product rows found in file.');
        return;
      }
      const res = await apiFetch<{ imported: number }>('/api/products/import', {
        method: 'POST',
        body: { products },
      });
      setStatusMsg(`Imported ${res.imported} products successfully.`);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-valuation'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-product-search'] });
      void queryClient.invalidateQueries({ queryKey: ['product-categories'] });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      e.target.value = '';
    }
  };

  const items = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 12));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setEditingProduct(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t('inventory.addProduct')}
          </Button>
          <Button variant="outline" onClick={() => setShowCalc((v) => !v)}>
            <Calculator className="h-4 w-4" />
            {t('inventory.pricingCalc')}
          </Button>
          <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-4 w-4" />
            {t('inventory.importCsvExcel')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleImport}
            className="hidden"
          />
          <Button
            variant="outline"
            onClick={() => exportProductsCsv(items, isAdmin)}
            disabled={items.length === 0}
          >
            <Download className="h-4 w-4" />
            CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => void exportProductsExcel(items, isAdmin)}
            disabled={items.length === 0}
          >
            <Download className="h-4 w-4" />
            Excel
          </Button>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-border p-1 bg-card">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`p-1.5 rounded-md cursor-pointer ${
              viewMode === 'table' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            }`}
            aria-label="Table view"
          >
            <List className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`p-1.5 rounded-md cursor-pointer ${
              viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            }`}
            aria-label="Grid view"
          >
            <Grid className="h-4 w-4" />
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm flex items-center justify-between">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs text-muted-foreground hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {showCalc && <PricingCalculator />}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, barcode, ISBN, or category..."
            className="pl-9"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="all">All Categories</option>
          {categoryList.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={(e) => {
            setStockFilter(e.target.value as 'all' | 'low' | 'out');
            setPage(1);
          }}
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="all">All Stock</option>
          <option value="low">Low Stock</option>
          <option value="out">Out of Stock</option>
        </select>
      </div>

      {isAdmin && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Stock Left</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{stockValuation.unitsLeft} units</p>
          </Card>
          <Card className="p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Cost Valuation</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{formatINR(stockValuation.costVal)}</p>
          </Card>
          <Card className="p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Retail Value</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{formatINR(stockValuation.retailVal)}</p>
          </Card>
          <Card className="p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Est. Stock Margin</p>
            <p className="text-lg font-bold tabular-nums mt-0.5 text-emerald-600 dark:text-emerald-400">
              {formatINR(stockValuation.grossMargin)} ({stockValuation.marginPct}%)
            </p>
          </Card>
        </div>
      )}

      {isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {t('common.loading')}
        </Card>
      ) : error ? (
        <Card className="p-8 text-center text-sm text-destructive">
          {error instanceof Error ? error.message : 'Failed to load inventory'}
        </Card>
      ) : items.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {t('common.noData')}
        </Card>
      ) : viewMode === 'table' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  {isAdmin && <th className="px-4 py-3 text-right">Cost</th>}
                  {isAdmin && <th className="px-4 py-3 text-right">Margin</th>}
                  <th className="px-4 py-3 text-right">Tax</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((p) => {
                  const isOut = p.stockQty <= 0;
                  const isLow = !isOut && p.stockQty <= p.minStockAlert;
                  return (
                    <tr key={p.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {p.imageDataUrl ? (
                            <img
                              src={p.imageDataUrl}
                              alt={p.name}
                              className="h-9 w-9 rounded object-cover border border-border shrink-0"
                            />
                          ) : (
                            <div
                              className="h-9 w-9 rounded flex items-center justify-center text-white text-xs font-bold shrink-0"
                              style={{ backgroundColor: p.colorHex || '#4338ca' }}
                            >
                              {p.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-medium">{p.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {p.barcode || p.isbn || p.unit}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{p.category}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(p.sellingPrice)}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">
                          {p.costPrice ? formatINR(p.costPrice) : '—'}
                        </td>
                      )}
                      {isAdmin && (
                        <td className="px-4 py-3 text-right tabular-nums">
                          {p.costPrice ? (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              {formatINR(round2(d(p.sellingPrice).minus(d(p.costPrice))))} ({calcMarginPct(p.costPrice, p.sellingPrice)}%)
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right tabular-nums">{p.taxPercent}%</td>
                      <td className="px-4 py-3 text-right">
                        <Badge
                          variant={isOut ? 'destructive' : isLow ? 'warning' : 'success'}
                        >
                          {p.stockQty} {p.unit}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('inventory.view3d')}
                            onClick={() => setViewerProduct(p)}
                          >
                            <Box className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={t('common.edit')}
                            onClick={() => {
                              setEditingProduct(p);
                              setFormOpen(true);
                            }}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          {isAdmin && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-destructive"
                              title={t('common.delete')}
                              onClick={() => setDeleteTarget(p)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((p) => (
            <Card key={p.id} className="p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                {p.imageDataUrl ? (
                  <img
                    src={p.imageDataUrl}
                    alt={p.name}
                    className="h-32 w-full rounded-lg object-cover border border-border"
                  />
                ) : (
                  <div
                    className="h-32 w-full rounded-lg flex items-center justify-center text-white text-xl font-bold"
                    style={{ backgroundColor: p.colorHex || '#4338ca' }}
                  >
                    {p.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="font-semibold text-sm line-clamp-2">{p.name}</p>
                  <p className="text-xs text-muted-foreground">{p.category}</p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="font-bold tabular-nums">{formatINR(p.sellingPrice)}</span>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => setViewerProduct(p)}>
                    3D
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setEditingProduct(p);
                      setFormOpen(true);
                    }}
                  >
                    <Edit2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          Page {page} of {totalPages} ({data?.total ?? 0} items)
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      <ProductFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialProduct={editingProduct}
        onSave={async (payload) => {
          await saveMutation.mutateAsync(payload);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        title="Delete Product"
        description={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        confirmLabel="Delete"
        loading={deleteMutation.isPending}
      />

      {viewerProduct && (
        <Suspense fallback={null}>
          <LazyProduct3DModal
            open={Boolean(viewerProduct)}
            onClose={() => setViewerProduct(null)}
            product={viewerProduct}
          />
        </Suspense>
      )}
    </div>
  );
}
