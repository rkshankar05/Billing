import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, ChevronRight, ImagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { useTranslation } from '@/i18n';
import { apiFetch, apiUploadFile } from '@/lib/api/client';
import { compressImageToWebP } from '@/lib/image/compressToWebP';
import {
  type MediaUploadResponse,
  type Product,
  type Shape3D,
  type ShopCategory,
} from '@/lib/types/domain';
import { generateUuid } from '@/lib/utils';

const productSchema = z.object({
  name: z.string().min(1, 'Product name is required'),
  sellingPrice: z.string().min(1, 'Selling price is required'),
  stockQty: z.coerce.number().min(0, 'Stock cannot be negative'),
  unit: z.string().min(1, 'Unit is required'),
  category: z.string().min(1, 'Category is required'),
  productType: z.string().min(1, 'Product type is required'),
  barcode: z.string().optional(),
  hsnCode: z.string().optional(),
  // Type-specific
  manufacturer: z.string().optional(),
  batchNo: z.string().optional(),
  expiryDate: z.string().optional(),
  isbn: z.string().optional(),
  author: z.string().optional(),
  publisher: z.string().optional(),
  // Advanced
  costPrice: z.string().optional(),
  taxPercent: z.string(),
  minStockAlert: z.coerce.number().min(0),
  description: z.string().optional(),
  colorHex: z.string(),
  shape3d: z.enum(['box', 'book', 'bottle', 'cylinder']),
  widthCm: z.coerce.number().min(1),
  heightCm: z.coerce.number().min(1),
  depthCm: z.coerce.number().min(1),
});

type ProductFormValues = z.infer<typeof productSchema>;

interface ProductFormModalProps {
  open: boolean;
  onClose: () => void;
  initialProduct?: Product | null;
  onSave: (payload: Omit<Product, 'id' | 'updatedAt'>) => Promise<void>;
}

export function ProductFormModal({
  open,
  onClose,
  initialProduct,
  onSave,
}: ProductFormModalProps) {
  const { t } = useTranslation();
  const { isAdmin, settings, user } = useAuth();
  const queryClient = useQueryClient();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [trackBatches, setTrackBatches] = useState(false);
  const [trackBookDetails, setTrackBookDetails] = useState(false);
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(
    initialProduct?.imageDataUrl
  );
  const [imagePublicId, setImagePublicId] = useState<string | undefined>(
    initialProduct?.imagePublicId
  );
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageInfo, setImageInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: categories = [], isFetched: categoriesLoaded } = useQuery({
    queryKey: ['product-categories', user?.shopId],
    queryFn: () => apiFetch<string[]>('/api/products/categories'),
    enabled: open,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: initialProduct?.name ?? '',
      sellingPrice: initialProduct?.sellingPrice ?? '',
      stockQty: initialProduct?.stockQty ?? 0,
      unit: initialProduct?.unit ?? 'pcs',
      category: initialProduct?.category ?? '',
      productType: (initialProduct?.productType ??
        settings?.shopCategory ??
        'General Retail') as ShopCategory,
      barcode: initialProduct?.barcode ?? '',
      hsnCode: initialProduct?.hsnCode ?? '',
      manufacturer: initialProduct?.manufacturer ?? '',
      batchNo: initialProduct?.batches?.[0]?.batchNo ?? '',
      expiryDate: initialProduct?.batches?.[0]?.expiryDate ?? '',
      isbn: initialProduct?.isbn ?? '',
      author: initialProduct?.author ?? '',
      publisher: initialProduct?.publisher ?? '',
      costPrice: initialProduct?.costPrice ?? '',
      taxPercent: initialProduct?.taxPercent ?? settings?.defaultGstPercent ?? '0',
      minStockAlert: initialProduct?.minStockAlert ?? 5,
      description: initialProduct?.description ?? '',
      colorHex: initialProduct?.colorHex ?? '#4338ca',
      shape3d: (initialProduct?.shape3d ?? 'box') as Shape3D,
      widthCm: initialProduct?.dimensionsCm?.width ?? 10,
      heightCm: initialProduct?.dimensionsCm?.height ?? 15,
      depthCm: initialProduct?.dimensionsCm?.depth ?? 6,
    },
  });

  useEffect(() => {
    if (open) {
      const pType = (initialProduct?.productType ??
        settings?.shopCategory ??
        'General Retail') as ShopCategory;
      const pTypeLower = pType.toLowerCase();
      setCustomCategoryMode(false);
      setTrackBatches(
        Boolean(
          initialProduct?.hasBatches ||
            initialProduct?.batches?.length ||
            pTypeLower.includes('pharmacy') ||
            pTypeLower.includes('bakery') ||
            pTypeLower.includes('dairy')
        )
      );
      setTrackBookDetails(
        Boolean(
          initialProduct?.isbn ||
            initialProduct?.author ||
            pTypeLower.includes('book')
        )
      );
      setImageDataUrl(initialProduct?.imageDataUrl);
      setImagePublicId(initialProduct?.imagePublicId);
      setImageInfo(null);
      setError(null);
      reset({
        name: initialProduct?.name ?? '',
        sellingPrice: initialProduct?.sellingPrice ?? '',
        stockQty: initialProduct?.stockQty ?? 0,
        unit: initialProduct?.unit ?? 'pcs',
        category: initialProduct?.category ?? '',
        productType: (initialProduct?.productType ??
          settings?.shopCategory ??
          'General Retail') as ShopCategory,
        barcode: initialProduct?.barcode ?? '',
        hsnCode: initialProduct?.hsnCode ?? '',
        manufacturer: initialProduct?.manufacturer ?? '',
        batchNo: initialProduct?.batches?.[0]?.batchNo ?? '',
        expiryDate: initialProduct?.batches?.[0]?.expiryDate ?? '',
        isbn: initialProduct?.isbn ?? '',
        author: initialProduct?.author ?? '',
        publisher: initialProduct?.publisher ?? '',
        costPrice: initialProduct?.costPrice ?? '',
        taxPercent: initialProduct?.taxPercent ?? settings?.defaultGstPercent ?? '0',
        minStockAlert: initialProduct?.minStockAlert ?? 5,
        description: initialProduct?.description ?? '',
        colorHex: initialProduct?.colorHex ?? '#4338ca',
        shape3d: (initialProduct?.shape3d ?? 'box') as Shape3D,
        widthCm: initialProduct?.dimensionsCm?.width ?? 10,
        heightCm: initialProduct?.dimensionsCm?.height ?? 15,
        depthCm: initialProduct?.dimensionsCm?.depth ?? 6,
      });
    }
  }, [open, initialProduct, reset, settings?.shopCategory, settings?.defaultGstPercent]);

  const currentCategory = watch('category');

  useEffect(() => {
    if (!open || !categoriesLoaded) return;
    if (categories.length === 0 && !initialProduct?.category) {
      setCustomCategoryMode(true);
    } else if (!customCategoryMode && !currentCategory && categories.length > 0) {
      setValue('category', categories[0] ?? '');
    }
  }, [open, categoriesLoaded, categories, initialProduct?.category, customCategoryMode, currentCategory, setValue]);

  const selectableCategories = Array.from(
    new Set([...categories, initialProduct?.category].filter((c): c is string => Boolean(c && c.trim())))
  );

  const productType = watch('productType');

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setError(null);
    try {
      const { blob, sizeBytes } = await compressImageToWebP(file);
      const uploaded = await apiUploadFile<MediaUploadResponse>(
        '/api/media/upload',
        blob,
        `${file.name.replace(/\.[^.]+$/, '') || 'product'}.webp`
      );
      setImageDataUrl(uploaded.url);
      setImagePublicId(uploaded.publicId ?? undefined);
      const kb = Math.round(sizeBytes / 1024);
      setImageInfo(
        uploaded.storage === 'cloudinary'
          ? `Uploaded to Cloudinary (${kb} KB WebP)`
          : `Compressed WebP (${kb} KB)`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process image');
    } finally {
      setUploadingImage(false);
    }
  };

  const onSubmit = async (values: ProductFormValues) => {
    setError(null);
    try {
      const hasBatchInfo = Boolean(values.batchNo?.trim() && values.expiryDate?.trim());
      const batches =
        hasBatchInfo
          ? [
              {
                id: initialProduct?.batches?.[0]?.id ?? `b-${generateUuid().slice(0, 6)}`,
                batchNo: values.batchNo!.trim(),
                expiryDate: values.expiryDate!.trim(),
                quantity: values.stockQty,
                costPrice: isAdmin ? values.costPrice : undefined,
              },
            ]
          : initialProduct?.batches;

      await onSave({
        name: values.name.trim(),
        sellingPrice: Number(values.sellingPrice || 0).toFixed(2),
        costPrice: isAdmin && values.costPrice ? Number(values.costPrice).toFixed(2) : undefined,
        stockQty: values.stockQty,
        unit: values.unit.trim(),
        category: values.category.trim(),
        productType: values.productType,
        barcode: values.barcode?.trim() || undefined,
        hsnCode: values.hsnCode?.trim() || undefined,
        taxPercent: values.taxPercent || '0',
        minStockAlert: values.minStockAlert,
        description: values.description?.trim() || undefined,
        manufacturer: values.manufacturer?.trim() || undefined,
        hasBatches: Boolean(trackBatches && (hasBatchInfo || initialProduct?.hasBatches)),
        batches: trackBatches ? batches : undefined,
        isbn: trackBookDetails ? values.isbn?.trim() || undefined : undefined,
        author: trackBookDetails ? values.author?.trim() || undefined : undefined,
        publisher: trackBookDetails ? values.publisher?.trim() || undefined : undefined,
        imageDataUrl,
        imagePublicId,
        colorHex: values.colorHex,
        shape3d: values.shape3d,
        dimensionsCm: {
          width: values.widthCm,
          height: values.heightCm,
          depth: values.depthCm,
        },
      });
      void queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['billing-inventory-browse'] });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialProduct ? 'Edit Product' : 'Add Product'}
      className="max-w-2xl"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {error && (
          <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        {/* Essential Details */}
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('inventory.essentialFields')}
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1 sm:col-span-2">
              <label className="text-sm font-medium">Product Name *</label>
              <Input autoFocus {...register('name')} placeholder="e.g., Paracetamol 650mg" />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Selling Price (₹) *</label>
              <Input type="number" step="0.01" {...register('sellingPrice')} />
              {errors.sellingPrice && (
                <p className="text-xs text-destructive">{errors.sellingPrice.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-sm font-medium">Stock Qty *</label>
                <Input type="number" {...register('stockQty')} />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Unit *</label>
                <Input {...register('unit')} placeholder="pcs, strip, kg" />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Category *</label>
              <select
                value={customCategoryMode ? '__custom__' : currentCategory}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setCustomCategoryMode(true);
                    setValue('category', '');
                  } else {
                    setCustomCategoryMode(false);
                    setValue('category', e.target.value);
                  }
                }}
                className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
              >
                {selectableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__custom__">
                  {selectableCategories.length === 0
                    ? '+ Create Your First Category...'
                    : '+ Create New Category...'}
                </option>
              </select>
              {customCategoryMode && (
                <Input
                  {...register('category')}
                  placeholder="Enter your category name"
                  className="mt-1.5"
                  autoFocus
                />
              )}
              {errors.category && (
                <p className="text-xs text-destructive">{errors.category.message}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Shop Type</label>
              <Input
                value={productType}
                readOnly
                className="bg-muted/50 text-muted-foreground cursor-default"
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">Barcode / SKU (Optional)</label>
              <Input {...register('barcode')} placeholder="Scan or type barcode" />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium">HSN / SAC Code (Optional)</label>
              <Input {...register('hsnCode')} placeholder="e.g. 3004, 1006, 4901" />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={trackBatches}
                onChange={(e) => setTrackBatches(e.target.checked)}
                className="h-4 w-4"
              />
              <span>Track Batch &amp; Expiry</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={trackBookDetails}
                onChange={(e) => setTrackBookDetails(e.target.checked)}
                className="h-4 w-4"
              />
              <span>Book / ISBN Details</span>
            </label>
          </div>
        </div>

        {/* Optional Type-specific fields */}
        {trackBatches && (
          <div className="rounded-lg border border-border p-3 bg-muted/30 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Batch &amp; Expiry Details
            </p>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Batch No</label>
                <Input {...register('batchNo')} placeholder="PCM-25A" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Expiry Date</label>
                <Input type="date" {...register('expiryDate')} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Manufacturer</label>
                <Input {...register('manufacturer')} placeholder="Brand / Maker" />
              </div>
            </div>
          </div>
        )}

        {trackBookDetails && (
          <div className="rounded-lg border border-border p-3 bg-muted/30 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Book Details
            </p>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">ISBN</label>
                <Input {...register('isbn')} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Author</label>
                <Input {...register('author')} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Publisher</label>
                <Input {...register('publisher')} />
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Advanced Details */}
        <div className="border-t border-border pt-2">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline cursor-pointer"
          >
            {showAdvanced ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            {t('inventory.advancedFields')}
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-3">
              <div className="grid sm:grid-cols-3 gap-3">
                {isAdmin && (
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Cost Price (₹)</label>
                    <Input type="number" step="0.01" {...register('costPrice')} />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-xs font-medium">GST / Tax %</label>
                  <Input type="number" step="0.01" {...register('taxPercent')} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Min Stock Alert</label>
                  <Input type="number" {...register('minStockAlert')} />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">3D Shape & Colour</label>
                  <div className="flex gap-2">
                    <select
                      {...register('shape3d')}
                      className="flex h-10 flex-1 rounded-lg border border-input bg-card px-3 text-sm"
                    >
                      <option value="box">Box / Carton</option>
                      <option value="book">Book / Notebook</option>
                      <option value="bottle">Bottle</option>
                      <option value="cylinder">Cylinder / Can</option>
                    </select>
                    <input
                      type="color"
                      {...register('colorHex')}
                      className="h-10 w-12 rounded-lg border border-input bg-card p-1 cursor-pointer"
                      aria-label="Product colour"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Dimensions (W × H × D cm)</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <Input type="number" {...register('widthCm')} placeholder="W" />
                    <Input type="number" {...register('heightCm')} placeholder="H" />
                    <Input type="number" {...register('depthCm')} placeholder="D" />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Product Image (Optional, auto-compressed &lt; 200 KB)</label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-input px-3 py-2 text-xs cursor-pointer hover:bg-accent">
                    <ImagePlus className="h-4 w-4" />
                    <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingImage}
                      onChange={handleImagePick}
                      className="hidden"
                    />
                  </label>
                  {imageDataUrl && (
                    <div className="flex items-center gap-2">
                      <img
                        src={imageDataUrl}
                        alt="Preview"
                        className="h-10 w-10 rounded object-cover border border-border"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setImageDataUrl(undefined);
                          setImagePublicId(undefined);
                          setImageInfo(null);
                        }}
                        className="text-xs text-destructive hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                  {imageInfo && <span className="text-xs text-emerald-600">{imageInfo}</span>}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('common.loading') : t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
