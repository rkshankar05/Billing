import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Store } from 'lucide-react';
import { ShopTypeSelector } from '@/components/ShopTypeSelector';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api/client';
import type { PaperSize, ShopCategory } from '@/lib/types/domain';
import { useAuth } from '@/features/auth/AuthContext';

const setupSchema = z.object({
  shopName: z.string().min(2, 'Shop name is required'),
  shopCategory: z.string().min(1, 'Shop type is required'),
  phone: z.string().min(6, 'Phone is required'),
  address: z.string().min(3, 'Address is required'),
  gstin: z.string().optional(),
  taxInclusive: z.boolean(),
  defaultPaperSize: z.enum(['a4', '80mm', '58mm']),
});

type SetupFormValues = z.infer<typeof setupSchema>;

export function ShopSetupPage({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { settings, refreshSettings } = useAuth();
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<SetupFormValues>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      shopName: settings?.shopName ?? '',
      shopCategory: (settings?.shopCategory ?? 'General Retail') as ShopCategory,
      phone: settings?.phone ?? '',
      address: settings?.address ?? '',
      gstin: settings?.gstin ?? '',
      taxInclusive: settings?.taxInclusive ?? true,
      defaultPaperSize: (settings?.defaultPaperSize ?? '80mm') as PaperSize,
    },
  });

  const onSubmit = async (values: SetupFormValues) => {
    setError(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: { ...values, setupCompleted: true },
      });
      await refreshSettings();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save shop setup');
    }
  };

  const handleSkip = async () => {
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: { setupCompleted: true },
      });
      await refreshSettings();
    } catch {
      // ignore if cashier
    }
    onDone();
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>{t('setup.title')}</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">{t('setup.subtitle')}</p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {error && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{t('setup.shopName')}</label>
                <Input {...register('shopName')} />
                {errors.shopName && (
                  <p className="text-xs text-destructive">{errors.shopName.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{t('setup.shopType')}</label>
                <ShopTypeSelector
                  value={watch('shopCategory')}
                  onChange={(val) => setValue('shopCategory', val)}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{t('setup.phone')}</label>
                <Input {...register('phone')} />
                {errors.phone && (
                  <p className="text-xs text-destructive">{errors.phone.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{t('setup.gstin')}</label>
                <Input {...register('gstin')} placeholder="27AABCU9603R1ZM" />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">{t('setup.address')}</label>
              <Input {...register('address')} />
              {errors.address && (
                <p className="text-xs text-destructive">{errors.address.message}</p>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{t('setup.paperSize')}</label>
                <select
                  {...register('defaultPaperSize')}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                >
                  <option value="80mm">80mm Thermal Roll</option>
                  <option value="58mm">58mm Thermal Roll</option>
                  <option value="a4">A4 Full Page</option>
                </select>
              </div>
              <div className="space-y-1.5 flex flex-col justify-end">
                <label className="flex items-center gap-2 rounded-lg border border-input px-3 h-10 cursor-pointer text-sm">
                  <input type="checkbox" {...register('taxInclusive')} className="h-4 w-4" />
                  <span>{t('setup.taxInclusive')}</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3">
              <Button type="button" variant="ghost" onClick={handleSkip}>
                {t('setup.skip')}
              </Button>
              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? t('common.loading') : t('setup.saveAndContinue')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
