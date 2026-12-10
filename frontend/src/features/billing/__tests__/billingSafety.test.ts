import { beforeEach, describe, expect, it } from 'vitest';
import { apiFetch } from '@/lib/api/client';
import { resetMockDb } from '@/lib/api/mockRouter';
import { idbGet, idbSet } from '@/lib/storage/idb';
import type { Bill, DraftCart, PaginatedResponse, Product } from '@/lib/types/domain';

describe('Bill safety, idempotency, and role isolation', () => {
  beforeEach(async () => {
    await resetMockDb();
  });

  it('persists unfinished carts in IndexedDB across reads', async () => {
    const draft: DraftCart = {
      id: 'active_cart',
      idempotencyKey: 'test-key-123',
      items: [
        {
          lineId: 'l-1',
          productId: 'p-3',
          name: 'Classmate Long Notebook 172 Pages',
          unit: 'pcs',
          quantity: 3,
          unitPrice: '65.00',
          taxPercent: '12',
          discountMode: 'amount',
          discountValue: '0',
        },
      ],
      billDiscountMode: 'amount',
      billDiscountValue: '0',
      customerName: '',
      customerMobile: '',
      paymentMethod: 'cash',
      cashReceived: '200',
      notes: '',
      updatedAt: new Date().toISOString(),
    };

    await idbSet('test_cart', draft);
    const loaded = await idbGet<DraftCart>('test_cart');
    expect(loaded?.idempotencyKey).toBe('test-key-123');
    expect(loaded?.items).toHaveLength(1);
    expect(loaded?.items[0]?.quantity).toBe(3);
  });

  it('deduplicates bill creation when retrying with the same Idempotency-Key', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'password' },
    });

    const payload = {
      idempotencyKey: 'idemp-retry-001',
      items: [
        {
          productId: 'p-3',
          name: 'Classmate Long Notebook 172 Pages',
          unit: 'pcs',
          quantity: 2,
          unitPrice: '65.00',
          taxPercent: '12',
          discountMode: 'amount' as const,
          discountValue: '0',
        },
      ],
      billDiscountMode: 'amount' as const,
      billDiscountValue: '0',
      customerName: '',
      customerMobile: '',
      paymentMethod: 'cash' as const,
      cashReceived: '150',
    };

    const first = await apiFetch<Bill>('/api/bills', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'idemp-retry-001' },
      body: payload,
    });
    const second = await apiFetch<Bill>('/api/bills', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'idemp-retry-001' },
      body: payload,
    });

    expect(second.id).toBe(first.id);
    expect(second.billNumber).toBe(first.billNumber);

    const prods = await apiFetch<PaginatedResponse<Product>>('/api/products?q=Classmate');
    // Initial stock 120, deducted only once (2 units) -> 118
    expect(prods.items[0]?.stockQty).toBe(118);
  });

  it('strips costPrice and grossProfit for Cashier role', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'cashier', password: 'password' },
    });

    const prods = await apiFetch<PaginatedResponse<Product>>('/api/products?page=1&pageSize=5');
    expect(prods.items.length).toBeGreaterThan(0);
    expect(prods.items[0]?.costPrice).toBeUndefined();

    const bills = await apiFetch<PaginatedResponse<Bill>>('/api/bills?page=1&pageSize=5');
    expect(bills.items.length).toBeGreaterThan(0);
    expect(bills.items[0]?.grossProfit).toBeUndefined();
  });
});
