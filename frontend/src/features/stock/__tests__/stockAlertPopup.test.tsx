import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '@/features/auth/AuthContext';
import { NewBillPage } from '@/features/billing/NewBillPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { apiFetch } from '@/lib/api/client';
import { resetMockDb } from '@/lib/api/mockRouter';
import {
  DEFAULT_STOCK_ALERT_PREFS,
  getLowAndOutOfStockProducts,
  getStockAlertPreferences,
  getStockAlertTracker,
  recordStockAlertShown,
  resetStockAlertTracker,
  saveStockAlertPreferences,
  shouldTriggerStockAlert,
} from '../stockAlertPrefs';

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>
  );
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Stock Alert Popup & Customization', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    await resetMockDb();
  });

  it('enforces maxAlerts, frequencyMinutes, and daily reset in stockAlertPrefs', () => {
    const scope = 'shop-1_user-1';
    const day1 = new Date('2026-12-11T10:00:00').getTime();

    expect(getStockAlertPreferences(scope)).toEqual(DEFAULT_STOCK_ALERT_PREFS);

    const prefs = saveStockAlertPreferences(scope, {
      enabled: true,
      maxAlerts: 2,
      frequencyMinutes: 10,
    });
    expect(prefs).toEqual({ enabled: true, maxAlerts: 2, frequencyMinutes: 10 });

    // 1st alert: never shown before -> should trigger
    let tracker = getStockAlertTracker(scope, day1);
    expect(shouldTriggerStockAlert(prefs, tracker, 3, day1)).toBe(true);
    tracker = recordStockAlertShown(scope, day1);
    expect(tracker.shownCount).toBe(1);

    // 5 minutes later (< 10m frequency) -> should NOT trigger
    expect(shouldTriggerStockAlert(prefs, tracker, 3, day1 + 5 * 60_000)).toBe(false);

    // 10 minutes later -> should trigger 2nd time
    expect(shouldTriggerStockAlert(prefs, tracker, 3, day1 + 10 * 60_000)).toBe(true);
    tracker = recordStockAlertShown(scope, day1 + 10 * 60_000);
    expect(tracker.shownCount).toBe(2);

    // 30 minutes later -> maxAlerts (2) reached -> should NOT trigger
    expect(shouldTriggerStockAlert(prefs, tracker, 3, day1 + 40 * 60_000)).toBe(false);

    // Unlimited (0) allows triggering after frequency elapses
    const unlimitedPrefs = saveStockAlertPreferences(scope, {
      enabled: true,
      maxAlerts: 0,
      frequencyMinutes: 10,
    });
    expect(shouldTriggerStockAlert(unlimitedPrefs, tracker, 3, day1 + 25 * 60_000)).toBe(true);

    // Next day resets count to 0
    const day2 = new Date('2026-12-12T09:00:00').getTime();
    const day2Tracker = getStockAlertTracker(scope, day2);
    expect(day2Tracker.shownCount).toBe(0);
    expect(shouldTriggerStockAlert(prefs, day2Tracker, 3, day2)).toBe(true);

    // Disabled -> never triggers
    const disabledPrefs = saveStockAlertPreferences(scope, {
      enabled: false,
      maxAlerts: 5,
      frequencyMinutes: 5,
    });
    expect(shouldTriggerStockAlert(disabledPrefs, day2Tracker, 3, day2)).toBe(false);

    // Reset helper clears count
    recordStockAlertShown(scope, day2);
    expect(resetStockAlertTracker(scope, day2).shownCount).toBe(0);
  });

  it('filters out-of-stock and low-stock items accurately', () => {
    const result = getLowAndOutOfStockProducts([
      {
        id: '1',
        name: 'Zero Item',
        sellingPrice: '100',
        stockQty: 0,
        minStockAlert: 5,
        unit: 'pcs',
        category: 'General',
        productType: 'General',
        taxPercent: '0',
        updatedAt: '',
      },
      {
        id: '2',
        name: 'Low Item',
        sellingPrice: '50',
        stockQty: 3,
        minStockAlert: 5,
        unit: 'pcs',
        category: 'General',
        productType: 'General',
        taxPercent: '0',
        updatedAt: '',
      },
      {
        id: '3',
        name: 'Healthy Item',
        sellingPrice: '80',
        stockQty: 20,
        minStockAlert: 5,
        unit: 'pcs',
        category: 'General',
        productType: 'General',
        taxPercent: '0',
        updatedAt: '',
      },
    ]);

    expect(result.outOfStock.map((p) => p.id)).toEqual(['1']);
    expect(result.lowStock.map((p) => p.id)).toEqual(['2']);
    expect(result.allAlerts.map((p) => p.id)).toEqual(['1', '2']);
  });

  it('auto-opens stock alert popup on Billing and allows customizing max alerts & frequency', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'cashier', password: 'password' },
    });

    renderWithProviders(<NewBillPage />);

    // Auto-opens with low/out-of-stock items from demo seed
    const dialog = await screen.findByRole('dialog', { name: 'Low & Out of Stock Alert' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Alerts today:/i)).toBeInTheDocument();
    expect(screen.getByText(/1 \/ 3/)).toBeInTheDocument();

    // Open customize panel and set maxAlerts=5, frequencyMinutes=30
    fireEvent.click(screen.getByTestId('stock-alert-customize-toggle'));
    const maxInput = screen.getByLabelText('How many times per day (0 = unlimited)');
    const freqInput = screen.getByLabelText('How frequently (minutes)');

    fireEvent.change(maxInput, { target: { value: '5' } });
    fireEvent.change(freqInput, { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Alert Settings' }));

    await waitFor(() => {
      expect(screen.getByText('Alert preferences saved.')).toBeInTheDocument();
      expect(screen.getByText(/1 \/ 5/)).toBeInTheDocument();
      expect(screen.getByText(/Every 30m/)).toBeInTheDocument();
    });

    // Dismiss modal
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Low & Out of Stock Alert' })).not.toBeInTheDocument();
    });
  });

  it('auto-opens stock alert popup on InventoryPage and respects maxAlerts cap', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'admin', password: 'password' },
    });

    const firstRender = renderWithProviders(<InventoryPage />);
    expect(
      await screen.findByRole('dialog', { name: 'Low & Out of Stock Alert' })
    ).toBeInTheDocument();

    // Set maxAlerts to 1 (already shown 1x)
    fireEvent.click(screen.getByTestId('stock-alert-customize-toggle'));
    fireEvent.change(screen.getByLabelText('How many times per day (0 = unlimited)'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Alert Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    firstRender.unmount();

    // Re-render InventoryPage: should NOT auto-open because 1/1 already shown today
    renderWithProviders(<InventoryPage />);
    await waitFor(() => {
      expect(screen.getByTestId('stock-alert-trigger')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('dialog', { name: 'Low & Out of Stock Alert' })
    ).not.toBeInTheDocument();
  });
});
