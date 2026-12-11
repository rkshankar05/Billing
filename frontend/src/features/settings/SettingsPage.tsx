import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Cloud,
  Database,
  History,
  ImagePlus,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  Shield,
  Store,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ShopTypeSelector } from '@/components/ShopTypeSelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { InvoicePrintView } from '@/features/invoices/InvoicePrintView';
import { apiFetch, apiUploadFile, USE_MOCKS } from '@/lib/api/client';
import { compressImageToWebP } from '@/lib/image/compressToWebP';
import { mockSimulation, resetMockDb } from '@/lib/api/mockRouter';
import { idbDelete } from '@/lib/storage/idb';
import type {
  AuthUser,
  Bill,
  CleanupHistoryResult,
  ClearShopDataResult,
  IntegrationStatus,
  MediaUploadResponse,
  PaperSize,
  ShopSettings,
} from '@/lib/types/domain';
import { formatDateTime } from '@/lib/utils';

type SettingsSection =
  | 'profile'
  | 'invoice'
  | 'taxes'
  | 'categories'
  | 'cleanup'
  | 'staff'
  | 'cloud';

const RETENTION_OPTIONS: { label: string; days: number | null; desc: string }[] = [
  { label: 'Off (Keep All)', days: null, desc: 'Never auto-clear' },
  { label: '30 Days', days: 30, desc: 'Clear > 1 month' },
  { label: '60 Days', days: 60, desc: 'Clear > 2 months' },
  { label: '90 Days', days: 90, desc: 'Clear > 3 months' },
  { label: '180 Days', days: 180, desc: 'Clear > 6 months' },
  { label: '1 Year', days: 365, desc: 'Clear > 365 days' },
];

const SAMPLE_PREVIEW_BILL: Bill = {
  id: 'preview-bill',
  billNumber: 'INV-1042',
  idempotencyKey: 'preview-key',
  createdAt: new Date().toISOString(),
  cashierName: 'Owner',
  customerName: 'Rohan Sharma',
  customerMobile: '9876543210',
  paymentMethod: 'upi',
  status: 'completed',
  taxInclusive: true,
  items: [
    {
      id: 'pi-1',
      name: 'Amul Butter 500g',
      hsnCode: '0405',
      unit: 'pcs',
      quantity: 2,
      returnedQuantity: 0,
      unitPrice: '275.00',
      taxPercent: '12',
      discountAmount: '0.00',
      taxableAmount: '491.07',
      taxAmount: '58.93',
      lineTotal: '550.00',
    },
    {
      id: 'pi-2',
      name: 'Classmate Notebook A4',
      hsnCode: '4820',
      unit: 'pcs',
      quantity: 3,
      returnedQuantity: 0,
      unitPrice: '60.00',
      taxPercent: '12',
      discountAmount: '0.00',
      taxableAmount: '160.71',
      taxAmount: '19.29',
      lineTotal: '180.00',
    },
  ],
  itemsSubtotal: '730.00',
  itemDiscountTotal: '0.00',
  billDiscountAmount: '0.00',
  taxableTotal: '651.78',
  taxTotal: '78.22',
  grandTotal: '730.00',
  amountPaid: '730.00',
  changeDue: '0.00',
  balanceDue: '0.00',
};

export function SettingsPage() {
  const { isAdmin, settings, refreshSettings, refreshShops } = useAuth();
  const queryClient = useQueryClient();

  const [section, setSection] = useState<SettingsSection>('profile');
  const [form, setForm] = useState<ShopSettings | null>(settings);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [previewPaper, setPreviewPaper] = useState<PaperSize>('80mm');
  const [newCategoryInput, setNewCategoryInput] = useState('');

  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<CleanupHistoryResult | null>(null);

  const [clearDbOpen, setClearDbOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [clearIncludeStaff, setClearIncludeStaff] = useState(false);
  const [clearDbError, setClearDbError] = useState<string | null>(null);
  const [clearDbResult, setClearDbResult] = useState<ClearShopDataResult | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [coldStartMs, setColdStartMs] = useState(mockSimulation.coldStartDelayMs);

  const [staffName, setStaffName] = useState('');
  const [staffIdentifier, setStaffIdentifier] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffCanEditPrice, setStaffCanEditPrice] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setForm(settings);
      setPreviewPaper(settings.defaultPaperSize);
    }
  }, [settings]);

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch<AuthUser[]>('/api/users'),
    enabled: isAdmin,
  });

  const { data: integrations } = useQuery({
    queryKey: ['integrations'],
    queryFn: () => apiFetch<IntegrationStatus>('/api/system/integrations'),
    enabled: isAdmin,
  });

  const saveMutation = useMutation({
    mutationFn: (payload: ShopSettings) =>
      apiFetch<ShopSettings>('/api/settings', { method: 'PUT', body: payload }),
    onSuccess: async () => {
      await Promise.all([refreshSettings(), refreshShops()]);
      void queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['products-valuation'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      setSavedMsg('Settings saved!');
      setTimeout(() => setSavedMsg(null), 3000);
    },
  });

  const clearDbMutation = useMutation({
    mutationFn: () =>
      apiFetch<ClearShopDataResult>('/api/system/clear-data', {
        method: 'POST',
        body: {
          confirmText: clearConfirmText.trim(),
          includeStaff: clearIncludeStaff,
        },
      }),
    onSuccess: async (res) => {
      await idbDelete('active_cart');
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
      setClearDbResult(res);
      setClearDbOpen(false);
      setClearConfirmText('');
      setClearIncludeStaff(false);
      setClearDbError(null);
      setSavedMsg('Shop database data cleared!');
      setTimeout(() => setSavedMsg(null), 4000);
    },
    onError: (err) => {
      setClearDbError(err instanceof Error ? err.message : 'Failed to clear database data');
    },
  });

  const cleanupMutation = useMutation({
    mutationFn: (retentionDays: number) =>
      apiFetch<CleanupHistoryResult>('/api/customers/cleanup-history', {
        method: 'POST',
        body: { retentionDays },
      }),
    onSuccess: (res) => {
      setCleanupResult(res);
      setCleanupConfirmOpen(false);
      setForm((prev) => (prev ? { ...prev, lastCleanupAt: new Date().toISOString() } : prev));
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-ledger'] });
    },
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      apiFetch<AuthUser>('/api/users', {
        method: 'POST',
        body: {
          name: staffName,
          identifier: staffIdentifier,
          password: staffPassword,
          canEditPrice: staffCanEditPrice,
        },
      }),
    onSuccess: () => {
      setStaffName('');
      setStaffIdentifier('');
      setStaffPassword('');
      setStaffCanEditPrice(false);
      setStaffError(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      setStaffError(err instanceof Error ? err.message : 'Failed to create cashier');
    },
  });

  const toggleUserPriceMutation = useMutation({
    mutationFn: ({ id, canEditPrice }: { id: string; canEditPrice: boolean }) =>
      apiFetch<AuthUser>(`/api/users/${id}`, {
        method: 'PATCH',
        body: { canEditPrice },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const completeness = useMemo(() => {
    if (!form) return { pct: 0, done: 0, total: 5 };
    const checks = [
      Boolean(form.shopName.trim()),
      Boolean(form.phone.trim()),
      Boolean(form.address.trim()),
      Boolean(form.gstin.trim() || form.upiId?.trim()),
      Boolean(form.invoiceFooter.trim()),
    ];
    const done = checks.filter(Boolean).length;
    return { pct: Math.round((done / checks.length) * 100), done, total: checks.length };
  }, [form]);

  if (!isAdmin) {
    return (
      <Card className="p-8 text-center text-sm text-destructive">
        Access denied. Settings are restricted to Admin users.
      </Card>
    );
  }

  if (!form) return null;

  const navItems: {
    id: SettingsSection;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'profile', label: 'Business Profile', desc: 'Shop name, address, UPI', icon: Store },
    { id: 'invoice', label: 'Invoice & Print', desc: 'Prefix, GST split, preview', icon: Printer },
    { id: 'taxes', label: 'Taxes & Pricing', desc: 'GST mode, cashier discount', icon: Percent },
    { id: 'categories', label: 'Categories & Inventory', desc: 'Custom item groups', icon: Tag },
    { id: 'cleanup', label: 'Data & Cleanup', desc: 'Auto-clear logs & wipe DB', icon: History },
    { id: 'staff', label: 'Staff & Roles', desc: 'Cashiers & permissions', icon: Shield },
    { id: 'cloud', label: 'Cloud & System', desc: 'Supabase, Cloudinary & DB', icon: Cloud },
  ];

  const customCategories = form.customCategories ?? [];

  const addCustomCategory = () => {
    const val = newCategoryInput.trim();
    if (!val) return;
    if (!customCategories.some((c) => c.toLowerCase() === val.toLowerCase())) {
      setForm({ ...form, customCategories: [...customCategories, val] });
    }
    setNewCategoryInput('');
  };

  const previewBill: Bill = {
    ...SAMPLE_PREVIEW_BILL,
    billNumber: `${form.invoicePrefix || 'INV-'}1042`,
    taxInclusive: form.taxInclusive,
  };

  const clearDbCard = (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-destructive text-base">
          <AlertTriangle className="h-5 w-5" /> Clear My Database Data
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Permanently wipe all business records for <strong>{form.shopName}</strong> (products,
          categories, bills, customers &amp; credit ledger, stock purchases, held bills, and local
          draft cart). Your shop profile, Admin login, and other shops remain untouched.
        </p>
        {clearDbResult && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            Cleared {clearDbResult.clearedProducts} product(s), {clearDbResult.clearedCategories}{' '}
            category(s), {clearDbResult.clearedBills} bill(s), {clearDbResult.clearedCustomers}{' '}
            customer(s), {clearDbResult.clearedPurchases} purchase(s), and{' '}
            {clearDbResult.clearedHeldBills} held bill(s)
            {clearDbResult.clearedStaff > 0 ? `, plus ${clearDbResult.clearedStaff} staff account(s)` : ''}.
          </div>
        )}
        <Button
          type="button"
          variant="destructive"
          onClick={() => {
            setClearConfirmText('');
            setClearIncludeStaff(false);
            setClearDbError(null);
            setClearDbOpen(true);
          }}
        >
          <Trash2 className="h-4 w-4" /> Clear My Database Data
        </Button>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      {/* Header + Setup Completeness */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Store &amp; Billing Settings</h2>
            <p className="text-xs text-muted-foreground">
              Configure your GST tax invoice, UPI payment handle, categories, and counter staff
            </p>
          </div>
          <div className="flex items-center gap-3">
            {savedMsg && (
              <Badge variant="success" className="gap-1">
                <Check className="h-3 w-3" /> {savedMsg}
              </Badge>
            )}
            <Button
              onClick={() => saveMutation.mutate({ ...form, setupCompleted: true })}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? 'Saving…' : 'Save All Changes'}
            </Button>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${completeness.pct}%` }}
            />
          </div>
          <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
            Profile {completeness.pct}% complete ({completeness.done}/{completeness.total})
          </span>
        </div>
      </Card>

      {/* Left Navigation Rail + Right Detail Workspace */}
      <div className="grid lg:grid-cols-[240px_1fr] gap-4 items-start">
        <Card className="p-2 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'hover:bg-muted text-foreground'
                }`}
              >
                <Icon className="h-4 w-4 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-tight">{item.label}</p>
                  <p
                    className={`text-[11px] truncate ${
                      active ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </Card>

        <div className="space-y-4">
          {section === 'profile' && (
            <Card>
              <CardHeader>
                <CardTitle>Business Profile</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-muted/20 p-3">
                  {form.logoUrl ? (
                    <img
                      src={form.logoUrl}
                      alt={form.shopName || 'Company Logo'}
                      className="h-16 w-16 rounded-xl object-cover border border-border bg-card shrink-0"
                    />
                  ) : (
                    <div className="h-16 w-16 rounded-xl border border-dashed border-border bg-card flex items-center justify-center text-muted-foreground shrink-0">
                      <Store className="h-6 w-6" />
                    </div>
                  )}
                  <div className="space-y-1.5 flex-1 min-w-[200px]">
                    <p className="text-sm font-medium">Company Logo / Profile Picture</p>
                    <p className="text-xs text-muted-foreground">
                      Shown in your sidebar and printed on customer Tax Invoices (auto-compressed WebP &lt; 200 KB).
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card hover:bg-muted px-3 py-1.5 text-xs font-medium cursor-pointer">
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>{form.logoUrl ? 'Change Logo' : 'Upload Logo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            try {
                              const compressed = await compressImageToWebP(file);
                              const webpFile = new File([compressed.blob], 'logo.webp', {
                                type: 'image/webp',
                              });
                              const uploaded = await apiUploadFile<MediaUploadResponse>(
                                '/api/media/upload',
                                webpFile
                              );
                              setForm((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      logoUrl: uploaded.url,
                                      logoPublicId: uploaded.publicId ?? undefined,
                                    }
                                  : prev
                              );
                              setSavedMsg('Logo uploaded — click Save Settings to persist.');
                            } catch (err) {
                              setSavedMsg(err instanceof Error ? err.message : 'Logo upload failed');
                            } finally {
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                      {form.logoUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setForm((prev) =>
                              prev ? { ...prev, logoUrl: '', logoPublicId: '' } : prev
                            )
                          }
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Shop Name</label>
                    <Input
                      value={form.shopName}
                      onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Shop Type</label>
                    <ShopTypeSelector
                      value={form.shopCategory}
                      onChange={(val) => setForm({ ...form, shopCategory: val })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Phone</label>
                    <Input
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="9876543210"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">GSTIN (Optional)</label>
                    <Input
                      value={form.gstin}
                      onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                      placeholder="27ABCDE1234F1Z5"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-sm font-medium">Shop UPI ID (Shown on Invoices)</label>
                    <Input
                      value={form.upiId ?? ''}
                      onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                      placeholder="myshop@okaxis or 9876543210@ybl"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-sm font-medium">Shop Tagline (Shown on Receipt Header)</label>
                    <Input
                      value={form.tagline ?? 'Quality products. Better service.'}
                      onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                      placeholder="Quality products. Better service."
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-sm font-medium">Shop Address</label>
                    <Input
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="12 Main Market Road, City"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {section === 'invoice' && (
            <div className="grid xl:grid-cols-2 gap-4 items-start">
              <Card>
                <CardHeader>
                  <CardTitle>Invoice &amp; Print Configuration</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Invoice Prefix</label>
                      <Input
                        value={form.invoicePrefix ?? 'INV-'}
                        onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })}
                        placeholder="INV-"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Default Paper Size</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['a4', '80mm', '58mm'] as const).map((sz) => (
                          <Button
                            key={sz}
                            type="button"
                            size="sm"
                            variant={form.defaultPaperSize === sz ? 'default' : 'outline'}
                            onClick={() => {
                              setForm({ ...form, defaultPaperSize: sz });
                              setPreviewPaper(sz);
                            }}
                          >
                            {sz.toUpperCase()}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Receipt Style</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['modern', 'classic'] as const).map((tpl) => (
                          <Button
                            key={tpl}
                            type="button"
                            size="sm"
                            variant={(form.invoiceTemplate ?? 'modern') === tpl ? 'default' : 'outline'}
                            onClick={() => setForm({ ...form, invoiceTemplate: tpl })}
                          >
                            {tpl === 'modern' ? 'Modern Dark' : 'Classic'}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Brand Header Color</label>
                      <div className="flex items-center gap-1.5">
                        {['#171717', '#0f172a', '#4338ca', '#059669', '#b91c1c'].map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setForm({ ...form, brandColor: col })}
                            className={`h-7 w-7 rounded-full border-2 cursor-pointer ${
                              (form.brandColor || '#171717').toLowerCase() === col
                                ? 'border-primary scale-110'
                                : 'border-transparent'
                            }`}
                            style={{ backgroundColor: col }}
                            title={col}
                          />
                        ))}
                        <input
                          type="color"
                          value={form.brandColor || '#171717'}
                          onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
                          className="h-7 w-8 rounded border border-input bg-transparent cursor-pointer"
                          title="Custom Brand Color"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-border p-3 bg-muted/20">
                    <label className="flex items-center justify-between text-sm cursor-pointer">
                      <span>Show Logo / Store Icon on Bill</span>
                      <input
                        type="checkbox"
                        checked={form.showLogoOnInvoice !== false}
                        onChange={(e) => setForm({ ...form, showLogoOnInvoice: e.target.checked })}
                        className="h-4 w-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-sm cursor-pointer">
                      <span>Show Customer Name on Bill</span>
                      <input
                        type="checkbox"
                        checked={form.showCustomerOnInvoice !== false}
                        onChange={(e) => setForm({ ...form, showCustomerOnInvoice: e.target.checked })}
                        className="h-4 w-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-sm cursor-pointer">
                      <span>Show CGST + SGST (50%/50%) Split</span>
                      <input
                        type="checkbox"
                        checked={form.showGstBreakdown !== false}
                        onChange={(e) => setForm({ ...form, showGstBreakdown: e.target.checked })}
                        className="h-4 w-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-sm cursor-pointer">
                      <span>Show HSN / SAC Code on Invoice</span>
                      <input
                        type="checkbox"
                        checked={form.showHsnOnInvoice !== false}
                        onChange={(e) => setForm({ ...form, showHsnOnInvoice: e.target.checked })}
                        className="h-4 w-4"
                      />
                    </label>
                    <label className="flex items-center justify-between text-sm cursor-pointer">
                      <span>Show Amount in Words (A4 Invoice)</span>
                      <input
                        type="checkbox"
                        checked={form.showAmountInWords !== false}
                        onChange={(e) => setForm({ ...form, showAmountInWords: e.target.checked })}
                        className="h-4 w-4"
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Footer Message</label>
                    <select
                      value={
                        [
                          'Thank you! Visit again.',
                          'Goods once sold will not be taken back.',
                          'No exchange or return without original bill.',
                          'Support local business. Thank you!',
                        ].includes(form.invoiceFooter)
                          ? form.invoiceFooter
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          setForm({ ...form, invoiceFooter: e.target.value });
                        }
                      }}
                      className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                    >
                      <option value="Thank you! Visit again.">Thank you! Visit again.</option>
                      <option value="Goods once sold will not be taken back.">
                        Goods once sold will not be taken back.
                      </option>
                      <option value="No exchange or return without original bill.">
                        No exchange or return without original bill.
                      </option>
                      <option value="Support local business. Thank you!">
                        Support local business. Thank you!
                      </option>
                      <option value="__custom__">Custom footer message…</option>
                    </select>
                    <Input
                      value={form.invoiceFooter}
                      onChange={(e) => setForm({ ...form, invoiceFooter: e.target.value })}
                      placeholder="Thank you! Visit again."
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-base">Live Invoice Preview</CardTitle>
                  <div className="flex gap-1">
                    {(['a4', '80mm', '58mm'] as const).map((sz) => (
                      <Button
                        key={sz}
                        type="button"
                        size="sm"
                        variant={previewPaper === sz ? 'default' : 'outline'}
                        onClick={() => setPreviewPaper(sz)}
                      >
                        {sz.toUpperCase()}
                      </Button>
                    ))}
                  </div>
                </CardHeader>
                <CardContent className="bg-muted/30 p-3 rounded-b-xl overflow-x-auto">
                  <InvoicePrintView bill={previewBill} settings={form} paperSize={previewPaper} />
                </CardContent>
              </Card>
            </div>
          )}

          {section === 'taxes' && (
            <Card>
              <CardHeader>
                <CardTitle>Taxes &amp; Counter Pricing Rules</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <label className="flex items-center justify-between rounded-lg border border-border p-3 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">Tax-Inclusive Pricing (MRP Mode)</p>
                    <p className="text-xs text-muted-foreground">
                      When enabled, GST is extracted from the selling price instead of added on top.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.taxInclusive}
                    onChange={(e) => setForm({ ...form, taxInclusive: e.target.checked })}
                    className="h-4 w-4"
                  />
                </label>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Default Shop GST %</label>
                    <select
                      value={form.defaultGstPercent ?? '0'}
                      onChange={(e) => setForm({ ...form, defaultGstPercent: e.target.value })}
                      className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                    >
                      <option value="0">0% (No GST / Exempt)</option>
                      <option value="5">5% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST</option>
                      <option value="28">28% GST</option>
                    </select>
                    <p className="text-[11px] text-muted-foreground">
                      Auto-applied to new inventory &amp; quick items.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Currency Symbol</label>
                    <Input
                      value={form.currencySymbol}
                      onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Max Cashier Discount (%)</label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      value={form.cashierMaxDiscountPct}
                      onChange={(e) =>
                        setForm({ ...form, cashierMaxDiscountPct: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {section === 'categories' && (
            <Card>
              <CardHeader>
                <CardTitle>Custom Product Categories</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-2">
                  <Input
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    placeholder="Add custom category (e.g. Ayush Remedies, Gift Packs)"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomCategory();
                      }
                    }}
                  />
                  <Button type="button" variant="outline" onClick={addCustomCategory}>
                    <Plus className="h-4 w-4" /> Add
                  </Button>
                </div>
                {customCategories.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No custom categories yet. You can add any category above or while creating a product.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {customCategories.map((cat) => (
                      <Badge key={cat} variant="secondary" className="gap-1.5 py-1 px-2.5 text-xs">
                        {cat}
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              customCategories: customCategories.filter((c) => c !== cat),
                            })
                          }
                          className="hover:text-destructive cursor-pointer"
                          aria-label={`Remove ${cat}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {section === 'cleanup' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Auto-Clear Settled Customer History</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Automatically delete settled bills and ledger records older than the selected period.
                    Customers with pending Udhar/credit dues are always skipped safely.
                  </p>
                  <div className="grid sm:grid-cols-3 gap-2">
                    {RETENTION_OPTIONS.map((opt) => {
                      const active = (form.autoClearHistoryDays ?? null) === opt.days;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setForm({ ...form, autoClearHistoryDays: opt.days })}
                          className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border hover:bg-muted/40'
                          }`}
                        >
                          <p className="text-sm font-semibold">{opt.label}</p>
                          <p className="text-[11px] text-muted-foreground">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                    <div className="text-xs text-muted-foreground">
                      {form.lastCleanupAt
                        ? `Last cleanup: ${formatDateTime(form.lastCleanupAt)}`
                        : 'No cleanup has been run yet.'}
                    </div>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={!form.autoClearHistoryDays || cleanupMutation.isPending}
                      onClick={() => setCleanupConfirmOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" /> Run Cleanup Now
                    </Button>
                  </div>

                  {cleanupResult && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                      Cleared {cleanupResult.clearedBills} bill(s) and {cleanupResult.clearedLedgerEntries}{' '}
                      ledger entry(s). Skipped {cleanupResult.skippedDueCustomers} customer(s) with dues.
                    </div>
                  )}
                </CardContent>
              </Card>

              {clearDbCard}
            </div>
          )}

          {section === 'staff' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <UserPlus className="h-5 w-5" /> Add Counter Cashier
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {staffError && (
                    <div className="rounded bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
                      {staffError}
                    </div>
                  )}
                  <div className="grid sm:grid-cols-3 gap-3">
                    <Input
                      placeholder="Staff Name (e.g. Suresh)"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                    />
                    <Input
                      placeholder="Mobile or Email"
                      value={staffIdentifier}
                      onChange={(e) => setStaffIdentifier(e.target.value)}
                    />
                    <Input
                      type="password"
                      placeholder="Password (min 6 chars)"
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={staffCanEditPrice}
                        onChange={(e) => setStaffCanEditPrice(e.target.checked)}
                        className="h-4 w-4"
                      />
                      <span>Allow price editing on New Bill screen</span>
                    </label>
                    <Button
                      type="button"
                      disabled={
                        !staffName.trim() ||
                        !staffIdentifier.trim() ||
                        staffPassword.length < 6 ||
                        createStaffMutation.isPending
                      }
                      onClick={() => createStaffMutation.mutate()}
                    >
                      {createStaffMutation.isPending ? 'Creating…' : 'Create Cashier'}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Team Members</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-border">
                  {users.map((u) => (
                    <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-sm">
                          {u.name}{' '}
                          <Badge variant={u.role === 'admin' ? 'default' : 'secondary'}>
                            {u.role}
                          </Badge>
                        </p>
                        <p className="text-xs text-muted-foreground">{u.email || u.mobile || u.username}</p>
                      </div>
                      {u.role === 'cashier' && (
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={u.canEditPrice}
                            onChange={(e) =>
                              toggleUserPriceMutation.mutate({
                                id: u.id,
                                canEditPrice: e.target.checked,
                              })
                            }
                            className="h-4 w-4"
                          />
                          <span>Can edit price</span>
                        </label>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}

          {section === 'cloud' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="h-5 w-5" /> Cloud &amp; System Diagnostics
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-xs text-muted-foreground">Database Engine</p>
                      <p className="font-semibold text-sm mt-0.5">
                        {integrations?.databaseEngine || (USE_MOCKS ? 'Browser Mock' : 'SQLite / Postgres')}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-xs text-muted-foreground">Supabase Postgres</p>
                      <Badge
                        variant={integrations?.supabaseDbConfigured ? 'success' : 'secondary'}
                        className="mt-1"
                      >
                        {integrations?.supabaseDbConfigured ? 'Connected' : 'Local SQLite'}
                      </Badge>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-xs text-muted-foreground">Cloudinary Media</p>
                      <Badge
                        variant={integrations?.cloudinaryConfigured ? 'success' : 'secondary'}
                        className="mt-1"
                      >
                        {integrations?.cloudinaryConfigured ? 'Connected' : 'Inline WebP'}
                      </Badge>
                    </div>
                  </div>

                  {USE_MOCKS && (
                    <div className="pt-3 border-t border-border space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">Cold-Start Delay Simulation (ms)</p>
                          <p className="text-xs text-muted-foreground">
                            Test the &quot;starting up&quot; status banner when delay &gt; 2500ms
                          </p>
                        </div>
                        <Input
                          type="number"
                          className="w-28"
                          value={coldStartMs}
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            setColdStartMs(v);
                            mockSimulation.coldStartDelayMs = v;
                          }}
                        />
                      </div>
                      <Button variant="destructive" size="sm" onClick={() => setResetOpen(true)}>
                        <RefreshCw className="h-4 w-4" /> Reset Mock Demo Database
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {clearDbCard}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={cleanupConfirmOpen}
        onClose={() => setCleanupConfirmOpen(false)}
        title="Run Settled History Cleanup?"
        description={`This will permanently delete settled bills and ledger entries older than ${form.autoClearHistoryDays ?? 90} days. Customers with unpaid dues will NOT be touched.`}
        confirmLabel="Yes, Clear Old History"
        onConfirm={() => {
          if (form.autoClearHistoryDays) cleanupMutation.mutate(form.autoClearHistoryDays);
        }}
      />

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset Demo Data?"
        description="Restores sample products and clears created mock bills."
        confirmLabel="Reset Data"
        onConfirm={async () => {
          await resetMockDb();
          window.location.reload();
        }}
      />

      <Modal
        open={clearDbOpen}
        onClose={() => setClearDbOpen(false)}
        title="Clear My Database Data?"
        description={`This permanently deletes all records for "${form.shopName}" in the database. This action cannot be undone.`}
      >
        <div className="space-y-4">
          {clearDbError && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
              {clearDbError}
            </div>
          )}

          <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
            <li>All Inventory Products &amp; Batches</li>
            <li>All Custom Categories</li>
            <li>All Bills, Invoices &amp; Held Bills</li>
            <li>All Customers &amp; Credit Ledger Entries</li>
            <li>All Stock Purchase Records</li>
          </ul>

          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer rounded-lg border border-border p-2.5">
            <input
              type="checkbox"
              checked={clearIncludeStaff}
              onChange={(e) => setClearIncludeStaff(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Also delete staff cashier accounts for this shop</span>
          </label>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">
              Type <code className="px-1 py-0.5 rounded bg-muted font-bold">CLEAR</code> to confirm
            </label>
            <Input
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="CLEAR"
              autoFocus
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setClearDbOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                clearConfirmText.trim().toUpperCase() !== 'CLEAR' || clearDbMutation.isPending
              }
              onClick={() => clearDbMutation.mutate()}
            >
              {clearDbMutation.isPending ? 'Clearing…' : 'Permanently Clear Data'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
