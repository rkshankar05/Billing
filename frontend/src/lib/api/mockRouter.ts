import Decimal from 'decimal.js';
import { calcBillTotals, calcLineTotals, d, round2 } from '@/lib/money';
import { idbGet, idbSet } from '@/lib/storage/idb';
import type {
  AuthUser,
  Bill,
  BillLineItem,
  Customer,
  DashboardSummary,
  HeldBill,
  PaginatedResponse,
  PaymentMethod,
  Product,
  ShopSettings,
  StockPurchase,
} from '@/lib/types/domain';
import { generateUuid } from '@/lib/utils';
import { createSeedMockDatabase, type MockDatabaseState } from './mockData';

const MOCK_DB_KEY = 'vyaparbill_mock_db_v1';
const MOCK_HELD_KEY = 'vyaparbill_mock_held_v1';

export interface MockSimulationConfig {
  coldStartDelayMs: number;
  failNextBillCount: number;
}

export const mockSimulation: MockSimulationConfig = {
  coldStartDelayMs: 0,
  failNextBillCount: 0,
};

let currentMockUser: AuthUser | null = null;
const processedIdempotencyKeys = new Map<string, Bill>();

async function loadDb(): Promise<MockDatabaseState> {
  const existing = await idbGet<MockDatabaseState>(MOCK_DB_KEY);
  if (existing) return existing;
  const seed = createSeedMockDatabase();
  await idbSet(MOCK_DB_KEY, seed);
  return seed;
}

async function saveDb(db: MockDatabaseState): Promise<void> {
  await idbSet(MOCK_DB_KEY, db);
}

export async function resetMockDb(): Promise<void> {
  const seed = createSeedMockDatabase();
  await saveDb(seed);
  await idbSet<HeldBill[]>(MOCK_HELD_KEY, []);
  processedIdempotencyKeys.clear();
}

function sanitizeProductForRole(product: Product, role: AuthUser['role']): Product {
  if (role === 'admin') return product;
  const { costPrice: _c, batches, ...rest } = product;
  return {
    ...rest,
    batches: batches?.map(({ costPrice: _bc, ...bRest }) => bRest),
  };
}

function sanitizeBillForRole(bill: Bill, role: AuthUser['role']): Bill {
  if (role === 'admin') return bill;
  const { grossProfit: _gp, ...rest } = bill;
  return rest;
}

export class MockApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CreateBillPayload {
  idempotencyKey: string;
  items: {
    productId?: string;
    name: string;
    unit: string;
    quantity: number;
    unitPrice: string;
    costPrice?: string;
    taxPercent: string;
    discountMode: 'amount' | 'percent';
    discountValue: string;
    batchId?: string;
    saveToInventory?: boolean;
    taxInclusive?: boolean;
  }[];
  billDiscountMode: 'amount' | 'percent';
  billDiscountValue: string;
  customerId?: string;
  customerName: string;
  customerMobile: string;
  paymentMethod: PaymentMethod;
  cashReceived: string;
  notes?: string;
}

export async function handleMockRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
): Promise<T> {
  // Simulate cold-start latency if configured
  if (mockSimulation.coldStartDelayMs > 0) {
    await new Promise((r) => setTimeout(r, mockSimulation.coldStartDelayMs));
  }

  const [pathname = '', queryStr = ''] = path.split('?');
  const params = new URLSearchParams(queryStr);
  const db = await loadDb();

  // --- AUTH ---
  if (method === 'POST' && pathname === '/api/auth/otp/request') {
    const { identifier, purpose } = (body ?? {}) as { identifier?: string; purpose?: string };
    const ident = (identifier ?? '').trim().toLowerCase();
    if (!ident) throw new MockApiError(400, 'Identifier is required');
    const exists = db.users.some(
      (u) => u.username.toLowerCase() === ident || u.email === ident || u.mobile === ident
    );
    if (purpose === 'signup' && exists) {
      throw new MockApiError(409, 'An account with this mobile or email already exists');
    }
    if ((purpose === 'login' || purpose === 'reset_password') && !exists) {
      throw new MockApiError(404, 'No account found for this mobile number or email');
    }
    return {
      sent: true,
      channel: ident.includes('@') ? 'email' : 'preview',
      maskedTarget: ident,
      expiresInSeconds: 600,
      devPreviewCode: '123456',
    } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/otp/login') {
    const { identifier, otpCode } = (body ?? {}) as { identifier?: string; otpCode?: string };
    const ident = (identifier ?? '').trim().toLowerCase();
    const found = db.users.find(
      (u) =>
        u.username.toLowerCase() === ident ||
        (u.email && u.email.toLowerCase() === ident) ||
        (u.mobile && u.mobile === ident)
    );
    if (!found) throw new MockApiError(404, 'Account not found');
    if (otpCode !== '123456') throw new MockApiError(400, 'Invalid OTP code');
    const { password: _pw, ...user } = found;
    currentMockUser = user;
    return { accessToken: `mock-jwt-${user.id}-${Date.now()}`, user } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/password/reset') {
    const { identifier, otpCode, newPassword } = (body ?? {}) as {
      identifier?: string;
      otpCode?: string;
      newPassword?: string;
    };
    const ident = (identifier ?? '').trim().toLowerCase();
    const found = db.users.find(
      (u) =>
        u.username.toLowerCase() === ident ||
        (u.email && u.email.toLowerCase() === ident) ||
        (u.mobile && u.mobile === ident)
    );
    if (!found) throw new MockApiError(404, 'Account not found');
    if (otpCode !== '123456') throw new MockApiError(400, 'Invalid OTP code');
    if (!newPassword || newPassword.length < 6) {
      throw new MockApiError(400, 'Password must be at least 6 characters');
    }
    found.password = newPassword;
    await saveDb(db);
    return { ok: true } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/signup') {
    const { ownerName, shopName, identifier, password, shopCategory } = (body ?? {}) as {
      ownerName?: string;
      shopName?: string;
      identifier?: string;
      password?: string;
      shopCategory?: ShopSettings['shopCategory'];
    };
    const ident = (identifier ?? '').trim().toLowerCase();
    if (!ident || !ownerName?.trim() || !shopName?.trim() || !password) {
      throw new MockApiError(400, 'Missing required signup fields');
    }
    const exists = db.users.some(
      (u) => u.username.toLowerCase() === ident || u.email === ident || u.mobile === ident
    );
    if (exists) {
      throw new MockApiError(409, 'An account with this mobile or email already exists');
    }
    const isEmail = ident.includes('@');
    const newUser = {
      id: `u-${generateUuid().slice(0, 8)}`,
      shopId: `shop-${generateUuid().slice(0, 6)}`,
      name: ownerName.trim(),
      username: ident,
      email: isEmail ? ident : null,
      mobile: !isEmail ? ident : null,
      password,
      role: 'admin' as const,
      canEditPrice: true,
    };
    db.users.push(newUser);
    db.settings = {
      ...db.settings,
      shopName: shopName.trim(),
      shopCategory: shopCategory ?? 'general_retail',
      phone: !isEmail ? ident : db.settings.phone,
      customCategories: [],
      setupCompleted: false,
    };
    db.products = [];
    db.bills = [];
    db.customers = [];
    db.ledger = [];
    db.purchases = [];
    await idbSet(MOCK_HELD_KEY, []);
    await saveDb(db);
    const { password: _pw, ...user } = newUser;
    currentMockUser = user;
    return { accessToken: `mock-jwt-${user.id}-${Date.now()}`, user } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const { username, identifier, password } = (body ?? {}) as {
      username?: string;
      identifier?: string;
      password?: string;
    };
    const ident = (identifier ?? username ?? '').trim().toLowerCase();
    const found = db.users.find(
      (u) =>
        (u.username.toLowerCase() === ident ||
          (u.email && u.email.toLowerCase() === ident) ||
          (u.mobile && u.mobile === ident)) &&
        u.password === password
    );
    if (!found) {
      throw new MockApiError(401, 'Invalid credentials');
    }
    const { password: _pw, ...user } = found;
    currentMockUser = user;
    return { accessToken: `mock-jwt-${user.id}-${Date.now()}`, user } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/refresh') {
    if (!currentMockUser) {
      throw new MockApiError(401, 'No active session');
    }
    return { accessToken: `mock-jwt-${currentMockUser.id}-${Date.now()}`, user: currentMockUser } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    currentMockUser = null;
    return { ok: true } as T;
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    if (!currentMockUser) throw new MockApiError(401, 'Unauthorized');
    return currentMockUser as T;
  }

  // Require auth for all remaining routes
  const user = currentMockUser;
  if (!user) {
    throw new MockApiError(401, 'Session expired. Please sign in again.');
  }

  // --- SETTINGS & USERS ---
  if (method === 'GET' && pathname === '/api/settings') {
    return db.settings as T;
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const patch = body as Partial<ShopSettings>;
    if (Array.isArray(patch.customCategories)) {
      const oldCats = db.settings.customCategories ?? [];
      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const raw of patch.customCategories) {
        const val = raw.trim();
        if (val && !seen.has(val.toLowerCase())) {
          seen.add(val.toLowerCase());
          cleaned.push(val);
        }
      }
      const removed = new Set(oldCats.map((c) => c.toLowerCase()).filter((c) => !seen.has(c)));
      if (removed.size > 0) {
        db.products = db.products.map((p) =>
          removed.has(p.category.toLowerCase()) ? { ...p, category: '' } : p
        );
      }
      patch.customCategories = cleaned;
    }
    db.settings = { ...db.settings, ...patch };
    await saveDb(db);
    return db.settings as T;
  }

  if (method === 'GET' && pathname === '/api/users') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    return db.users.map(({ password: _p, ...u }) => u) as T;
  }

  if (method === 'POST' && pathname === '/api/users') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const { name, identifier, password, canEditPrice } = (body ?? {}) as {
      name: string;
      identifier: string;
      password: string;
      canEditPrice?: boolean;
    };
    const ident = identifier.trim().toLowerCase();
    const isEmail = ident.includes('@');
    const created = {
      id: `u-${generateUuid().slice(0, 8)}`,
      name: name.trim(),
      username: ident,
      email: isEmail ? ident : null,
      mobile: !isEmail ? ident : null,
      password,
      role: 'cashier' as const,
      canEditPrice: Boolean(canEditPrice),
    };
    db.users.push(created);
    await saveDb(db);
    const { password: _p, ...clean } = created;
    return clean as T;
  }

  if (method === 'GET' && pathname === '/api/system/integrations') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    return {
      databaseEngine: 'indexeddb-mock',
      supabaseDbConfigured: false,
      cloudinaryConfigured: false,
    } as T;
  }

  if (method === 'POST' && pathname === '/api/system/clear-data') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const { confirmText = '', includeStaff = false } = (body ?? {}) as {
      confirmText?: string;
      includeStaff?: boolean;
    };
    if (confirmText.trim().toUpperCase() !== 'CLEAR') {
      throw new MockApiError(400, 'Please type CLEAR to confirm database reset');
    }
    const held = (await idbGet<HeldBill[]>(MOCK_HELD_KEY)) ?? [];
    const clearedProducts = db.products.length;
    const clearedBills = db.bills.length;
    const clearedCustomers = db.customers.length;
    const clearedPurchases = db.purchases.length;
    const clearedHeldBills = held.length;
    const clearedCategories = (db.settings.customCategories ?? []).length;

    db.products = [];
    db.bills = [];
    db.customers = [];
    db.ledger = [];
    db.purchases = [];
    db.settings.customCategories = [];
    db.settings.lastCleanupAt = null;
    await idbSet(MOCK_HELD_KEY, []);

    let clearedStaff = 0;
    if (includeStaff) {
      const beforeUsers = db.users.length;
      db.users = db.users.filter((u) => u.role === 'admin' || u.id === user.id);
      clearedStaff = beforeUsers - db.users.length;
    }

    await saveDb(db);
    return {
      clearedProducts,
      clearedBills,
      clearedCustomers,
      clearedPurchases,
      clearedHeldBills,
      clearedCategories,
      clearedStaff,
    } as T;
  }

  if (method === 'POST' && pathname === '/api/media/upload') {
    const { file } = (body ?? {}) as { file?: Blob };
    if (!file) throw new MockApiError(400, 'No file');
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.readAsDataURL(file);
    });
    return {
      url: dataUrl,
      publicId: null,
      storage: 'inline_webp',
      bytes: file.size,
    } as T;
  }

  if (method === 'PATCH' && pathname.startsWith('/api/users/')) {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const id = pathname.replace('/api/users/', '');
    const patch = body as Partial<AuthUser>;
    db.users = db.users.map((u) => (u.id === id ? { ...u, ...patch } : u));
    await saveDb(db);
    const updated = db.users.find((u) => u.id === id);
    if (!updated) throw new MockApiError(404, 'User not found');
    const { password: _p, ...clean } = updated;
    return clean as T;
  }

  // --- SHOPS & CATEGORIES ---
  if (method === 'GET' && pathname === '/api/shops') {
    return [
      {
        id: user.shopId ?? 'shop-demo',
        name: db.settings.shopName,
        shopCategory: db.settings.shopCategory,
        isActive: true,
      },
    ] as T;
  }

  if (method === 'POST' && pathname === '/api/shops') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const { shopName, shopCategory } = (body ?? {}) as {
      shopName?: string;
      shopCategory?: string;
    };
    db.settings = {
      ...db.settings,
      shopName: shopName?.trim() || db.settings.shopName,
      shopCategory: shopCategory?.trim() || db.settings.shopCategory,
      setupCompleted: true,
    };
    await saveDb(db);
    return { accessToken: `mock-jwt-${user.id}-${Date.now()}`, user } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/switch-shop') {
    return { accessToken: `mock-jwt-${user.id}-${Date.now()}`, user } as T;
  }

  if (method === 'GET' && pathname === '/api/products/categories') {
    return (db.settings.customCategories ?? []) as T;
  }

  if (method === 'POST' && pathname === '/api/products/categories') {
    const { name = '' } = (body ?? {}) as { name?: string };
    const clean = name.trim();
    if (!clean) throw new MockApiError(400, 'Category name is required');
    const existing = db.settings.customCategories ?? [];
    if (existing.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      throw new MockApiError(409, 'Category already exists');
    }
    const next = [...existing, clean];
    db.settings.customCategories = next;
    await saveDb(db);
    return { category: clean, categories: next } as T;
  }

  if (method === 'DELETE' && pathname === '/api/products/categories') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const target = (params.get('name') ?? '').trim();
    if (!target) throw new MockApiError(400, 'Category name is required');
    const existing = db.settings.customCategories ?? [];
    const matched = existing.find((c) => c.toLowerCase() === target.toLowerCase());
    if (!matched) throw new MockApiError(404, 'Category not found');
    const remaining = existing.filter((c) => c.toLowerCase() !== target.toLowerCase());
    db.settings.customCategories = remaining;
    let clearedProducts = 0;
    db.products = db.products.map((p) => {
      if (p.category.toLowerCase() === target.toLowerCase()) {
        clearedProducts += 1;
        return { ...p, category: '', updatedAt: new Date().toISOString() };
      }
      return p;
    });
    await saveDb(db);
    return { deleted: matched, clearedProducts, categories: remaining } as T;
  }

  if (method === 'PUT' && pathname === '/api/products/categories') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const { oldName = '', newName = '', productType } = (body ?? {}) as {
      oldName?: string;
      newName?: string;
      productType?: string;
    };
    const oldClean = oldName.trim();
    const newClean = newName.trim();
    if (!oldClean || !newClean) {
      throw new MockApiError(400, 'Both old and new category names are required');
    }
    const existing = db.settings.customCategories ?? [];
    const matchedIdx = existing.findIndex((c) => c.toLowerCase() === oldClean.toLowerCase());
    if (matchedIdx === -1) throw new MockApiError(404, 'Category not found');
    const matchedOld = existing[matchedIdx]!;
    if (existing.some((c, idx) => idx !== matchedIdx && c.toLowerCase() === newClean.toLowerCase())) {
      throw new MockApiError(409, `Category "${newClean}" already exists`);
    }
    const next = [...existing];
    next[matchedIdx] = newClean;
    db.settings.customCategories = next;

    const cleanType = productType?.trim();
    let updatedProducts = 0;
    db.products = db.products.map((p) => {
      if (p.category.toLowerCase() === matchedOld.toLowerCase()) {
        updatedProducts += 1;
        return {
          ...p,
          category: newClean,
          ...(cleanType ? { productType: cleanType as Product['productType'] } : {}),
          updatedAt: new Date().toISOString(),
        };
      }
      return p;
    });
    await saveDb(db);
    return {
      oldName: matchedOld,
      newName: newClean,
      updatedProducts,
      categories: next,
    } as T;
  }

  if (method === 'POST' && pathname === '/api/customers/cleanup-history') {
    if (user.role !== 'admin') throw new MockApiError(403, 'Admin access required');
    const { retentionDays = 90 } = (body ?? {}) as { retentionDays?: number };
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const zeroDueIds = new Set(
      db.customers.filter((c) => Number(c.creditBalance) <= 0).map((c) => c.id)
    );
    const skippedDueCustomers = db.customers.length - zeroDueIds.size;
    let clearedBills = 0;
    let clearedLedgerEntries = 0;

    db.bills.forEach((b) => {
      if (b.customerId && zeroDueIds.has(b.customerId) && new Date(b.createdAt).getTime() <= cutoff) {
        b.customerId = undefined;
        b.customerName = 'Cleared (Zero-Due)';
        b.customerMobile = undefined;
        clearedBills++;
      }
    });
    const beforeLen = db.ledger.length;
    db.ledger = db.ledger.filter(
      (l) => !zeroDueIds.has(l.customerId) || new Date(l.date).getTime() > cutoff
    );
    clearedLedgerEntries = beforeLen - db.ledger.length;
    db.settings.lastCleanupAt = new Date().toISOString();
    await saveDb(db);
    return { clearedBills, clearedLedgerEntries, skippedDueCustomers } as T;
  }

  // --- PRODUCTS / INVENTORY ---
  if (method === 'GET' && pathname === '/api/products') {
    const q = (params.get('q') ?? '').trim().toLowerCase();
    const category = params.get('category') ?? '';
    const stockFilter = params.get('stockFilter') ?? 'all';
    const page = Math.max(1, Number(params.get('page') ?? '1'));
    const pageSize = Math.max(1, Number(params.get('pageSize') ?? '20'));

    let filtered = db.products;
    if (q) {
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          (p.isbn && p.isbn.toLowerCase().includes(q)) ||
          p.category.toLowerCase().includes(q)
      );
    }
    if (category && category !== 'all') {
      filtered = filtered.filter((p) => p.category === category);
    }
    if (stockFilter === 'low') {
      filtered = filtered.filter((p) => p.stockQty > 0 && p.stockQty <= p.minStockAlert);
    } else if (stockFilter === 'out') {
      filtered = filtered.filter((p) => p.stockQty <= 0);
    }

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map((p) => sanitizeProductForRole(p, user.role));
    return { items, total, page, pageSize } as PaginatedResponse<Product> as T;
  }

  if (method === 'POST' && pathname === '/api/products') {
    const payload = body as Omit<Product, 'id' | 'updatedAt'>;
    const cat = payload.category.trim();
    if (cat) {
      const existing = db.settings.customCategories ?? [];
      if (!existing.some((c) => c.toLowerCase() === cat.toLowerCase())) {
        db.settings.customCategories = [...existing, cat];
      }
    }
    const created: Product = {
      ...payload,
      category: cat,
      id: `p-${generateUuid().slice(0, 8)}`,
      updatedAt: new Date().toISOString(),
    };
    db.products.unshift(created);
    await saveDb(db);
    return sanitizeProductForRole(created, user.role) as T;
  }

  if (method === 'PUT' && pathname.startsWith('/api/products/')) {
    const id = pathname.replace('/api/products/', '');
    const idx = db.products.findIndex((p) => p.id === id);
    if (idx === -1) throw new MockApiError(404, 'Product not found');
    const existing = db.products[idx]!;
    const patch = body as Partial<Product>;
    const nextCat = patch.category !== undefined ? patch.category.trim() : existing.category;
    if (nextCat) {
      const cats = db.settings.customCategories ?? [];
      if (!cats.some((c) => c.toLowerCase() === nextCat.toLowerCase())) {
        db.settings.customCategories = [...cats, nextCat];
      }
    }
    const updated: Product = {
      ...existing,
      ...patch,
      category: nextCat,
      costPrice: user.role === 'admin' ? (patch.costPrice ?? existing.costPrice) : existing.costPrice,
      updatedAt: new Date().toISOString(),
    };
    db.products[idx] = updated;
    await saveDb(db);
    return sanitizeProductForRole(updated, user.role) as T;
  }

  if (method === 'DELETE' && pathname.startsWith('/api/products/')) {
    if (user.role !== 'admin') throw new MockApiError(403, 'Only Admin can delete products');
    const id = pathname.replace('/api/products/', '');
    db.products = db.products.filter((p) => p.id !== id);
    await saveDb(db);
    return { ok: true } as T;
  }

  if (method === 'POST' && pathname === '/api/products/import') {
    const { products: rows = [], mode = 'create' } = (body as {
      products?: Omit<Product, 'id' | 'updatedAt'>[];
      mode?: 'create' | 'upsert';
    }) ?? {};
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      const cat = row.category.trim();
      if (cat) {
        const cats = db.settings.customCategories ?? [];
        if (!cats.some((c) => c.toLowerCase() === cat.toLowerCase())) {
          db.settings.customCategories = [...cats, cat];
        }
      }
      let existing: Product | undefined;
      if (mode === 'upsert') {
        if (row.barcode?.trim()) {
          existing = db.products.find((p) => p.barcode === row.barcode?.trim());
        }
        if (!existing) {
          existing = db.products.find((p) => p.name.toLowerCase() === row.name.trim().toLowerCase());
        }
      }
      if (existing) {
        existing.stockQty = Math.max(0, existing.stockQty + Math.max(0, row.stockQty));
        if (Number(row.sellingPrice) > 0) existing.sellingPrice = row.sellingPrice;
        if (user.role === 'admin' && row.costPrice) existing.costPrice = row.costPrice;
        if (cat) existing.category = cat;
        if (row.hsnCode) existing.hsnCode = row.hsnCode;
        existing.updatedAt = new Date().toISOString();
        updated++;
      } else {
        db.products.unshift({
          ...row,
          category: cat,
          id: `p-${generateUuid().slice(0, 8)}`,
          updatedAt: new Date().toISOString(),
        });
        added++;
      }
    }
    await saveDb(db);
    return { imported: added, updated, skipped: 0, errors: [] } as T;
  }

  // --- HELD BILLS ---
  if (method === 'GET' && pathname === '/api/held-bills') {
    const held = (await idbGet<HeldBill[]>(MOCK_HELD_KEY)) ?? [];
    return held as T;
  }

  if (method === 'POST' && pathname === '/api/held-bills') {
    const held = (await idbGet<HeldBill[]>(MOCK_HELD_KEY)) ?? [];
    const newHeld = body as HeldBill;
    held.unshift(newHeld);
    await idbSet(MOCK_HELD_KEY, held);
    return newHeld as T;
  }

  if (method === 'DELETE' && pathname.startsWith('/api/held-bills/')) {
    const id = pathname.replace('/api/held-bills/', '');
    const held = (await idbGet<HeldBill[]>(MOCK_HELD_KEY)) ?? [];
    await idbSet(
      MOCK_HELD_KEY,
      held.filter((h) => h.id !== id)
    );
    return { ok: true } as T;
  }

  // --- BILLS ---
  if (method === 'POST' && pathname === '/api/bills') {
    if (mockSimulation.failNextBillCount > 0) {
      mockSimulation.failNextBillCount -= 1;
      throw new MockApiError(503, 'Simulated temporary server timeout');
    }

    const payload = body as CreateBillPayload;
    const idempKey = headers?.['Idempotency-Key'] ?? payload.idempotencyKey;
    if (idempKey && processedIdempotencyKeys.has(idempKey)) {
      return sanitizeBillForRole(processedIdempotencyKeys.get(idempKey)!, user.role) as T;
    }

    const existingBill = db.bills.find((b) => b.idempotencyKey === idempKey);
    if (existingBill) {
      processedIdempotencyKeys.set(idempKey, existingBill);
      return sanitizeBillForRole(existingBill, user.role) as T;
    }

    if (payload.paymentMethod === 'credit' && (!payload.customerName.trim() || !payload.customerMobile.trim())) {
      throw new MockApiError(400, 'Customer name and mobile are required for Credit bills');
    }

    const reqByProd = new Map<string, number>();
    for (const item of payload.items) {
      if (item.quantity <= 0) {
        throw new MockApiError(400, `Quantity must be at least 1 for ${item.name}`);
      }
      if (item.productId) {
        reqByProd.set(item.productId, (reqByProd.get(item.productId) ?? 0) + item.quantity);
      }
    }
    for (const [prodId, reqQty] of reqByProd.entries()) {
      const p = db.products.find((x) => x.id === prodId);
      if (p) {
        if (p.stockQty <= 0) {
          throw new MockApiError(400, `${p.name} is out of stock (0 ${p.unit} available)`);
        }
        if (reqQty > p.stockQty) {
          throw new MockApiError(
            400,
            `Insufficient stock for ${p.name}: requested ${reqQty}, only ${p.stockQty} ${p.unit} available`
          );
        }
      }
    }

    const taxInclusive = db.settings.taxInclusive;
    const billCalc = calcBillTotals({
      lines: payload.items.map((it) => ({
        unitPrice: it.unitPrice,
        quantity: it.quantity,
        discountMode: it.discountMode,
        discountValue: it.discountValue,
        taxPercent: it.taxPercent,
        taxInclusive: it.taxInclusive ?? taxInclusive,
      })),
      billDiscountMode: payload.billDiscountMode,
      billDiscountValue: payload.billDiscountValue,
    });

    let totalCost = new Decimal(0);
    const billLines: BillLineItem[] = [];

    for (const item of payload.items) {
      let productId = item.productId;
      let batchNo: string | undefined;

      if (!productId && item.saveToInventory) {
        const firstCat = (db.settings.customCategories ?? [])[0] ?? '';
        const newProd: Product = {
          id: `p-${generateUuid().slice(0, 8)}`,
          name: item.name,
          category: firstCat,
          productType: db.settings.shopCategory,
          unit: item.unit || 'pcs',
          sellingPrice: item.unitPrice,
          costPrice: item.costPrice ?? '0.00',
          taxPercent: item.taxPercent,
          stockQty: 0,
          minStockAlert: 5,
          updatedAt: new Date().toISOString(),
        };
        db.products.unshift(newProd);
        productId = newProd.id;
      }

      if (productId) {
        const prod = db.products.find((p) => p.id === productId);
        if (prod) {
          prod.stockQty = Math.max(0, prod.stockQty - item.quantity);
          if (prod.hasBatches && prod.batches && prod.batches.length > 0) {
            const batch = item.batchId
              ? prod.batches.find((b) => b.id === item.batchId)
              : prod.batches.find((b) => b.quantity > 0);
            if (batch) {
              batch.quantity = Math.max(0, batch.quantity - item.quantity);
              batchNo = batch.batchNo;
            }
          }
          totalCost = totalCost.plus(d(prod.costPrice ?? item.costPrice ?? 0).mul(item.quantity));
        }
      } else {
        totalCost = totalCost.plus(d(item.costPrice ?? 0).mul(item.quantity));
      }

      const lineRes = calcLineTotals({
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        discountMode: item.discountMode,
        discountValue: item.discountValue,
        taxPercent: item.taxPercent,
        taxInclusive,
      });

      billLines.push({
        id: `li-${generateUuid().slice(0, 8)}`,
        productId,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        returnedQuantity: 0,
        unitPrice: round2(d(item.unitPrice)),
        taxPercent: item.taxPercent,
        discountAmount: lineRes.discountAmount,
        taxableAmount: lineRes.taxableAmount,
        taxAmount: lineRes.taxAmount,
        lineTotal: lineRes.lineTotal,
        batchNo,
      });
    }

    const grandTotalDec = d(billCalc.grandTotal);
    const cashRecvDec = payload.paymentMethod === 'cash' ? d(payload.cashReceived || billCalc.grandTotal) : grandTotalDec;
    const amountPaidDec =
      payload.paymentMethod === 'credit' ? new Decimal(0) : Decimal.min(grandTotalDec, cashRecvDec);
    const changeDueDec =
      payload.paymentMethod === 'cash' ? Decimal.max(0, cashRecvDec.minus(grandTotalDec)) : new Decimal(0);
    const balanceDueDec = Decimal.max(0, grandTotalDec.minus(amountPaidDec));

    // Upsert customer if name/mobile provided
    let customerId = payload.customerId;
    if (payload.customerMobile.trim() || payload.customerName.trim()) {
      let cust = db.customers.find(
        (c) =>
          (payload.customerMobile.trim() && c.mobile === payload.customerMobile.trim()) ||
          (customerId && c.id === customerId)
      );
      if (!cust) {
        cust = {
          id: `c-${generateUuid().slice(0, 8)}`,
          name: payload.customerName.trim() || 'Walk-in Customer',
          mobile: payload.customerMobile.trim(),
          totalSpent: '0.00',
          creditBalance: '0.00',
        };
        db.customers.unshift(cust);
      }
      customerId = cust.id;
      cust.totalSpent = round2(d(cust.totalSpent).plus(grandTotalDec));
      cust.creditBalance = round2(d(cust.creditBalance).plus(balanceDueDec));
      cust.lastVisitAt = new Date().toISOString();
    }

    const billNumber = `INV-${1001 + db.bills.length}`;
    const grossProfitDec = d(billCalc.taxableTotal).minus(totalCost);

    const newBill: Bill = {
      id: `bill-${generateUuid().slice(0, 8)}`,
      billNumber,
      idempotencyKey: idempKey,
      createdAt: new Date().toISOString(),
      cashierName: user.name,
      customerId,
      customerName: payload.customerName.trim() || undefined,
      customerMobile: payload.customerMobile.trim() || undefined,
      paymentMethod: payload.paymentMethod,
      status: 'completed',
      taxInclusive,
      items: billLines,
      itemsSubtotal: billCalc.itemsSubtotal,
      itemDiscountTotal: billCalc.itemDiscountTotal,
      billDiscountAmount: billCalc.billDiscountAmount,
      taxableTotal: billCalc.taxableTotal,
      taxTotal: billCalc.taxTotal,
      grandTotal: billCalc.grandTotal,
      amountPaid: round2(amountPaidDec),
      changeDue: round2(changeDueDec),
      balanceDue: round2(balanceDueDec),
      grossProfit: round2(grossProfitDec),
      notes: payload.notes,
    };

    if (customerId && balanceDueDec.gt(0)) {
      const cust = db.customers.find((c) => c.id === customerId);
      db.ledger.unshift({
        id: `l-${generateUuid().slice(0, 8)}`,
        customerId,
        date: newBill.createdAt,
        type: 'bill_credit',
        reference: billNumber,
        amount: round2(balanceDueDec),
        balanceAfter: cust?.creditBalance ?? round2(balanceDueDec),
        notes: 'Credit bill',
      });
    }

    db.bills.unshift(newBill);
    processedIdempotencyKeys.set(idempKey, newBill);
    await saveDb(db);
    return sanitizeBillForRole(newBill, user.role) as T;
  }

  if (method === 'GET' && pathname === '/api/bills') {
    const q = (params.get('q') ?? '').trim().toLowerCase();
    const status = params.get('status') ?? 'all';
    const paymentMethod = params.get('paymentMethod') ?? 'all';
    const page = Math.max(1, Number(params.get('page') ?? '1'));
    const pageSize = Math.max(1, Number(params.get('pageSize') ?? '15'));

    let filtered = db.bills;
    if (q) {
      filtered = filtered.filter(
        (b) =>
          b.billNumber.toLowerCase().includes(q) ||
          (b.customerName && b.customerName.toLowerCase().includes(q)) ||
          (b.customerMobile && b.customerMobile.includes(q))
      );
    }
    if (status !== 'all') filtered = filtered.filter((b) => b.status === status);
    if (paymentMethod !== 'all') filtered = filtered.filter((b) => b.paymentMethod === paymentMethod);

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map((b) => sanitizeBillForRole(b, user.role));
    return { items, total, page, pageSize } as PaginatedResponse<Bill> as T;
  }

  if (method === 'POST' && pathname.endsWith('/cancel')) {
    const id = pathname.replace('/api/bills/', '').replace('/cancel', '');
    const bill = db.bills.find((b) => b.id === id);
    if (!bill) throw new MockApiError(404, 'Bill not found');
    if (bill.status === 'cancelled') throw new MockApiError(400, 'Bill already cancelled');

    bill.status = 'cancelled';
    for (const line of bill.items) {
      const remaining = line.quantity - line.returnedQuantity;
      if (line.productId && remaining > 0) {
        const prod = db.products.find((p) => p.id === line.productId);
        if (prod) prod.stockQty += remaining;
      }
    }
    await saveDb(db);
    return sanitizeBillForRole(bill, user.role) as T;
  }

  if (method === 'POST' && pathname.endsWith('/return')) {
    const id = pathname.replace('/api/bills/', '').replace('/return', '');
    const bill = db.bills.find((b) => b.id === id);
    if (!bill) throw new MockApiError(404, 'Bill not found');
    const returns = (body as { items: { lineId: string; quantity: number }[] }).items ?? [];
    let refundSum = new Decimal(0);

    for (const r of returns) {
      const line = bill.items.find((li) => li.id === r.lineId);
      if (!line) continue;
      const returnable = line.quantity - line.returnedQuantity;
      const qty = Math.min(returnable, Math.max(0, r.quantity));
      if (qty <= 0) continue;
      line.returnedQuantity += qty;
      if (line.productId) {
        const prod = db.products.find((p) => p.id === line.productId);
        if (prod) prod.stockQty += qty;
      }
      const perUnit = d(line.lineTotal).div(Math.max(1, line.quantity));
      refundSum = refundSum.plus(perUnit.mul(qty));
    }

    const allReturned = bill.items.every((li) => li.returnedQuantity >= li.quantity);
    bill.status = allReturned ? 'returned' : 'partial_return';

    if (bill.customerId && d(bill.balanceDue).gt(0) && refundSum.gt(0)) {
      const cust = db.customers.find((c) => c.id === bill.customerId);
      if (cust) {
        const creditReduction = Decimal.min(d(cust.creditBalance), refundSum);
        cust.creditBalance = round2(d(cust.creditBalance).minus(creditReduction));
        db.ledger.unshift({
          id: `l-${generateUuid().slice(0, 8)}`,
          customerId: cust.id,
          date: new Date().toISOString(),
          type: 'return_credit',
          reference: bill.billNumber,
          amount: `-${round2(creditReduction)}`,
          balanceAfter: cust.creditBalance,
          notes: 'Item return adjustment',
        });
      }
    }

    await saveDb(db);
    return sanitizeBillForRole(bill, user.role) as T;
  }

  // --- CUSTOMERS ---
  if (method === 'GET' && pathname === '/api/customers') {
    const q = (params.get('q') ?? '').trim().toLowerCase();
    const page = Math.max(1, Number(params.get('page') ?? '1'));
    const pageSize = Math.max(1, Number(params.get('pageSize') ?? '15'));
    let filtered = db.customers;
    if (q) {
      filtered = filtered.filter(
        (c) => c.name.toLowerCase().includes(q) || c.mobile.includes(q)
      );
    }
    const total = filtered.length;
    const items = filtered.slice((page - 1) * pageSize, page * pageSize);
    return { items, total, page, pageSize } as PaginatedResponse<Customer> as T;
  }

  if (method === 'GET' && pathname.endsWith('/ledger')) {
    const id = pathname.replace('/api/customers/', '').replace('/ledger', '');
    const entries = db.ledger.filter((l) => l.customerId === id);
    const bills = db.bills
      .filter((b) => b.customerId === id)
      .map((b) => sanitizeBillForRole(b, user.role));
    return { entries, bills } as T;
  }

  if (method === 'POST' && pathname.endsWith('/payments')) {
    const id = pathname.replace('/api/customers/', '').replace('/payments', '');
    const { amount, notes } = body as { amount: string; notes?: string };
    const cust = db.customers.find((c) => c.id === id);
    if (!cust) throw new MockApiError(404, 'Customer not found');
    const payDec = Decimal.min(d(cust.creditBalance), Decimal.max(0, d(amount)));
    cust.creditBalance = round2(d(cust.creditBalance).minus(payDec));
    const entry = {
      id: `l-${generateUuid().slice(0, 8)}`,
      customerId: id,
      date: new Date().toISOString(),
      type: 'payment_received' as const,
      reference: `PAY-${Date.now().toString().slice(-4)}`,
      amount: `-${round2(payDec)}`,
      balanceAfter: cust.creditBalance,
      notes: notes || 'Cash/UPI due payment',
    };
    db.ledger.unshift(entry);
    await saveDb(db);
    return { customer: cust, entry } as T;
  }

  // --- PURCHASES / ADD STOCK ---
  if (method === 'GET' && pathname === '/api/purchases') {
    const list = db.purchases.map((p) =>
      user.role === 'admin'
        ? p
        : {
            ...p,
            totalCost: undefined,
            items: p.items.map(({ costPrice: _cp, ...rest }) => rest),
          }
    );
    return list as T;
  }

  if (method === 'POST' && pathname === '/api/purchases') {
    const payload = body as Omit<StockPurchase, 'id' | 'purchasedAt'>;
    let totalCost = new Decimal(0);
    for (const item of payload.items) {
      const prod = db.products.find((p) => p.id === item.productId);
      if (prod) {
        prod.stockQty += item.quantity;
        if (user.role === 'admin' && item.costPrice) {
          prod.costPrice = round2(d(item.costPrice));
        }
        if (user.role === 'admin' && item.sellingPrice && Number(item.sellingPrice) > 0) {
          prod.sellingPrice = round2(d(item.sellingPrice));
        }
        if (item.batchNo && item.expiryDate) {
          prod.hasBatches = true;
          prod.batches = prod.batches ?? [];
          prod.batches.push({
            id: `b-${generateUuid().slice(0, 6)}`,
            batchNo: item.batchNo,
            expiryDate: item.expiryDate,
            quantity: item.quantity,
            costPrice: item.costPrice,
          });
        }
        prod.updatedAt = new Date().toISOString();
      }
      totalCost = totalCost.plus(d(item.costPrice ?? 0).mul(item.quantity));
    }
    const created: StockPurchase = {
      ...payload,
      id: `pur-${generateUuid().slice(0, 8)}`,
      purchasedAt: new Date().toISOString(),
      totalCost: round2(totalCost),
    };
    db.purchases.unshift(created);
    await saveDb(db);
    return created as T;
  }

  // --- DASHBOARD ---
  if (method === 'GET' && pathname === '/api/dashboard') {
    const todayStr = new Date().toISOString().slice(0, 10);
    const activeBills = db.bills.filter((b) => b.status !== 'cancelled');
    const todayBills = activeBills.filter((b) => b.createdAt.slice(0, 10) === todayStr);

    const todaySales = todayBills.reduce((acc, b) => acc.plus(b.grandTotal), new Decimal(0));
    const todayProfit = todayBills.reduce((acc, b) => acc.plus(b.grossProfit ?? 0), new Decimal(0));
    const stockValue = db.products.reduce(
      (acc, p) => acc.plus(d(p.costPrice ?? p.sellingPrice).mul(p.stockQty)),
      new Decimal(0)
    );
    const totalDues = db.customers.reduce((acc, c) => acc.plus(c.creditBalance), new Decimal(0));

    const lowStockItems = db.products
      .filter((p) => p.stockQty > 0 && p.stockQty <= p.minStockAlert)
      .map((p) => sanitizeProductForRole(p, user.role));
    const outOfStockItems = db.products
      .filter((p) => p.stockQty <= 0)
      .map((p) => sanitizeProductForRole(p, user.role));

    const soonCutoff = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10);
    const expiringSoonItems: DashboardSummary['expiringSoonItems'] = [];
    for (const p of db.products) {
      for (const b of p.batches ?? []) {
        if (b.quantity > 0 && b.expiryDate <= soonCutoff) {
          expiringSoonItems.push({
            productId: p.id,
            productName: p.name,
            batchNo: b.batchNo,
            expiryDate: b.expiryDate,
            quantity: b.quantity,
          });
        }
      }
    }

    const salesTrend7d = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10);
      const dayBills = activeBills.filter((b) => b.createdAt.slice(0, 10) === date);
      const sum = dayBills.reduce((acc, b) => acc.plus(b.grandTotal), new Decimal(0));
      return {
        date: date.slice(5),
        sales: Number(round2(sum)),
        bills: dayBills.length,
      };
    });

    const methodMap = new Map<string, Decimal>();
    for (const b of activeBills) {
      methodMap.set(b.paymentMethod, (methodMap.get(b.paymentMethod) ?? new Decimal(0)).plus(b.grandTotal));
    }
    const paymentBreakdown = Array.from(methodMap.entries()).map(([methodName, amt]) => ({
      method: methodName.toUpperCase(),
      amount: Number(round2(amt)),
    }));

    const summary: DashboardSummary = {
      todaySales: round2(todaySales),
      todayGrossProfit: user.role === 'admin' ? round2(todayProfit) : undefined,
      todayBillCount: todayBills.length,
      totalStockValue: user.role === 'admin' ? round2(stockValue) : undefined,
      totalCustomerDues: round2(totalDues),
      lowStockItems,
      outOfStockItems,
      expiringSoonItems,
      recentBills: db.bills.slice(0, 6).map((b) => sanitizeBillForRole(b, user.role)),
      salesTrend7d,
      paymentBreakdown,
    };
    return summary as T;
  }

  throw new MockApiError(404, `Mock endpoint not implemented: ${method} ${pathname}`);
}
