import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { useTranslation } from '@/i18n';
import type { CartItem } from '@/lib/types/domain';
import { generateUuid } from '@/lib/utils';

const quickItemSchema = z.object({
  name: z.string().min(1, 'Item name is required'),
  quantity: z.coerce.number().min(1, 'Quantity must be at least 1'),
  unitPrice: z.string().min(1, 'Price is required'),
  costPrice: z.string().optional(),
  taxPercent: z.string(),
  unit: z.string(),
  saveToInventory: z.boolean(),
});

type QuickItemValues = z.infer<typeof quickItemSchema>;

interface QuickItemModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (item: CartItem) => void;
}

export function QuickItemModal({ open, onClose, onAdd }: QuickItemModalProps) {
  const { t } = useTranslation();
  const { isAdmin, settings } = useAuth();
  const defaultGst = settings?.defaultGstPercent ?? '0';

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<QuickItemValues>({
    resolver: zodResolver(quickItemSchema),
    defaultValues: {
      name: '',
      quantity: 1,
      unitPrice: '',
      costPrice: '',
      taxPercent: defaultGst,
      unit: 'pcs',
      saveToInventory: false,
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: '',
        quantity: 1,
        unitPrice: '',
        costPrice: '',
        taxPercent: defaultGst,
        unit: 'pcs',
        saveToInventory: false,
      });
    }
  }, [open, defaultGst, reset]);

  const onSubmit = (values: QuickItemValues) => {
    onAdd({
      lineId: generateUuid(),
      name: values.name.trim(),
      unit: values.unit.trim() || 'pcs',
      quantity: values.quantity,
      unitPrice: Number(values.unitPrice || 0).toFixed(2),
      costPrice: isAdmin && values.costPrice ? Number(values.costPrice).toFixed(2) : undefined,
      taxPercent: values.taxPercent || '0',
      discountMode: 'amount',
      discountValue: '0',
      isQuickItem: true,
      saveToInventory: values.saveToInventory,
    });
    reset();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('billing.quickItem')}
      description="Bill an unregistered item quickly"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Item Name *</label>
          <Input autoFocus {...register('name')} placeholder="e.g., Loose Sugar 1kg" />
          {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <label className="text-sm font-medium">Qty *</label>
            <Input type="number" min={1} {...register('quantity')} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Price (₹) *</label>
            <Input type="number" step="0.01" {...register('unitPrice')} />
            {errors.unitPrice && (
              <p className="text-xs text-destructive">{errors.unitPrice.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">GST %</label>
            <Input type="number" step="0.01" {...register('taxPercent')} />
          </div>
        </div>

        {isAdmin && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Optional Cost Price (₹)</label>
            <Input type="number" step="0.01" {...register('costPrice')} />
          </div>
        )}

        <label className="flex items-center gap-2 text-sm pt-1 cursor-pointer">
          <input type="checkbox" {...register('saveToInventory')} className="h-4 w-4" />
          <span>{t('billing.saveToInventory')}</span>
        </label>

        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit">Add to Bill</Button>
        </div>
      </form>
    </Modal>
  );
}
