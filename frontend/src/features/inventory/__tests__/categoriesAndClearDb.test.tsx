import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '@/features/auth/AuthContext';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { apiFetch, ApiError } from '@/lib/api/client';
import { resetMockDb } from '@/lib/api/mockRouter';
import type {
  CategoryCreateResponse,
  CategoryDeleteResponse,
  ClearShopDataResult,
  PaginatedResponse,
  Product,
} from '@/lib/types/domain';
import { InventoryPage } from '../InventoryPage';
import { ProductFormModal } from '../ProductFormModal';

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

describe('Shop-only categories, CRUD, and clear DB data', () => {
  beforeEach(async () => {
    await resetMockDb();
  });

  it('new customer starts with 0 categories, can create & delete categories, and can clear DB data', async () => {
    await apiFetch('/api/auth/signup', {
      method: 'POST',
      body: {
        ownerName: 'Ramesh',
        shopName: 'Ramesh Snacks',
        identifier: 'ramesh@gmail.com',
        password: 'password123',
        shopCategory: 'Grocery / Kirana',
      },
    });

    const initialCats = await apiFetch<string[]>('/api/products/categories');
    expect(initialCats).toEqual([]);

    const created = await apiFetch<CategoryCreateResponse>('/api/products/categories', {
      method: 'POST',
      body: { name: 'Namkeen' },
    });
    expect(created.categories).toEqual(['Namkeen']);

    await expect(
      apiFetch('/api/products/categories', {
        method: 'POST',
        body: { name: 'namkeen' },
      })
    ).rejects.toThrow(ApiError);

    const prod = await apiFetch<Product>('/api/products', {
      method: 'POST',
      body: {
        name: 'Aloo Bhujia',
        sellingPrice: '40.00',
        stockQty: 25,
        unit: 'pack',
        category: 'Namkeen',
        productType: 'Grocery / Kirana',
        taxPercent: '12',
        minStockAlert: 5,
      },
    });
    expect(prod.category).toBe('Namkeen');

    const del = await apiFetch<CategoryDeleteResponse>(
      '/api/products/categories?name=Namkeen',
      { method: 'DELETE' }
    );
    expect(del.deleted).toBe('Namkeen');
    expect(del.clearedProducts).toBe(1);
    expect(del.categories).toEqual([]);

    const prodsAfterDel = await apiFetch<PaginatedResponse<Product>>('/api/products');
    expect(prodsAfterDel.items[0]?.category).toBe('');

    const cleared = await apiFetch<ClearShopDataResult>('/api/system/clear-data', {
      method: 'POST',
      body: { confirmText: 'CLEAR', includeStaff: false },
    });
    expect(cleared.clearedProducts).toBe(1);
    expect((await apiFetch<PaginatedResponse<Product>>('/api/products')).total).toBe(0);
    expect(await apiFetch<string[]>('/api/products/categories')).toEqual([]);
  });

  it('renders only shop categories in InventoryPage and supports create & delete category UI', async () => {
    await apiFetch('/api/auth/signup', {
      method: 'POST',
      body: {
        ownerName: 'Anita',
        shopName: 'Anita Boutique',
        identifier: 'anita@gmail.com',
        password: 'password123',
        shopCategory: 'Clothing & Apparel',
      },
    });

    renderWithProviders(<InventoryPage />);

    await waitFor(() => {
      expect(screen.getByText(/Your Categories \(0\)/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('option', { name: 'General Retail' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Medicines' })).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText('New category name...');
    fireEvent.change(input, { target: { value: 'Sarees' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Category/i }));

    await waitFor(() => {
      expect(screen.getByText(/Your Categories \(1\)/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('option', { name: 'Sarees' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete category Sarees' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete Category' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Category' }));

    await waitFor(() => {
      expect(screen.getByText(/Your Categories \(0\)/i)).toBeInTheDocument();
    });
  });

  it('ProductFormModal shows no preset/other categories when shop has 0 categories', async () => {
    await apiFetch('/api/auth/signup', {
      method: 'POST',
      body: {
        ownerName: 'Kiran',
        shopName: 'Kiran Gifts',
        identifier: 'kiran@gmail.com',
        password: 'password123',
        shopCategory: 'Gift Shop',
      },
    });

    renderWithProviders(
      <ProductFormModal open onClose={() => undefined} onSave={async () => undefined} />
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Enter your category name')).toBeInTheDocument();
    });
    expect(screen.queryByRole('option', { name: 'General Retail' })).not.toBeInTheDocument();
  });

  it('SettingsPage Clear My Database Data requires typing CLEAR and wipes shop records', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'password' },
    });

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByText('Data & Cleanup')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Data & Cleanup'));

    const openBtn = await screen.findByRole('button', { name: /Clear My Database Data/i });
    fireEvent.click(openBtn);

    const confirmBtn = screen.getByRole('button', { name: /Permanently Clear Data/i });
    expect(confirmBtn).toBeDisabled();

    const confirmInput = screen.getByPlaceholderText('CLEAR');
    fireEvent.change(confirmInput, { target: { value: 'CLEAR' } });
    expect(confirmBtn).not.toBeDisabled();

    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByText(/Cleared 8 product\(s\), 5 category\(s\)/i)).toBeInTheDocument();
    });
    expect((await apiFetch<PaginatedResponse<Product>>('/api/products')).total).toBe(0);
    expect(await apiFetch<string[]>('/api/products/categories')).toEqual([]);
  });

  it('renames a category and cascades category + productType updates to items in InventoryPage', async () => {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'password' },
    });

    renderWithProviders(<InventoryPage />);

    const editBtn = await screen.findByLabelText('Edit category Medicines');
    fireEvent.click(editBtn);

    const input = await screen.findByPlaceholderText('Enter new category name');
    fireEvent.change(input, { target: { value: 'Healthcare' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText(/Updated category "Medicines" -> "Healthcare"/i)).toBeInTheDocument();
    });
    expect(await apiFetch<string[]>('/api/products/categories')).toContain('Healthcare');
  });
});
