import type { Product } from '@/lib/types/domain';

export interface StockAlertPreferences {
  enabled: boolean;
  /** Maximum number of automatic pop-ups per day. 0 means unlimited. */
  maxAlerts: number;
  /** Minimum interval in minutes between automatic pop-ups. */
  frequencyMinutes: number;
}

export interface StockAlertTracker {
  date: string;
  shownCount: number;
  lastShownAt: number | null;
}

export const DEFAULT_STOCK_ALERT_PREFS: StockAlertPreferences = {
  enabled: true,
  maxAlerts: 3,
  frequencyMinutes: 15,
};

const PREFS_KEY_PREFIX = 'vyaparbill_stock_alert_prefs_v1_';
const TRACKER_KEY_PREFIX = 'vyaparbill_stock_alert_tracker_v1_';

export function getLocalDateKey(now: number = Date.now()): string {
  const dt = new Date(now);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function sanitizeStockAlertPreferences(
  raw: Partial<StockAlertPreferences> | null | undefined
): StockAlertPreferences {
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_STOCK_ALERT_PREFS.enabled;
  const maxAlertsRaw = Number(raw?.maxAlerts);
  const maxAlerts =
    Number.isFinite(maxAlertsRaw) && maxAlertsRaw >= 0
      ? Math.min(100, Math.floor(maxAlertsRaw))
      : DEFAULT_STOCK_ALERT_PREFS.maxAlerts;
  const freqRaw = Number(raw?.frequencyMinutes);
  const frequencyMinutes =
    Number.isFinite(freqRaw) && freqRaw >= 1
      ? Math.min(1440, Math.floor(freqRaw))
      : DEFAULT_STOCK_ALERT_PREFS.frequencyMinutes;
  return { enabled, maxAlerts, frequencyMinutes };
}

function safeStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getStockAlertPreferences(scopeKey: string): StockAlertPreferences {
  const raw = safeStorageGet(`${PREFS_KEY_PREFIX}${scopeKey}`);
  if (!raw) return { ...DEFAULT_STOCK_ALERT_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<StockAlertPreferences>;
    return sanitizeStockAlertPreferences(parsed);
  } catch {
    return { ...DEFAULT_STOCK_ALERT_PREFS };
  }
}

export function saveStockAlertPreferences(
  scopeKey: string,
  prefs: StockAlertPreferences
): StockAlertPreferences {
  const clean = sanitizeStockAlertPreferences(prefs);
  safeStorageSet(`${PREFS_KEY_PREFIX}${scopeKey}`, JSON.stringify(clean));
  return clean;
}

export function getStockAlertTracker(
  scopeKey: string,
  now: number = Date.now()
): StockAlertTracker {
  const today = getLocalDateKey(now);
  const raw = safeStorageGet(`${TRACKER_KEY_PREFIX}${scopeKey}`);
  if (!raw) {
    return { date: today, shownCount: 0, lastShownAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StockAlertTracker>;
    if (parsed.date !== today) {
      return { date: today, shownCount: 0, lastShownAt: null };
    }
    const shownCount =
      typeof parsed.shownCount === 'number' && parsed.shownCount >= 0
        ? Math.floor(parsed.shownCount)
        : 0;
    const lastShownAt =
      typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt)
        ? parsed.lastShownAt
        : null;
    return { date: today, shownCount, lastShownAt };
  } catch {
    return { date: today, shownCount: 0, lastShownAt: null };
  }
}

export function recordStockAlertShown(
  scopeKey: string,
  now: number = Date.now()
): StockAlertTracker {
  const current = getStockAlertTracker(scopeKey, now);
  const next: StockAlertTracker = {
    date: getLocalDateKey(now),
    shownCount: current.shownCount + 1,
    lastShownAt: now,
  };
  safeStorageSet(`${TRACKER_KEY_PREFIX}${scopeKey}`, JSON.stringify(next));
  return next;
}

export function resetStockAlertTracker(
  scopeKey: string,
  now: number = Date.now()
): StockAlertTracker {
  const next: StockAlertTracker = {
    date: getLocalDateKey(now),
    shownCount: 0,
    lastShownAt: null,
  };
  safeStorageSet(`${TRACKER_KEY_PREFIX}${scopeKey}`, JSON.stringify(next));
  return next;
}

export function shouldTriggerStockAlert(
  prefs: StockAlertPreferences,
  tracker: StockAlertTracker,
  alertProductCount: number,
  now: number = Date.now()
): boolean {
  if (!prefs.enabled || alertProductCount <= 0) return false;
  if (prefs.maxAlerts > 0 && tracker.shownCount >= prefs.maxAlerts) return false;
  if (tracker.lastShownAt === null) return true;
  const intervalMs = prefs.frequencyMinutes * 60_000;
  return now - tracker.lastShownAt >= intervalMs;
}

export function getLowAndOutOfStockProducts(products: Product[]): {
  outOfStock: Product[];
  lowStock: Product[];
  allAlerts: Product[];
} {
  const outOfStock: Product[] = [];
  const lowStock: Product[] = [];

  for (const p of products) {
    if (p.stockQty <= 0) {
      outOfStock.push(p);
    } else if (p.stockQty <= p.minStockAlert) {
      lowStock.push(p);
    }
  }

  outOfStock.sort((a, b) => a.name.localeCompare(b.name));
  lowStock.sort((a, b) => a.stockQty - b.stockQty || a.name.localeCompare(b.name));

  return {
    outOfStock,
    lowStock,
    allAlerts: [...outOfStock, ...lowStock],
  };
}
