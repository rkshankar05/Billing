import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  PauseCircle,
  Plus,
  Printer,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { InvoicePrintView } from '@/features/invoices/InvoicePrintView';
import { downloadBillPdf } from '@/features/invoices/pdfGenerator';
import { useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api/client';
import { calcBillTotals, calcLineTotals, d, formatINR, round2 } from '@/lib/money';
import { idbGet, idbSet } from '@/lib/storage/idb';
import type {
  Bill,
  CartItem,
  Customer,
  DraftCart,
  HeldBill,
  PaginatedResponse,
  PaperSize,
  PaymentMethod,
  Product,
  ProductBatch,
} from '@/lib/types/domain';
import { generateUuid } from '@/lib/utils';
import { HeldBillsModal } from './HeldBillsModal';
import { QuickItemModal } from './QuickItemModal';
import { StockAlertPopup } from '@/features/stock/StockAlertPopup';

const ACTIVE_CART_KEY = 'vyaparbill_active_cart_v1';

function createEmptyCart(): DraftCart {
  return {
    id: 'active_cart',
    idempotencyKey: generateUuid(),
    items: [],
    billDiscountMode: 'amount',
    billDiscountValue: '0',
    customerName: '',
    customerMobile: '',
    paymentMethod: 'cash',
    cashReceived: '',
    notes: '',
    updatedAt: new Date().toISOString(),
  };
}

function selectFefoBatch(batches?: ProductBatch[]): ProductBatch | undefined {
  if (!batches || batches.length === 0) return undefined;
  const today = new Date().toISOString().slice(0, 10);
  const sorted = [...batches]
    .filter((b) => b.quantity > 0)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  return sorted.find((b) => b.expiryDate >= today) ?? sorted[0] ?? batches[0];
}

export function NewBillPage() {
  const { t } = useTranslation();
  const { user, canEditPrice, isAdmin, settings } = useAuth();
  const queryClient = useQueryClient();
  const activeCartKey = `${ACTIVE_CART_KEY}_${user?.shopId ?? user?.id ?? 'default'}`;

  const searchRef = useRef<HTMLInputElement | null>(null);
  const customerRef = useRef<HTMLInputElement | null>(null);
  const qtyRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const [cart, setCart] = useState<DraftCart>(createEmptyCart);
  const [cartLoaded, setCartLoaded] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [quickItemOpen, setQuickItemOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [confirmedBill, setConfirmedBill] = useState<Bill | null>(null);
  const [printPaper, setPrintPaper] = useState<PaperSize>(
    settings?.defaultPaperSize ?? '80mm'
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (settings?.defaultPaperSize) {
      setPrintPaper(settings.defaultPaperSize);
    }
  }, [settings?.defaultPaperSize]);

  // Load unfinished cart from IndexedDB scoped to the active shop
  useEffect(() => {
    let active = true;
    setCartLoaded(false);
    (async () => {
      const saved = await idbGet<DraftCart>(activeCartKey);
      if (active) {
        setCart(saved && saved.idempotencyKey ? saved : createEmptyCart());
        setCartLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeCartKey]);

  // Persist cart to IndexedDB on every change
  useEffect(() => {
    if (!cartLoaded) return;
    void idbSet(activeCartKey, { ...cart, updatedAt: new Date().toISOString() });
  }, [cart, cartLoaded, activeCartKey]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 180);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const [debouncedMobile, setDebouncedMobile] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMobile(cart.customerMobile.trim()), 220);
    return () => clearTimeout(timer);
  }, [cart.customerMobile]);

  const { data: customerLookupResult } = useQuery({
    queryKey: ['billing-customer-lookup', debouncedMobile],
    queryFn: () =>
      apiFetch<PaginatedResponse<Customer>>(
        `/api/customers?q=${encodeURIComponent(debouncedMobile)}&page=1&pageSize=5`
      ),
    enabled: debouncedMobile.length >= 3,
  });

  const matchingCustomers = customerLookupResult?.items ?? [];

  const handleSelectExistingCustomer = (customer: Customer) => {
    setCart((p) => ({
      ...p,
      customerName: customer.name,
      customerMobile: customer.mobile,
    }));
    setSelectedCustomer(customer);
  };

  const { data: searchResult } = useQuery({
    queryKey: ['billing-product-search', user?.shopId, debouncedSearch],
    queryFn: () =>
      apiFetch<PaginatedResponse<Product>>(
        `/api/products?q=${encodeURIComponent(debouncedSearch)}&page=1&pageSize=10`
      ),
    enabled: debouncedSearch.length > 0,
  });

  const { data: heldBills = [] } = useQuery({
    queryKey: ['held-bills'],
    queryFn: () => apiFetch<HeldBill[]>('/api/held-bills'),
  });

  const [invCategory, setInvCategory] = useState('all');
  const [showInvPicker, setShowInvPicker] = useState(true);

  const { data: inventoryBrowse } = useQuery({
    queryKey: ['billing-inventory-browse', user?.shopId, invCategory],
    queryFn: () =>
      apiFetch<PaginatedResponse<Product>>(
        `/api/products?category=${encodeURIComponent(invCategory)}&page=1&pageSize=24`
      ),
    enabled: showInvPicker,
  });

  const { data: fetchedCategories = [] } = useQuery({
    queryKey: ['product-categories', user?.shopId],
    queryFn: () => apiFetch<string[]>('/api/products/categories'),
    enabled: showInvPicker,
  });

  useEffect(() => {
    if (invCategory !== 'all' && !fetchedCategories.includes(invCategory)) {
      setInvCategory('all');
    }
  }, [invCategory, fetchedCategories]);

  const inventoryQuickItems = inventoryBrowse?.items ?? [];
  const categories = useMemo(() => ['all', ...fetchedCategories], [fetchedCategories]);

  const searchItems = searchResult?.items ?? [];

  const inventoryMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of inventoryQuickItems) {
      map.set(p.id, p);
    }
    for (const p of searchItems) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return map;
  }, [inventoryQuickItems, searchItems]);

  // Reflect live inventory updates (name, price, GST, HSN, stock) into ongoing cart items
  useEffect(() => {
    if (!cartLoaded || inventoryQuickItems.length === 0) return;
    setCart((prev) => {
      let changed = false;
      const nextItems = prev.items.map((it) => {
        if (!it.productId || it.isQuickItem) return it;
        const latest = inventoryMap.get(it.productId);
        if (!latest) return it;
        const nextPrice = it.priceOverridden ? it.unitPrice : latest.sellingPrice;
        const nextQty =
          latest.stockQty > 0 && it.quantity > latest.stockQty ? latest.stockQty : it.quantity;
        if (
          it.name !== latest.name ||
          it.unit !== latest.unit ||
          it.taxPercent !== latest.taxPercent ||
          it.hsnCode !== latest.hsnCode ||
          it.unitPrice !== nextPrice ||
          it.quantity !== nextQty
        ) {
          changed = true;
          return {
            ...it,
            name: latest.name,
            unit: latest.unit,
            taxPercent: latest.taxPercent,
            hsnCode: latest.hsnCode,
            unitPrice: nextPrice,
            quantity: nextQty,
          };
        }
        return it;
      });
      return changed ? { ...prev, items: nextItems } : prev;
    });
  }, [cartLoaded, inventoryQuickItems, inventoryMap]);

  const addProductToCart = useCallback((product: Product, focusQty = true) => {
    if (product.stockQty <= 0) {
      setSaveError(`${product.name} is out of stock (0 ${product.unit} available).`);
      return;
    }

    const chosenBatch = product.hasBatches ? selectFefoBatch(product.batches) : undefined;
    let targetLineId = '';
    let stockBlocked = false;

    setCart((prev) => {
      const totalExistingQty = prev.items
        .filter((it) => it.productId === product.id)
        .reduce((sum, it) => sum + it.quantity, 0);

      if (totalExistingQty + 1 > product.stockQty) {
        stockBlocked = true;
        return prev;
      }

      const existing = prev.items.find(
        (it) =>
          it.productId === product.id &&
          (it.batchId ?? '') === (chosenBatch?.id ?? '')
      );
      if (existing) {
        targetLineId = existing.lineId;
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.lineId === existing.lineId ? { ...it, quantity: it.quantity + 1 } : it
          ),
        };
      }
      const lineId = generateUuid();
      targetLineId = lineId;
      const newItem: CartItem = {
        lineId,
        productId: product.id,
        name: product.name,
        hsnCode: product.hsnCode,
        unit: product.unit,
        quantity: 1,
        unitPrice: product.sellingPrice,
        taxPercent: product.taxPercent,
        discountMode: 'amount',
        discountValue: '0',
        batchId: chosenBatch?.id,
        batchNo: chosenBatch?.batchNo,
        expiryDate: chosenBatch?.expiryDate,
      };
      return { ...prev, items: [...prev.items, newItem] };
    });

    if (stockBlocked) {
      setSaveError(
        `Cannot add more ${product.name}: only ${product.stockQty} ${product.unit} available in inventory.`
      );
      return;
    }
    setSaveError(null);

    setSearchTerm('');
    setDropdownOpen(false);
    setHighlightedIdx(0);

    if (focusQty) {
      setTimeout(() => {
        const el = qtyRefs.current.get(targetLineId);
        if (el) {
          el.focus();
          el.select();
        }
      }, 20);
    }
  }, []);

  const taxInclusive = settings?.taxInclusive ?? true;
  const totals = useMemo(
    () =>
      calcBillTotals({
        lines: cart.items.map((it) => ({
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          discountMode: it.discountMode,
          discountValue: it.discountValue,
          taxPercent: it.taxPercent,
          taxInclusive: it.taxInclusive ?? taxInclusive,
        })),
        billDiscountMode: cart.billDiscountMode,
        billDiscountValue: cart.billDiscountValue,
      }),
    [cart.items, cart.billDiscountMode, cart.billDiscountValue, taxInclusive]
  );

  const grandTotalNum = Number(totals.grandTotal);
  const cashRecvNum = Number(cart.cashReceived || 0);
  const changeDue =
    cart.paymentMethod === 'cash' && cart.cashReceived !== ''
      ? round2(d(Math.max(0, cashRecvNum - grandTotalNum)))
      : '0.00';

  const saveBillMutation = useMutation({
    mutationFn: async () => {
      if (cart.items.length === 0) {
        throw new Error('Add at least one item before saving the bill.');
      }
      if (
        cart.paymentMethod === 'credit' &&
        (!cart.customerName.trim() || !cart.customerMobile.trim())
      ) {
        customerRef.current?.focus();
        throw new Error(t('billing.customerRequiredCredit'));
      }

      return apiFetch<Bill>('/api/bills', {
        method: 'POST',
        headers: {
          'Idempotency-Key': cart.idempotencyKey,
        },
        body: {
          idempotencyKey: cart.idempotencyKey,
          items: cart.items,
          billDiscountMode: cart.billDiscountMode,
          billDiscountValue: cart.billDiscountValue,
          customerId: cart.customerId,
          customerName: cart.customerName,
          customerMobile: cart.customerMobile,
          paymentMethod: cart.paymentMethod,
          cashReceived: cart.cashReceived || totals.grandTotal,
          notes: cart.notes,
        },
      });
    },
    onSuccess: (bill) => {
      setSaveError(null);
      setConfirmedBill(bill);
      setPrintPaper(settings?.defaultPaperSize ?? '80mm');
      setCart(createEmptyCart());
      setSelectedCustomer(null);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-product-search'] });
      void queryClient.invalidateQueries({ queryKey: ['bills'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-customer-lookup'] });
    },
    onError: (err) => {
      // Keep exact cart & idempotencyKey so user can safely retry
      setSaveError(err instanceof Error ? err.message : 'Failed to save bill');
    },
  });

  const holdMutation = useMutation({
    mutationFn: async () => {
      if (cart.items.length === 0) return;
      const held: HeldBill = {
        id: generateUuid(),
        label: cart.customerName.trim() || `Held (${cart.items.length} items)`,
        cart,
        heldAt: new Date().toISOString(),
      };
      await apiFetch('/api/held-bills', { method: 'POST', body: held });
    },
    onSuccess: () => {
      setCart(createEmptyCart());
      setSelectedCustomer(null);
      void queryClient.invalidateQueries({ queryKey: ['held-bills'] });
      searchRef.current?.focus();
    },
  });

  const deleteHeldMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/held-bills/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['held-bills'] }),
  });

  // Global keyboard shortcuts for New Bill
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (cart.items.length > 0) holdMutation.mutate();
        else setHeldModalOpen(true);
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (!saveBillMutation.isPending && cart.items.length > 0) {
          saveBillMutation.mutate();
        }
      } else if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart.items.length, holdMutation, saveBillMutation]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((i) => Math.min(searchItems.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = searchTerm.trim();
      if (!q) return;
      // Barcode exact match check first
      const exactBarcode = searchItems.find(
        (p) => p.barcode === q || p.isbn === q
      );
      if (exactBarcode) {
        addProductToCart(exactBarcode, false);
        return;
      }
      const picked = searchItems[highlightedIdx] ?? searchItems[0];
      if (picked) {
        addProductToCart(picked, true);
      }
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const maxCashierDisc = settings?.cashierMaxDiscountPct ?? 10;

  return (
    <div className="grid lg:grid-cols-12 gap-4 items-start">
      {/* Left: Search & Cart Table */}
      <div className="lg:col-span-8 space-y-4">
        {/* Search Bar + Quick Actions */}
        <Card className="p-3">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3.5" />
              <Input
                ref={searchRef}
                autoFocus
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setDropdownOpen(true);
                  setHighlightedIdx(0);
                }}
                onFocus={() => setDropdownOpen(true)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t('billing.searchPlaceholder')}
                className="pl-9 h-11 text-base"
              />

              {/* Search Dropdown */}
              {dropdownOpen && debouncedSearch.length > 0 && (
                <div className="absolute left-0 right-0 top-12 z-30 rounded-xl border border-border bg-popover shadow-xl max-h-72 overflow-y-auto">
                  {searchItems.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground flex items-center justify-between">
                      <span>No matching products found.</span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDropdownOpen(false);
                          setQuickItemOpen(true);
                        }}
                      >
                        Add as Quick Item
                      </Button>
                    </div>
                  ) : (
                    searchItems.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addProductToCart(p, true)}
                        className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 border-b border-border last:border-0 cursor-pointer ${
                          idx === highlightedIdx ? 'bg-primary/10' : 'hover:bg-muted/50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-sm truncate">{p.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Stock: {p.stockQty} {p.unit}
                            {p.barcode ? ` · ${p.barcode}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-sm tabular-nums">
                            {formatINR(p.sellingPrice)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            GST {p.taxPercent}%
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setQuickItemOpen(true)}
            >
              <Plus className="h-4 w-4" />
              {t('billing.quickItem')}
            </Button>

            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setHeldModalOpen(true)}
            >
              <Clock className="h-4 w-4" />
              {t('billing.resumeHeld')} ({heldBills.length})
            </Button>

            <StockAlertPopup context="billing" />
          </div>
        </Card>

        {/* Cart Items Table */}
        <Card className="overflow-hidden">
          {cart.items.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-muted-foreground">{t('billing.emptyCart')}</p>
              <p className="text-xs text-muted-foreground">
                Shortcuts: <kbd className="px-1.5 py-0.5 border rounded">F2</kbd> Search ·{' '}
                <kbd className="px-1.5 py-0.5 border rounded">F4</kbd> Customer ·{' '}
                <kbd className="px-1.5 py-0.5 border rounded">F8</kbd> Hold ·{' '}
                <kbd className="px-1.5 py-0.5 border rounded">F9</kbd> Save Bill
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2.5">Item</th>
                    <th className="px-3 py-2.5 w-24">Qty</th>
                    <th className="px-3 py-2.5 w-28 text-right">Price (₹)</th>
                    <th className="px-3 py-2.5 w-28">Disc</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-2 py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cart.items.map((item) => {
                    const itemTaxInclusive = item.taxInclusive ?? taxInclusive;
                    const lineRes = calcLineTotals({
                      unitPrice: item.unitPrice,
                      quantity: item.quantity,
                      discountMode: item.discountMode,
                      discountValue: item.discountValue,
                      taxPercent: item.taxPercent,
                      taxInclusive: itemTaxInclusive,
                    });
                    const isExpired = Boolean(item.expiryDate && item.expiryDate < todayStr);
                    const invProduct = item.productId ? inventoryMap.get(item.productId) : undefined;
                    const maxStock = invProduct?.stockQty;

                    return (
                      <tr key={item.lineId} className="hover:bg-muted/20">
                        <td className="px-3 py-2.5">
                          <div className="font-medium">{item.name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-xs text-muted-foreground">
                            <span>GST {item.taxPercent}%</span>
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => ({
                                  ...prev,
                                  items: prev.items.map((it) =>
                                    it.lineId === item.lineId
                                      ? { ...it, taxInclusive: !itemTaxInclusive }
                                      : it
                                  ),
                                }))
                              }
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                                itemTaxInclusive
                                  ? 'bg-muted border-input text-foreground'
                                  : 'bg-primary/10 border-primary/40 text-primary'
                              }`}
                              title="Toggle per-item price includes or excludes GST"
                            >
                              {itemTaxInclusive ? 'Incl. GST' : 'Excl. GST'}
                            </button>
                            {maxStock !== undefined && (
                              <span className={maxStock <= 0 ? 'text-destructive font-medium' : ''}>
                                · Stock: {maxStock} {item.unit}
                              </span>
                            )}
                            {item.batchNo && (
                              <Badge variant={isExpired ? 'destructive' : 'secondary'}>
                                Batch {item.batchNo} (Exp {item.expiryDate})
                              </Badge>
                            )}
                            {isExpired && (
                              <span className="text-destructive flex items-center gap-0.5 font-medium">
                                <AlertTriangle className="h-3 w-3" />
                                {t('billing.expiredWarning')}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <Input
                            ref={(el) => {
                              if (el) qtyRefs.current.set(item.lineId, el);
                              else qtyRefs.current.delete(item.lineId);
                            }}
                            type="number"
                            min={1}
                            max={maxStock !== undefined && maxStock > 0 ? maxStock : undefined}
                            value={item.quantity}
                            onChange={(e) => {
                              let qty = Math.max(1, Number(e.target.value) || 1);
                              if (maxStock !== undefined) {
                                if (maxStock <= 0) {
                                  setSaveError(`${item.name} is out of stock.`);
                                  return;
                                }
                                if (qty > maxStock) {
                                  qty = maxStock;
                                  setSaveError(
                                    `Only ${maxStock} ${item.unit} of ${item.name} available in inventory.`
                                  );
                                } else {
                                  setSaveError(null);
                                }
                              }
                              setCart((prev) => ({
                                ...prev,
                                items: prev.items.map((it) =>
                                  it.lineId === item.lineId ? { ...it, quantity: qty } : it
                                ),
                              }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                searchRef.current?.focus();
                              }
                            }}
                            className="h-9 w-20 text-center font-semibold tabular-nums"
                          />
                        </td>

                        <td className="px-3 py-2.5 text-right">
                          {canEditPrice ? (
                            <Input
                              type="number"
                              step="0.01"
                              value={item.unitPrice}
                              onChange={(e) =>
                                setCart((prev) => ({
                                  ...prev,
                                  items: prev.items.map((it) =>
                                    it.lineId === item.lineId
                                      ? { ...it, unitPrice: e.target.value, priceOverridden: true }
                                      : it
                                  ),
                                }))
                              }
                              className="h-9 w-24 text-right tabular-nums ml-auto"
                            />
                          ) : (
                            <span className="font-medium tabular-nums">
                              {formatINR(item.unitPrice)}
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={item.discountValue}
                              onChange={(e) => {
                                let val = e.target.value;
                                if (
                                  !isAdmin &&
                                  item.discountMode === 'percent' &&
                                  Number(val) > maxCashierDisc
                                ) {
                                  val = String(maxCashierDisc);
                                }
                                setCart((prev) => ({
                                  ...prev,
                                  items: prev.items.map((it) =>
                                    it.lineId === item.lineId
                                      ? { ...it, discountValue: val }
                                      : it
                                  ),
                                }));
                              }}
                              className="h-9 w-16 text-right tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => ({
                                  ...prev,
                                  items: prev.items.map((it) =>
                                    it.lineId === item.lineId
                                      ? {
                                          ...it,
                                          discountMode:
                                            it.discountMode === 'amount' ? 'percent' : 'amount',
                                          discountValue: '0',
                                        }
                                      : it
                                  ),
                                }))
                              }
                              className="h-9 px-2 rounded border border-input text-xs font-medium hover:bg-accent cursor-pointer"
                            >
                              {item.discountMode === 'amount' ? '₹' : '%'}
                            </button>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                          {formatINR(lineRes.lineTotal)}
                        </td>

                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => ({
                                ...prev,
                                items: prev.items.filter((it) => it.lineId !== item.lineId),
                              }))
                            }
                            className="p-1.5 rounded text-muted-foreground hover:text-destructive cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Direct Select from Inventory */}
        <Card className="p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Select from Inventory</span>
              <span className="text-xs text-muted-foreground">Click any item to add</span>
            </div>
            <button
              type="button"
              onClick={() => setShowInvPicker((v) => !v)}
              className="text-xs font-medium text-primary hover:underline cursor-pointer"
            >
              {showInvPicker ? 'Hide' : 'Show'}
            </button>
          </div>

          {showInvPicker && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setInvCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      invCategory === cat
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {cat === 'all' ? 'All Items' : cat}
                  </button>
                ))}
              </div>

              {inventoryQuickItems.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">No products in this category.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-1">
                  {inventoryQuickItems.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={p.stockQty <= 0}
                      onClick={() => addProductToCart(p, false)}
                      className={`text-left rounded-lg border border-border bg-card p-2.5 transition-colors flex flex-col justify-between gap-1.5 ${
                        p.stockQty <= 0
                          ? 'opacity-50 cursor-not-allowed'
                          : 'hover:border-primary hover:bg-primary/5 cursor-pointer'
                      }`}
                    >
                      <p className="font-medium text-xs line-clamp-2 leading-snug">{p.name}</p>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-xs tabular-nums text-primary">
                          {formatINR(p.sellingPrice)}
                        </span>
                        <Badge
                          variant={
                            p.stockQty <= 0
                              ? 'destructive'
                              : p.stockQty <= p.minStockAlert
                              ? 'warning'
                              : 'secondary'
                          }
                          className="text-[10px] px-1.5 py-0"
                        >
                          {p.stockQty} {p.unit}
                        </Badge>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      {/* Right: Customer, Payment & Grand Total */}
      <div className="lg:col-span-4 space-y-4">
        {/* Customer Card */}
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold flex items-center gap-1.5">
              <User className="h-4 w-4 text-primary" />
              {t('billing.customerSection')}
            </span>
            {cart.paymentMethod === 'credit' && (
              <Badge variant="warning">Required for Credit</Badge>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              ref={customerRef}
              value={cart.customerName}
              onChange={(e) => {
                setSelectedCustomer(null);
                setCart((p) => ({ ...p, customerName: e.target.value }));
              }}
              placeholder={t('billing.customerName')}
            />
            <Input
              value={cart.customerMobile}
              onChange={(e) => {
                setSelectedCustomer(null);
                setCart((p) => ({ ...p, customerMobile: e.target.value }));
              }}
              placeholder={t('billing.customerMobile')}
            />
          </div>
          {selectedCustomer && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-emerald-700 dark:text-emerald-300 truncate">
                  {selectedCustomer.name} ({selectedCustomer.mobile})
                </p>
                <p className="text-muted-foreground">
                  Spent: {formatINR(selectedCustomer.totalSpent)} · Due: {formatINR(selectedCustomer.creditBalance)}
                  {selectedCustomer.address ? ` · ${selectedCustomer.address}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomer(null);
                  setCart((p) => ({ ...p, customerName: '', customerMobile: '' }));
                }}
                className="text-muted-foreground hover:text-foreground shrink-0 underline"
              >
                Clear
              </button>
            </div>
          )}
          {!selectedCustomer && debouncedMobile.length >= 3 && matchingCustomers.length > 0 && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-1.5">
              <p className="text-[11px] font-semibold text-primary px-1">
                Existing customer found — click to select all data:
              </p>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {matchingCustomers.map((c) => {
                  const isExact = c.mobile.trim() === cart.customerMobile.trim();
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectExistingCustomer(c)}
                      className="w-full text-left rounded-md border border-border bg-card hover:bg-muted/70 px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium truncate">{c.name}</span>
                          {isExact && (
                            <Badge variant="success" className="text-[10px] py-0 px-1.5">
                              Exact Match
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {c.mobile} · Spent {formatINR(c.totalSpent)}
                          {Number(c.creditBalance) > 0 ? ` · Due ${formatINR(c.creditBalance)}` : ''}
                          {c.address ? ` · ${c.address}` : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-primary shrink-0">
                        Select
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        {/* Totals & Payment Card */}
        <Card className="p-4 space-y-4">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('billing.subtotal')}</span>
              <span className="tabular-nums font-medium">{formatINR(totals.itemsSubtotal)}</span>
            </div>
            {Number(totals.itemDiscountTotal) > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>{t('billing.itemDiscounts')}</span>
                <span className="tabular-nums">-{formatINR(totals.itemDiscountTotal)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t('billing.billDiscount')}</span>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cart.billDiscountValue}
                  onChange={(e) => {
                    let val = e.target.value;
                    if (
                      !isAdmin &&
                      cart.billDiscountMode === 'percent' &&
                      Number(val) > maxCashierDisc
                    ) {
                      val = String(maxCashierDisc);
                    }
                    setCart((p) => ({ ...p, billDiscountValue: val }));
                  }}
                  className="h-8 w-20 text-right tabular-nums"
                />
                <button
                  type="button"
                  onClick={() =>
                    setCart((p) => ({
                      ...p,
                      billDiscountMode: p.billDiscountMode === 'amount' ? 'percent' : 'amount',
                      billDiscountValue: '0',
                    }))
                  }
                  className="h-8 px-2 rounded border border-input text-xs font-medium hover:bg-accent cursor-pointer"
                >
                  {cart.billDiscountMode === 'amount' ? '₹' : '%'}
                </button>
              </div>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('billing.taxTotal')}</span>
              <span className="tabular-nums">{formatINR(totals.taxTotal)}</span>
            </div>
          </div>

          <div className="rounded-xl bg-primary/10 border border-primary/20 p-4 text-center">
            <p className="text-xs uppercase tracking-wider font-semibold text-primary">
              {t('billing.grandTotal')}
            </p>
            <p className="text-4xl font-extrabold tabular-nums tracking-tight mt-1">
              {formatINR(totals.grandTotal)}
            </p>
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('billing.paymentMethod')}
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['cash', 'upi', 'card', 'credit'] as PaymentMethod[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCart((p) => ({ ...p, paymentMethod: mode }))}
                  className={`h-10 rounded-lg border text-xs font-semibold uppercase cursor-pointer transition-colors ${
                    cart.paymentMethod === mode
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-input hover:bg-accent'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {cart.paymentMethod === 'cash' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <label className="text-xs font-medium">{t('billing.cashReceived')}</label>
                <Input
                  type="number"
                  step="0.01"
                  value={cart.cashReceived}
                  onChange={(e) => setCart((p) => ({ ...p, cashReceived: e.target.value }))}
                  placeholder={totals.grandTotal}
                  className="h-10 font-semibold tabular-nums"
                />
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-2 flex flex-col justify-center">
                <span className="text-[11px] text-muted-foreground">{t('billing.changeDue')}</span>
                <span className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatINR(changeDue)}
                </span>
              </div>
            </div>
          )}

          {saveError && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
              {saveError}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <Button
              size="lg"
              variant="success"
              className="w-full h-13 text-base"
              disabled={cart.items.length === 0 || saveBillMutation.isPending}
              onClick={() => saveBillMutation.mutate()}
            >
              {saveBillMutation.isPending ? t('billing.savingBill') : t('billing.saveBill')}
            </Button>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={cart.items.length === 0 || holdMutation.isPending}
                onClick={() => holdMutation.mutate()}
              >
                <PauseCircle className="h-4 w-4" />
                {t('billing.holdBill')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={cart.items.length === 0}
                onClick={() => {
                  setCart(createEmptyCart());
                  setSelectedCustomer(null);
                }}
              >
                Clear Cart
              </Button>
            </div>
          </div>

          <p className="text-[11px] text-center text-muted-foreground">
            {t('billing.savedLocally')} · Key: {cart.idempotencyKey.slice(0, 8)}
          </p>
        </Card>
      </div>

      <QuickItemModal
        open={quickItemOpen}
        onClose={() => setQuickItemOpen(false)}
        onAdd={(item) => setCart((p) => ({ ...p, items: [...p.items, item] }))}
      />

      <HeldBillsModal
        open={heldModalOpen}
        onClose={() => setHeldModalOpen(false)}
        heldBills={heldBills}
        onResume={(held) => {
          setCart(held.cart);
          deleteHeldMutation.mutate(held.id);
        }}
        onDelete={(id) => deleteHeldMutation.mutate(id)}
      />

      {/* Confirmed Bill + Print / PDF Modal */}
      <Modal
        open={Boolean(confirmedBill)}
        onClose={() => setConfirmedBill(null)}
        title={t('billing.billSuccess')}
        description={confirmedBill ? `Bill #${confirmedBill.billNumber} confirmed by server` : ''}
        className="max-w-3xl"
      >
        {confirmedBill && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-1.5 text-emerald-600 font-medium text-sm">
                <CheckCircle2 className="h-5 w-5" />
                <span>Total: {formatINR(confirmedBill.grandTotal)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['a4', '80mm', '58mm'] as PaperSize[]).map((sz) => (
                  <Button
                    key={sz}
                    size="sm"
                    variant={printPaper === sz ? 'default' : 'outline'}
                    onClick={() => setPrintPaper(sz)}
                  >
                    {sz.toUpperCase()}
                  </Button>
                ))}
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void downloadBillPdf(confirmedBill, settings, printPaper)}
                >
                  <Download className="h-4 w-4" />
                  {t('billing.downloadPdf')}
                </Button>
              </div>
            </div>

            <InvoicePrintView
              bill={confirmedBill}
              settings={settings}
              paperSize={printPaper}
            />

            <div className="flex justify-end no-print">
              <Button
                size="lg"
                onClick={() => {
                  setConfirmedBill(null);
                  searchRef.current?.focus();
                }}
              >
                {t('billing.startNextBill')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
