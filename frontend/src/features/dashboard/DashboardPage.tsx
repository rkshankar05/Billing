import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarClock,
  IndianRupee,
  PackageX,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { apiFetch } from '@/lib/api/client';
import { d, formatINR, round2 } from '@/lib/money';
import type { DashboardSummary } from '@/lib/types/domain';
import { formatDate, formatDateTime } from '@/lib/utils';

export function DashboardPage() {
  const { isAdmin } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch<DashboardSummary>('/api/dashboard'),
  });

  if (isLoading) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">Loading dashboard...</Card>;
  }
  if (error || !data) {
    return (
      <Card className="p-8 text-center text-sm text-destructive">
        {error instanceof Error ? error.message : 'Failed to load dashboard'}
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>Today&apos;s Sales</span>
            <IndianRupee className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-bold tabular-nums mt-2">{formatINR(data.todaySales)}</p>
          <p className="text-xs text-muted-foreground mt-1">{data.todayBillCount} bill(s) today</p>
        </Card>

        {isAdmin && data.todayGrossProfit !== undefined && (
          <Card className="p-4">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>Today&apos;s Gross Profit</span>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-bold tabular-nums mt-2 text-emerald-600 dark:text-emerald-400">
              {formatINR(data.todayGrossProfit)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {d(data.todaySales).gt(0)
                ? `${round2(d(data.todayGrossProfit).div(d(data.todaySales)).mul(100))}% margin · Admin only`
                : 'Admin only'}
            </p>
          </Card>
        )}

        {isAdmin && data.totalStockValue !== undefined && (
          <Card className="p-4">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>Total Stock Value</span>
              <Receipt className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="text-2xl font-bold tabular-nums mt-2">{formatINR(data.totalStockValue)}</p>
            <p className="text-xs text-muted-foreground mt-1">At cost / valuation</p>
          </Card>
        )}

        <Card className="p-4">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>Customer Dues (Udhar)</span>
            <Wallet className="h-4 w-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold tabular-nums mt-2 text-amber-600 dark:text-amber-400">
            {formatINR(data.totalCustomerDues)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">Pending credit balance</p>
        </Card>
      </div>

      {/* 2 Simple Charts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Last 7 Days Sales (₹)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.salesTrend7d}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="sales" fill="#4338ca" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales by Payment Mode (₹)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.paymentBreakdown}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="method" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="amount" fill="#059669" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Alerts: Low, Out, Expiring */}
      <div className="grid md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertCircle className="h-4 w-4 text-amber-500" />
              Low Stock ({data.lowStockItems.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.lowStockItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">All items well stocked.</p>
            ) : (
              data.lowStockItems.slice(0, 5).map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span className="truncate pr-2">{p.name}</span>
                  <Badge variant="warning">
                    {p.stockQty} {p.unit}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <PackageX className="h-4 w-4 text-destructive" />
              Out of Stock ({data.outOfStockItems.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.outOfStockItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">No out-of-stock items.</p>
            ) : (
              data.outOfStockItems.slice(0, 5).map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span className="truncate pr-2">{p.name}</span>
                  <Badge variant="destructive">0 {p.unit}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <CalendarClock className="h-4 w-4 text-amber-500" />
              Expiring Soon ({data.expiringSoonItems.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {data.expiringSoonItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">No batches expiring within 45 days.</p>
            ) : (
              data.expiringSoonItems.slice(0, 5).map((e) => (
                <div key={`${e.productId}-${e.batchNo}`} className="flex justify-between">
                  <span className="truncate pr-2">
                    {e.productName} ({e.batchNo})
                  </span>
                  <Badge variant="warning">{formatDate(e.expiryDate)}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Bills */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Bills</CardTitle>
        </CardHeader>
        <CardContent>
          {data.recentBills.length === 0 ? (
            <p className="text-sm text-muted-foreground">No bills recorded yet.</p>
          ) : (
            <div className="divide-y divide-border text-sm">
              {data.recentBills.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {b.billNumber} · {b.customerName || 'Walk-in'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(b.createdAt)} · {b.paymentMethod.toUpperCase()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold tabular-nums">{formatINR(b.grandTotal)}</p>
                    <Badge variant={b.status === 'completed' ? 'success' : 'warning'}>
                      {b.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
