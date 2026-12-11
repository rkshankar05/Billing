import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bell, BellOff, PackagePlus, RotateCcw, Settings2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { useTranslation } from '@/i18n';
import { apiFetch } from '@/lib/api/client';
import type { PaginatedResponse, Product } from '@/lib/types/domain';
import {
  getLowAndOutOfStockProducts,
  getStockAlertPreferences,
  getStockAlertTracker,
  recordStockAlertShown,
  resetStockAlertTracker,
  saveStockAlertPreferences,
  shouldTriggerStockAlert,
  type StockAlertPreferences,
  type StockAlertTracker,
} from './stockAlertPrefs';

interface StockAlertPopupProps {
  context: 'billing' | 'inventory';
}

const MAX_ALERT_PRESETS = [
  { label: '1x', value: 1 },
  { label: '3x', value: 3 },
  { label: '5x', value: 5 },
  { label: '10x', value: 10 },
  { label: 'Unlimited', value: 0 },
];

const FREQUENCY_PRESETS = [
  { label: '1m', value: 1 },
  { label: '5m', value: 5 },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '60m', value: 60 },
];

export function StockAlertPopup({ context }: StockAlertPopupProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const scopeKey = `${user?.shopId ?? 'default'}_${user?.id ?? 'anon'}`;

  const [open, setOpen] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [prefs, setPrefs] = useState<StockAlertPreferences>(() =>
    getStockAlertPreferences(scopeKey)
  );
  const [draftPrefs, setDraftPrefs] = useState<StockAlertPreferences>(() =>
    getStockAlertPreferences(scopeKey)
  );
  const [tracker, setTracker] = useState<StockAlertTracker>(() =>
    getStockAlertTracker(scopeKey)
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const lastAutoCheckScopeRef = useRef<string | null>(null);

  // Reload preferences & tracker when user/shop changes
  useEffect(() => {
    const loadedPrefs = getStockAlertPreferences(scopeKey);
    const loadedTracker = getStockAlertTracker(scopeKey);
    setPrefs(loadedPrefs);
    setDraftPrefs(loadedPrefs);
    setTracker(loadedTracker);
    lastAutoCheckScopeRef.current = null;
  }, [scopeKey]);

  const { data } = useQuery({
    queryKey: ['products', 'stock-alert', user?.shopId],
    queryFn: () =>
      apiFetch<PaginatedResponse<Product>>('/api/products?page=1&pageSize=200'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const { outOfStock, lowStock, allAlerts } = useMemo(
    () => getLowAndOutOfStockProducts(data?.items ?? []),
    [data?.items]
  );

  // Auto-open on page entry or when interval elapses
  useEffect(() => {
    if (!user || allAlerts.length === 0) return;

    const currentTracker = getStockAlertTracker(scopeKey);

    if (shouldTriggerStockAlert(prefs, currentTracker, allAlerts.length)) {
      const updated = recordStockAlertShown(scopeKey);
      setTracker(updated);
      setOpen(true);
      lastAutoCheckScopeRef.current = `${scopeKey}_${context}`;
      return;
    }

    if (!prefs.enabled) return;
    if (prefs.maxAlerts > 0 && currentTracker.shownCount >= prefs.maxAlerts) return;
    if (currentTracker.lastShownAt === null) return;

    const intervalMs = prefs.frequencyMinutes * 60_000;
    const elapsed = Date.now() - currentTracker.lastShownAt;
    const waitMs = Math.max(1000, intervalMs - elapsed);

    const timer = window.setTimeout(() => {
      const latestTracker = getStockAlertTracker(scopeKey);
      if (shouldTriggerStockAlert(prefs, latestTracker, allAlerts.length)) {
        const updated = recordStockAlertShown(scopeKey);
        setTracker(updated);
        setOpen(true);
      }
    }, waitMs);

    return () => window.clearTimeout(timer);
  }, [user, scopeKey, context, allAlerts.length, prefs, tracker.shownCount, tracker.lastShownAt]);

  const handleSavePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = saveStockAlertPreferences(scopeKey, draftPrefs);
    setPrefs(saved);
    setDraftPrefs(saved);
    setSavedNotice(t('stockAlert.prefsSaved'));
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleResetCount = () => {
    const reset = resetStockAlertTracker(scopeKey);
    setTracker(reset);
    setSavedNotice('Today’s alert count reset to 0.');
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleGoToStock = () => {
    setOpen(false);
    window.history.pushState({}, '', '/stock');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const alertCount = allAlerts.length;
  const maxLabel = prefs.maxAlerts === 0 ? t('stockAlert.unlimited') : String(prefs.maxAlerts);

  return (
    <>
      <Button
        type="button"
        variant={outOfStock.length > 0 ? 'destructive' : alertCount > 0 ? 'outline' : 'outline'}
        size="sm"
        onClick={() => {
          setDraftPrefs(prefs);
          setOpen(true);
        }}
        className={
          outOfStock.length > 0
            ? 'h-9 gap-1.5'
            : alertCount > 0
              ? 'h-9 gap-1.5 border-amber-500/60 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
              : 'h-9 gap-1.5'
        }
        data-testid="stock-alert-trigger"
      >
        {prefs.enabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
        <span>{t('stockAlert.buttonLabel')}</span>
        <Badge
          variant={outOfStock.length > 0 ? 'secondary' : alertCount > 0 ? 'warning' : 'secondary'}
          className="ml-0.5 px-1.5 py-0 text-[11px]"
        >
          {alertCount}
        </Badge>
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('stockAlert.modalTitle')}
        description={t('stockAlert.modalSubtitle')}
        className="max-w-2xl"
      >
        <div className="space-y-4">
          {/* Summary & Schedule Status */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={outOfStock.length > 0 ? 'destructive' : 'secondary'}>
                {t('stockAlert.outOfStock')}: {outOfStock.length}
              </Badge>
              <Badge variant={lowStock.length > 0 ? 'warning' : 'secondary'}>
                {t('stockAlert.lowStock')}: {lowStock.length}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {t('stockAlert.alertsToday')}:{' '}
                <strong className="text-foreground">
                  {tracker.shownCount} / {maxLabel}
                </strong>{' '}
                · Every {prefs.frequencyMinutes}m
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDraftPrefs(prefs);
                setShowCustomize((v) => !v);
              }}
              data-testid="stock-alert-customize-toggle"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t('stockAlert.customize')}
            </Button>
          </div>

          {/* Customization Form */}
          {showCustomize && (
            <form
              onSubmit={handleSavePrefs}
              className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3"
              data-testid="stock-alert-customize-form"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPrefs.enabled}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({ ...p, enabled: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-input"
                  />
                  {t('stockAlert.enableAuto')}
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleResetCount}
                  className="text-xs h-7"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t('stockAlert.resetCount')}
                </Button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">
                    {t('stockAlert.maxAlertsLabel')}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={draftPrefs.maxAlerts}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        maxAlerts: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      }))
                    }
                    aria-label={t('stockAlert.maxAlertsLabel')}
                  />
                  <div className="flex flex-wrap gap-1">
                    {MAX_ALERT_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() =>
                          setDraftPrefs((p) => ({ ...p, maxAlerts: preset.value }))
                        }
                        className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                          draftPrefs.maxAlerts === preset.value
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-card border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">
                    {t('stockAlert.frequencyLabel')}
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={draftPrefs.frequencyMinutes}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        frequencyMinutes: Math.max(
                          1,
                          Math.min(1440, Number(e.target.value) || 1)
                        ),
                      }))
                    }
                    aria-label={t('stockAlert.frequencyLabel')}
                  />
                  <div className="flex flex-wrap gap-1">
                    {FREQUENCY_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() =>
                          setDraftPrefs((p) => ({
                            ...p,
                            frequencyMinutes: preset.value,
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                          draftPrefs.frequencyMinutes === preset.value
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-card border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                  {savedNotice ?? ''}
                </span>
                <Button type="submit" size="sm">
                  {t('stockAlert.savePrefs')}
                </Button>
              </div>
            </form>
          )}

          {/* Product Alert List */}
          {allAlerts.length === 0 ? (
            <div className="rounded-xl border border-border p-6 text-center text-sm text-muted-foreground">
              {t('stockAlert.allClear')}
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-border rounded-xl border border-border">
              {allAlerts.map((item) => {
                const isOut = item.stockQty <= 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${
                            isOut ? 'text-destructive' : 'text-amber-500'
                          }`}
                        />
                        <span className="font-medium truncate">{item.name}</span>
                      </div>
                      <p className="text-xs text-muted-foreground pl-6">
                        {item.category || item.productType}
                        {item.barcode ? ` · ${item.barcode}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">
                          {item.stockQty} {item.unit}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Min: {item.minStockAlert} {item.unit}
                        </p>
                      </div>
                      <Badge variant={isOut ? 'destructive' : 'warning'}>
                        {isOut ? t('stockAlert.outOfStock') : t('stockAlert.lowStock')}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={handleGoToStock}>
              <PackagePlus className="h-4 w-4" />
              {t('stockAlert.goToStock')}
            </Button>
            <Button type="button" onClick={() => setOpen(false)}>
              {t('stockAlert.dismiss')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
