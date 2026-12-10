import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Download, Eye, Printer, RotateCcw, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { InvoicePrintView } from '@/features/invoices/InvoicePrintView';
import { downloadBillPdf } from '@/features/invoices/pdfGenerator';
import { apiFetch } from '@/lib/api/client';
import { formatINR } from '@/lib/money';
import type { Bill, PaginatedResponse, PaperSize } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

export function BillHistoryPage() {
  const { settings } = useAuth();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [viewBill, setViewBill] = useState<Bill | null>(null);
  const [paperSize, setPaperSize] = useState<PaperSize>(
    settings?.defaultPaperSize ?? '80mm'
  );
  const [cancelTarget, setCancelTarget] = useState<Bill | null>(null);
  const [returnTarget, setReturnTarget] = useState<Bill | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading } = useQuery({
    queryKey: ['bills', debouncedQ, statusFilter, page],
    queryFn: () =>
      apiFetch<PaginatedResponse<Bill>>(
        `/api/bills?q=${encodeURIComponent(debouncedQ)}&status=${statusFilter}&page=${page}&pageSize=12`
      ),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiFetch<Bill>(`/api/bills/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      setCancelTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['bills'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const returnMutation = useMutation({
    mutationFn: ({ id, items }: { id: string; items: { lineId: string; quantity: number }[] }) =>
      apiFetch<Bill>(`/api/bills/${id}/return`, { method: 'POST', body: { items } }),
    onSuccess: () => {
      setReturnTarget(null);
      setReturnQtys({});
      void queryClient.invalidateQueries({ queryKey: ['bills'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const bills = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 12));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by Bill #, Customer name, or Mobile..."
            className="pl-9"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="all">All Status</option>
          <option value="completed">Completed</option>
          <option value="partial_return">Partial Return</option>
          <option value="returned">Returned</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading bills...</div>
        ) : bills.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No bills found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bills.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-semibold">{b.billNumber}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateTime(b.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {b.customerName || 'Walk-in'}
                      {b.customerMobile && (
                        <span className="text-xs text-muted-foreground block">
                          {b.customerMobile}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 uppercase text-xs font-medium">
                      {b.paymentMethod}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          b.status === 'completed'
                            ? 'success'
                            : b.status === 'cancelled'
                            ? 'destructive'
                            : 'warning'
                        }
                      >
                        {b.status.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {formatINR(b.grandTotal)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="View / Reprint"
                          onClick={() => setViewBill(b)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Download PDF"
                          onClick={() => void downloadBillPdf(b, settings, paperSize)}
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                        {b.status !== 'cancelled' && b.status !== 'returned' && (
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Return Items"
                            onClick={() => {
                              setReturnTarget(b);
                              setReturnQtys({});
                            }}
                          >
                            <RotateCcw className="h-4 w-4" />
                          </Button>
                        )}
                        {b.status === 'completed' && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-destructive"
                            title="Cancel Bill"
                            onClick={() => setCancelTarget(b)}
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          Page {page} of {totalPages} ({data?.total ?? 0} bills)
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

      {/* View / Reprint Modal */}
      <Modal
        open={Boolean(viewBill)}
        onClose={() => setViewBill(null)}
        title={viewBill ? `Invoice ${viewBill.billNumber}` : 'Invoice'}
        className="max-w-3xl"
      >
        {viewBill && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex gap-1.5">
                {(['a4', '80mm', '58mm'] as PaperSize[]).map((sz) => (
                  <Button
                    key={sz}
                    size="sm"
                    variant={paperSize === sz ? 'default' : 'outline'}
                    onClick={() => setPaperSize(sz)}
                  >
                    {sz.toUpperCase()}
                  </Button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Reprint
                </Button>
                <Button
                  size="sm"
                  onClick={() => void downloadBillPdf(viewBill, settings, paperSize)}
                >
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </div>
            </div>
            <InvoicePrintView bill={viewBill} settings={settings} paperSize={paperSize} />
          </div>
        )}
      </Modal>

      {/* Return Items Modal */}
      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title={returnTarget ? `Return Items — ${returnTarget.billNumber}` : 'Return Items'}
      >
        {returnTarget && (
          <div className="space-y-4">
            <div className="space-y-2">
              {returnTarget.items.map((li) => {
                const maxReturnable = li.quantity - li.returnedQuantity;
                return (
                  <div
                    key={li.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{li.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Billed: {li.quantity} · Already returned: {li.returnedQuantity}
                      </p>
                    </div>
                    <Input
                      type="number"
                      min={0}
                      max={maxReturnable}
                      value={returnQtys[li.id] ?? 0}
                      onChange={(e) =>
                        setReturnQtys((prev) => ({
                          ...prev,
                          [li.id]: Math.min(maxReturnable, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-20 text-center"
                      disabled={maxReturnable <= 0}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReturnTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={returnMutation.isPending}
                onClick={() => {
                  const items = Object.entries(returnQtys)
                    .filter(([, q]) => q > 0)
                    .map(([lineId, quantity]) => ({ lineId, quantity }));
                  if (items.length > 0) {
                    returnMutation.mutate({ id: returnTarget.id, items });
                  }
                }}
              >
                Confirm Return
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => {
          if (cancelTarget) cancelMutation.mutate(cancelTarget.id);
        }}
        title="Cancel Bill"
        description={`Cancel ${cancelTarget?.billNumber}? Stock quantities will be restored to inventory.`}
        confirmLabel="Cancel Bill"
        loading={cancelMutation.isPending}
      />
    </div>
  );
}
