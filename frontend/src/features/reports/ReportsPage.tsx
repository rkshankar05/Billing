import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import { Download, FileSpreadsheet, Package, Percent } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api/client';
import { calcMarginPct, d, formatINR, round2 } from '@/lib/money';
import type { Bill, PaginatedResponse, Product } from '@/lib/types/domain';

type ReportTab = 'sales' | 'stock' | 'gst';

export function ReportsPage() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState<ReportTab>('sales');

  const { data: billsData, isLoading: billsLoading } = useQuery({
    queryKey: ['reports-bills'],
    queryFn: () => apiFetch<PaginatedResponse<Bill>>('/api/bills?page=1&pageSize=200'),
  });

  const { data: productsData, isLoading: productsLoading } = useQuery({
    queryKey: ['reports-products'],
    queryFn: () => apiFetch<PaginatedResponse<Product>>('/api/products?page=1&pageSize=200'),
  });

  const bills = useMemo(
    () => (billsData?.items ?? []).filter((b) => b.status !== 'cancelled'),
    [billsData]
  );
  const products = productsData?.items ?? [];

  const salesMetrics = useMemo(() => {
    let totalSales = new Decimal(0);
    let totalTax = new Decimal(0);
    let totalDiscount = new Decimal(0);
    let totalProfit = new Decimal(0);
    const byPayment = new Map<string, { count: number; total: Decimal }>();

    for (const b of bills) {
      totalSales = totalSales.plus(d(b.grandTotal));
      totalTax = totalTax.plus(d(b.taxTotal));
      totalDiscount = totalDiscount.plus(d(b.itemDiscountTotal)).plus(d(b.billDiscountAmount));
      if (b.grossProfit !== undefined) {
        totalProfit = totalProfit.plus(d(b.grossProfit));
      }
      const pm = b.paymentMethod || 'cash';
      const cur = byPayment.get(pm) ?? { count: 0, total: new Decimal(0) };
      cur.count += 1;
      cur.total = cur.total.plus(d(b.grandTotal));
      byPayment.set(pm, cur);
    }

    const marginPct = totalSales.gt(0)
      ? round2(totalProfit.div(totalSales).mul(100))
      : '0.00';

    return {
      totalSales: round2(totalSales),
      totalTax: round2(totalTax),
      totalDiscount: round2(totalDiscount),
      totalProfit: round2(totalProfit),
      marginPct,
      paymentRows: Array.from(byPayment.entries()).map(([method, val]) => ({
        method,
        count: val.count,
        total: round2(val.total),
      })),
    };
  }, [bills]);

  const stockMetrics = useMemo(() => {
    let totalUnits = 0;
    let totalCost = new Decimal(0);
    let totalRetail = new Decimal(0);
    let lowCount = 0;
    let outCount = 0;

    const rows = products.map((p) => {
      const qty = Math.max(0, p.stockQty);
      const unitRetail = d(p.sellingPrice);
      const unitCost = d(p.costPrice ?? '0');
      const retailVal = unitRetail.mul(qty);
      const costVal = unitCost.mul(qty);
      const potentialProfit = retailVal.minus(costVal);
      totalUnits += qty;
      totalRetail = totalRetail.plus(retailVal);
      totalCost = totalCost.plus(costVal);
      if (qty <= 0) outCount += 1;
      else if (qty <= p.minStockAlert) lowCount += 1;
      return {
        product: p,
        qty,
        retailVal: round2(retailVal),
        costVal: round2(costVal),
        potentialProfit: round2(potentialProfit),
        marginPct: p.costPrice ? calcMarginPct(p.costPrice, p.sellingPrice) : null,
      };
    });

    const totalPotentialProfit = totalRetail.minus(totalCost);
    const overallMarginPct = totalRetail.gt(0)
      ? round2(totalPotentialProfit.div(totalRetail).mul(100))
      : '0.00';

    return {
      totalUnits,
      totalCost: round2(totalCost),
      totalRetail: round2(totalRetail),
      totalPotentialProfit: round2(totalPotentialProfit),
      overallMarginPct,
      lowCount,
      outCount,
      rows,
    };
  }, [products]);

  const gstSlabs = useMemo(() => {
    const map = new Map<string, { taxable: Decimal; tax: Decimal; total: Decimal; items: number }>();
    for (const b of bills) {
      for (const li of b.items) {
        const rate = li.taxPercent || '0';
        const cur = map.get(rate) ?? {
          taxable: new Decimal(0),
          tax: new Decimal(0),
          total: new Decimal(0),
          items: 0,
        };
        cur.taxable = cur.taxable.plus(d(li.taxableAmount));
        cur.tax = cur.tax.plus(d(li.taxAmount));
        cur.total = cur.total.plus(d(li.lineTotal));
        cur.items += li.quantity;
        map.set(rate, cur);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([rate, val]) => {
        const cgst = round2(val.tax.div(2));
        const sgst = round2(val.tax.minus(cgst));
        return {
          rate,
          items: val.items,
          taxable: round2(val.taxable),
          cgst,
          sgst,
          tax: round2(val.tax),
          total: round2(val.total),
        };
      });
  }, [bills]);

  const exportCsv = () => {
    const headers = isAdmin
      ? ['BillNo', 'Date', 'Customer', 'Payment', 'Tax', 'GrandTotal', 'GrossProfit']
      : ['BillNo', 'Date', 'Customer', 'Payment', 'Tax', 'GrandTotal'];
    const lines = bills.map((b) => {
      const base = [
        b.billNumber,
        b.createdAt,
        b.customerName ?? 'Walk-in',
        b.paymentMethod,
        b.taxTotal,
        b.grandTotal,
      ];
      if (isAdmin) base.push(b.grossProfit ?? '0.00');
      return base.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vyaparbill-sales-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Reports &amp; Stock Evaluation</h2>
          <p className="text-xs text-muted-foreground">
            Sales margin, inventory cost valuation, and GST slab breakdown
          </p>
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={bills.length === 0}>
          <Download className="h-4 w-4" /> Export Sales CSV
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <Button
          size="sm"
          variant={tab === 'sales' ? 'default' : 'outline'}
          onClick={() => setTab('sales')}
        >
          <FileSpreadsheet className="h-4 w-4" /> Sales &amp; Profit Analysis
        </Button>
        <Button
          size="sm"
          variant={tab === 'stock' ? 'default' : 'outline'}
          onClick={() => setTab('stock')}
        >
          <Package className="h-4 w-4" /> Stock Left &amp; Cost Valuation
        </Button>
        <Button
          size="sm"
          variant={tab === 'gst' ? 'default' : 'outline'}
          onClick={() => setTab('gst')}
        >
          <Percent className="h-4 w-4" /> GST Slab Summary
        </Button>
      </div>

      {tab === 'sales' && (
        <div className="space-y-4">
          {billsLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">Loading sales report…</Card>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total Sales ({bills.length} bills)</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{formatINR(salesMetrics.totalSales)}</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total GST Collected</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{formatINR(salesMetrics.totalTax)}</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total Discounts Given</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{formatINR(salesMetrics.totalDiscount)}</p>
                </Card>
                {isAdmin && (
                  <Card className="p-4">
                    <p className="text-xs text-muted-foreground">Gross Profit &amp; Margin</p>
                    <p className="text-2xl font-bold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
                      {formatINR(salesMetrics.totalProfit)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Margin: {salesMetrics.marginPct}%
                    </p>
                  </Card>
                )}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Payment Method Breakdown</CardTitle>
                </CardHeader>
                <CardContent>
                  {salesMetrics.paymentRows.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No completed bills to summarize.</p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {salesMetrics.paymentRows.map((row) => (
                        <div key={row.method} className="rounded-lg border border-border p-3 bg-muted/20">
                          <p className="text-xs uppercase font-semibold text-muted-foreground">{row.method}</p>
                          <p className="text-lg font-bold tabular-nums mt-1">{formatINR(row.total)}</p>
                          <p className="text-xs text-muted-foreground">{row.count} bill(s)</p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'stock' && (
        <div className="space-y-4">
          {productsLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">Loading stock valuation…</Card>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total Stock Left</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{stockMetrics.totalUnits} units</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {stockMetrics.lowCount} low · {stockMetrics.outCount} out of stock
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Retail Stock Value</p>
                  <p className="text-2xl font-bold tabular-nums mt-1">{formatINR(stockMetrics.totalRetail)}</p>
                </Card>
                {isAdmin && (
                  <Card className="p-4">
                    <p className="text-xs text-muted-foreground">Cost Valuation (Admin)</p>
                    <p className="text-2xl font-bold tabular-nums mt-1">{formatINR(stockMetrics.totalCost)}</p>
                  </Card>
                )}
                {isAdmin && (
                  <Card className="p-4">
                    <p className="text-xs text-muted-foreground">Est. Margin on Stock</p>
                    <p className="text-2xl font-bold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
                      {formatINR(stockMetrics.totalPotentialProfit)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Overall Margin: {stockMetrics.overallMarginPct}%
                    </p>
                  </Card>
                )}
              </div>

              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-4 py-3">Product</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3 text-right">Stock Left</th>
                        <th className="px-4 py-3 text-right">Sell Price</th>
                        <th className="px-4 py-3 text-right">Retail Value</th>
                        {isAdmin && <th className="px-4 py-3 text-right">Cost Value</th>}
                        {isAdmin && <th className="px-4 py-3 text-right">Margin</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {stockMetrics.rows.map(({ product: p, qty, retailVal, costVal, potentialProfit, marginPct }) => (
                        <tr key={p.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-medium">
                            {p.name}
                            {p.hsnCode && (
                              <span className="ml-2 text-xs text-muted-foreground">HSN: {p.hsnCode}</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">{p.category}</td>
                          <td className="px-4 py-2.5 text-right">
                            <Badge variant={qty <= 0 ? 'destructive' : qty <= p.minStockAlert ? 'warning' : 'success'}>
                              {qty} {p.unit}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(p.sellingPrice)}</td>
                          <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatINR(retailVal)}</td>
                          {isAdmin && (
                            <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                              {p.costPrice ? formatINR(costVal) : '—'}
                            </td>
                          )}
                          {isAdmin && (
                            <td className="px-4 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                              {marginPct !== null ? `${formatINR(potentialProfit)} (${marginPct}%)` : '—'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'gst' && (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle>GST Slab Summary (CGST + SGST Split)</CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3">GST Slab</th>
                  <th className="px-4 py-3 text-right">Qty Sold</th>
                  <th className="px-4 py-3 text-right">Taxable Value</th>
                  <th className="px-4 py-3 text-right">CGST (50%)</th>
                  <th className="px-4 py-3 text-right">SGST (50%)</th>
                  <th className="px-4 py-3 text-right">Total Tax</th>
                  <th className="px-4 py-3 text-right">Invoice Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {gstSlabs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">
                      No billed items yet.
                    </td>
                  </tr>
                ) : (
                  gstSlabs.map((slab) => (
                    <tr key={slab.rate} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 font-semibold">{slab.rate}% GST</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{slab.items}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(slab.taxable)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(slab.cgst)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(slab.sgst)}</td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums">{formatINR(slab.tax)}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatINR(slab.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
