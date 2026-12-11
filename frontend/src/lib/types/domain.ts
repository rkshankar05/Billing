export type UserRole = 'admin' | 'cashier';

export type ShopCategory = string;

export const POPULAR_SHOP_TYPES = [
  'General Retail',
  'Pharmacy / Medical',
  'Grocery / Kirana',
  'Books',
  'Stationery',
  'Electronics & Mobile',
  'Clothing & Apparel',
  'Hardware & Electrical',
  'Bakery & Dairy',
  'Cosmetics & Beauty',
] as const;

export const POPULAR_CATEGORIES = [
  'General Retail',
  'Medicines',
  'Grocery',
  'Books',
  'Stationery',
  'Electronics',
  'Clothing',
  'Hardware',
  'Bakery & Dairy',
  'Cosmetics',
] as const;

export interface ShopSummary {
  id: string;
  name: string;
  shopCategory: string;
  isActive: boolean;
}

export interface CleanupHistoryResult {
  clearedBills: number;
  clearedLedgerEntries: number;
  skippedDueCustomers: number;
}

export interface CategoryCreateResponse {
  category: string;
  categories: string[];
}

export interface CategoryDeleteResponse {
  deleted: string;
  clearedProducts: number;
  categories: string[];
}

export interface CategoryUpdateResponse {
  oldName: string;
  newName: string;
  updatedProducts: number;
  categories: string[];
}

export interface ProductImportResponse {
  imported: number;
  updated?: number;
  skipped?: number;
  errors?: string[];
}

export interface ClearShopDataResult {
  clearedProducts: number;
  clearedBills: number;
  clearedCustomers: number;
  clearedPurchases: number;
  clearedHeldBills: number;
  clearedCategories: number;
  clearedStaff: number;
}

export type PaperSize = 'a4' | '80mm' | '58mm';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'credit';

export type Shape3D = 'box' | 'book' | 'bottle' | 'cylinder';

export interface AuthUser {
  id: string;
  shopId?: string;
  name: string;
  username: string;
  email?: string | null;
  mobile?: string | null;
  role: UserRole;
  canEditPrice: boolean;
}

export interface IntegrationStatus {
  databaseEngine: string;
  supabaseDbConfigured: boolean;
  cloudinaryConfigured: boolean;
}

export interface MediaUploadResponse {
  url: string;
  publicId: string | null;
  storage: 'cloudinary' | 'inline_webp' | string;
  bytes: number;
}

export interface ShopSettings {
  shopName: string;
  shopCategory: ShopCategory;
  phone: string;
  address: string;
  gstin: string;
  currencySymbol: string;
  taxInclusive: boolean;
  defaultPaperSize: PaperSize;
  cashierMaxDiscountPct: number;
  invoiceFooter: string;
  setupCompleted: boolean;
  customCategories?: string[];
  autoClearHistoryDays?: number | null;
  lastCleanupAt?: string | null;
  upiId?: string;
  invoicePrefix?: string;
  showGstBreakdown?: boolean;
  showAmountInWords?: boolean;
  showHsnOnInvoice?: boolean;
  defaultGstPercent?: string;
  logoUrl?: string;
  logoPublicId?: string;
  tagline?: string;
  brandColor?: string;
  invoiceTemplate?: 'modern' | 'classic';
  showLogoOnInvoice?: boolean;
  showCustomerOnInvoice?: boolean;
}

export type OtpPurpose = 'signup' | 'login' | 'reset_password';

export interface OtpRequestResult {
  sent: boolean;
  channel: string;
  maskedTarget: string;
  expiresInSeconds: number;
  devPreviewCode?: string | null;
}

export interface ProductBatch {
  id: string;
  batchNo: string;
  expiryDate: string; // YYYY-MM-DD
  quantity: number;
  costPrice?: string; // Admin only
}

export interface Product {
  id: string;
  name: string;
  barcode?: string;
  hsnCode?: string;
  category: string;
  productType: ShopCategory;
  unit: string;
  sellingPrice: string;
  costPrice?: string; // Omitted for Cashier by backend
  taxPercent: string;
  stockQty: number;
  minStockAlert: number;
  description?: string;
  // Pharmacy / batched
  hasBatches?: boolean;
  batches?: ProductBatch[];
  manufacturer?: string;
  // Books
  isbn?: string;
  author?: string;
  publisher?: string;
  // Media & 3D
  imageDataUrl?: string;
  imagePublicId?: string;
  colorHex?: string;
  shape3d?: Shape3D;
  dimensionsCm?: { width: number; height: number; depth: number };
  updatedAt: string;
}

export interface CartItem {
  lineId: string;
  productId?: string; // Undefined for unregistered Quick Item
  name: string;
  hsnCode?: string;
  unit: string;
  quantity: number;
  unitPrice: string;
  costPrice?: string;
  taxPercent: string;
  discountMode: 'amount' | 'percent';
  discountValue: string;
  batchId?: string;
  batchNo?: string;
  expiryDate?: string;
  isQuickItem?: boolean;
  saveToInventory?: boolean;
  priceOverridden?: boolean;
  taxInclusive?: boolean;
}

export interface DraftCart {
  id: string; // 'active_cart'
  idempotencyKey: string;
  items: CartItem[];
  billDiscountMode: 'amount' | 'percent';
  billDiscountValue: string;
  customerId?: string;
  customerName: string;
  customerMobile: string;
  paymentMethod: PaymentMethod;
  cashReceived: string;
  notes: string;
  updatedAt: string;
}

export interface HeldBill {
  id: string;
  label: string;
  cart: DraftCart;
  heldAt: string;
}

export interface BillLineItem {
  id: string;
  productId?: string;
  name: string;
  hsnCode?: string;
  unit: string;
  quantity: number;
  returnedQuantity: number;
  unitPrice: string;
  taxPercent: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
  batchNo?: string;
}

export interface Bill {
  id: string;
  billNumber: string;
  idempotencyKey: string;
  createdAt: string;
  cashierName: string;
  customerId?: string;
  customerName?: string;
  customerMobile?: string;
  paymentMethod: PaymentMethod;
  status: 'completed' | 'cancelled' | 'partial_return' | 'returned';
  taxInclusive: boolean;
  items: BillLineItem[];
  itemsSubtotal: string;
  itemDiscountTotal: string;
  billDiscountAmount: string;
  taxableTotal: string;
  taxTotal: string;
  grandTotal: string;
  amountPaid: string;
  changeDue: string;
  balanceDue: string;
  grossProfit?: string; // Admin only, never shown on customer invoice
  notes?: string;
}

export interface Customer {
  id: string;
  name: string;
  mobile: string;
  address?: string;
  totalSpent: string;
  creditBalance: string; // Positive means customer owes shopkeeper
  lastVisitAt?: string;
}

export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  date: string;
  type: 'bill_credit' | 'payment_received' | 'return_credit';
  reference: string;
  amount: string; // + adds due, - reduces due
  balanceAfter: string;
  notes?: string;
}

export interface StockPurchase {
  id: string;
  supplierName: string;
  invoiceRef: string;
  purchasedAt: string;
  items: {
    productId: string;
    productName: string;
    quantity: number;
    costPrice?: string;
    sellingPrice?: string;
    batchNo?: string;
    expiryDate?: string;
  }[];
  totalCost?: string;
}

export interface DashboardSummary {
  todaySales: string;
  todayGrossProfit?: string; // Admin only
  todayBillCount: number;
  totalStockValue?: string; // Admin only
  totalCustomerDues: string;
  lowStockItems: Product[];
  outOfStockItems: Product[];
  expiringSoonItems: {
    productId: string;
    productName: string;
    batchNo: string;
    expiryDate: string;
    quantity: number;
  }[];
  recentBills: Bill[];
  salesTrend7d: { date: string; sales: number; bills: number }[];
  paymentBreakdown: { method: string; amount: number }[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
