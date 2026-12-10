import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { POPULAR_SHOP_TYPES } from '@/lib/types/domain';

interface ShopTypeSelectorProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}

const LEGACY_MAP: Record<string, string> = {
  general_retail: 'General Retail',
  pharmacy: 'Pharmacy / Medical',
  grocery: 'Grocery / Kirana',
  books: 'Books',
  stationery: 'Stationery',
};

export function normalizeShopTypeLabel(raw: string): string {
  return LEGACY_MAP[raw] ?? raw;
}

export function ShopTypeSelector({ value, onChange, id }: ShopTypeSelectorProps) {
  const normalized = normalizeShopTypeLabel(value || 'General Retail');
  const isPreset = POPULAR_SHOP_TYPES.some(
    (p) => p.toLowerCase() === normalized.toLowerCase()
  );
  const [customMode, setCustomMode] = useState(!isPreset && normalized.length > 0);

  return (
    <div className="space-y-2">
      <select
        id={id}
        value={customMode ? '__custom__' : normalized}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === '__custom__') {
            setCustomMode(true);
            if (isPreset) onChange('');
          } else {
            setCustomMode(false);
            onChange(picked);
          }
        }}
        className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
      >
        {POPULAR_SHOP_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
        <option value="__custom__">+ Custom Shop Type...</option>
      </select>

      {customMode && (
        <Input
          value={normalized}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Enter your shop type (e.g., Mobile Repair, Jewellery)"
          autoFocus
        />
      )}
    </div>
  );
}
