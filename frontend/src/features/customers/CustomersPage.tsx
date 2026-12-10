import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IndianRupee, Receipt, Search, Users, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { apiFetch } from '@/lib/api/client';
import { formatINR } from '@/lib/money';
import type { Bill, Customer, CustomerLedgerEntry, PaginatedResponse } from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [historyTab, setHistoryTab] = useState<'bills' | 'ledger'>('bills');
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading } = useQuery({
    queryKey: ['customers', debouncedQ, page],
    queryFn: () =>
      apiFetch<PaginatedResponse<Customer>>(
        `/api/customers?q=${encodeURIComponent(debouncedQ)}&page=${page}&pageSize=15`
      ),
  });

  const { data: ledgerData, isLoading: historyLoading } = useQuery({
    queryKey: ['customer-ledger', selectedCustomer?.id],
    queryFn: () =>
      apiFetch<{ entries: CustomerLedgerEntry[]; bills: Bill[] }>(
        `/api/customers/${selectedCustomer!.id}/ledger`
      ),
    enabled: Boolean(selectedCustomer),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ customer: Customer }>(`/api/customers/${selectedCustomer!.id}/payments`, {
        method: 'POST',
        body: { amount: payAmount, notes: payNotes },
      }),
    onSuccess: (res) => {
      setSelectedCustomer(res.customer);
      setPayAmount('');
      setPayNotes('');
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-ledger', res.customer.id] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const customers = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 15));
  const bills = ledgerData?.bills ?? [];
  const entries = ledgerData?.entries ?? [];

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
        <Input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search customer by name or mobile..."
          className="pl-9"
        />
      </div>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading customers...</div>
        ) : customers.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No customers yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3 text-right">Total Spent</th>
                  <th className="px-4 py-3 text-right">Credit Due</th>
                  <th className="px-4 py-3 text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 font-medium flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" />
                      {c.name}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{c.mobile || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium">
                      {formatINR(c.totalSpent)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Badge variant={Number(c.creditBalance) > 0 ? 'warning' : 'success'}>
                        {formatINR(c.creditBalance)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedCustomer(c);
                          setHistoryTab('bills');
                        }}
                      >
                        View Full History
                      </Button>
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
          Page {page} of {totalPages} ({data?.total ?? 0} customers)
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

      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={selectedCustomer ? `${selectedCustomer.name} — Customer History` : 'Customer History'}
        description={selectedCustomer?.mobile || 'Walk-in / No mobile'}
        className="max-w-3xl"
      >
        {selectedCustomer && (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-muted/50 p-3 border border-border">
                <p className="text-xs text-muted-foreground">Total Spent</p>
                <p className="text-lg font-bold tabular-nums">
                  {formatINR(selectedCustomer.totalSpent)}
                </p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3 border border-border">
                <p className="text-xs text-muted-foreground">Total Bills</p>
                <p className="text-lg font-bold tabular-nums">{bills.length}</p>
              </div>
              <div className="rounded-lg bg-muted/50 p-3 border border-border">
                <p className="text-xs text-muted-foreground">Current Credit Due</p>
                <p
                  className={`text-lg font-bold tabular-nums ${
                    Number(selectedCustomer.creditBalance) > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatINR(selectedCustomer.creditBalance)}
                </p>
              </div>
            </div>

            {Number(selectedCustomer.creditBalance) > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/25 p-3">
                <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  Record Udhar / Due Payment
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Amount (₹)"
                    className="w-28 h-9"
                  />
                  <Input
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Note (Cash/UPI)"
                    className="w-36 h-9"
                  />
                  <Button
                    size="sm"
                    disabled={!payAmount || Number(payAmount) <= 0 || payMutation.isPending}
                    onClick={() => payMutation.mutate()}
                  >
                    <IndianRupee className="h-3.5 w-3.5" />
                    Record Payment
                  </Button>
                </div>
              </div>
            )}

            {/* Tabs: All Bills vs Credit Ledger */}
            <div className="flex gap-2 border-b border-border pb-2">
              <button
                type="button"
                onClick={() => setHistoryTab('bills')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  historyTab === 'bills'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                All Bills &amp; Purchases ({bills.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('ledger')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  historyTab === 'ledger'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                Credit Ledger ({entries.length})
              </button>
            </div>

            {historyLoading ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Loading history...</p>
            ) : historyTab === 'bills' ? (
              bills.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  No bills found for this customer.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {bills.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-lg border border-border p-3 bg-card space-y-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{b.billNumber}</span>
                          <span className="text-xs text-muted-foreground ml-2">
                            {formatDateTime(b.createdAt)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="uppercase text-[10px]">
                            {b.paymentMethod}
                          </Badge>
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
                          <span className="font-bold tabular-nums">
                            {formatINR(b.grandTotal)}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground border-t border-border pt-1.5 space-y-0.5">
                        {b.items.map((li) => (
                          <div key={li.id} className="flex justify-between">
                            <span>
                              {li.name} × {li.quantity} {li.unit}
                            </span>
                            <span className="tabular-nums">{formatINR(li.lineTotal)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : entries.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No credit / udhar ledger entries for this customer.
              </p>
            ) : (
              <div className="divide-y divide-border border border-border rounded-lg text-sm max-h-80 overflow-y-auto">
                {entries.map((e) => (
                  <div key={e.id} className="p-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-medium">
                        {e.reference} · {e.type.replace('_', ' ')}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(e.date)} {e.notes ? `· ${e.notes}` : ''}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p
                        className={`font-semibold ${
                          e.amount.startsWith('-') ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      >
                        {e.amount.startsWith('-') ? e.amount : `+${e.amount}`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Bal: {formatINR(e.balanceAfter)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
