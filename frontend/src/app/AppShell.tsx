import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronDown,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PackagePlus,
  Plus,
  PlusCircle,
  Settings,
  Store,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ShopTypeSelector } from '@/components/ShopTypeSelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/AuthContext';
import { useTranslation } from '@/i18n';
import {
  subscribeConnectionState,
  USE_MOCKS,
  type ConnectionState,
} from '@/lib/api/client';
import { cn } from '@/lib/utils';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { user, isAdmin, settings, shops, switchShop, createShop, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [shopMenuOpen, setShopMenuOpen] = useState(false);
  const [newShopOpen, setNewShopOpen] = useState(false);
  const [newShopName, setNewShopName] = useState('');
  const [newShopCategory, setNewShopCategory] = useState('General Retail');
  const [copySettings, setCopySettings] = useState(true);
  const [creatingShop, setCreatingShop] = useState(false);
  const [connState, setConnState] = useState<ConnectionState>('online');
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  useEffect(() => {
    return subscribeConnectionState(setConnState);
  }, []);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
  };

  const navItems = [
    { to: '/dashboard', label: t('nav.dashboard'), icon: LayoutDashboard, adminOnly: false },
    { to: '/bill', label: t('nav.newBill'), icon: PlusCircle, adminOnly: false },
    { to: '/inventory', label: t('nav.inventory'), icon: Package, adminOnly: false },
    { to: '/stock', label: t('nav.addStock'), icon: PackagePlus, adminOnly: false },
    { to: '/history', label: t('nav.billHistory'), icon: FileText, adminOnly: false },
    { to: '/customers', label: t('nav.customers'), icon: Users, adminOnly: false },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3, adminOnly: false },
    { to: '/settings', label: t('nav.settings'), icon: Settings, adminOnly: true },
  ].filter((item) => !item.adminOnly || isAdmin);

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-64 border-r border-border bg-card flex flex-col transition-transform duration-150 lg:static lg:translate-x-0 no-print',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="relative flex items-center justify-between min-h-16 px-4 py-2.5 border-b border-border">
          <div className="min-w-0 flex-1">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShopMenuOpen((v) => !v)}
                className="w-full text-left group cursor-pointer"
                title="Switch or add shop"
              >
                <p className="font-bold text-sm truncate flex items-center gap-1.5 group-hover:text-primary transition-colors">
                  {settings?.logoUrl ? (
                    <img
                      src={settings.logoUrl}
                      alt={settings.shopName}
                      className="h-5 w-5 rounded object-cover shrink-0 border border-border"
                    />
                  ) : (
                    <Store className="h-4 w-4 text-primary shrink-0" />
                  )}
                  <span className="truncate">{settings?.shopName || t('app.name')}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                </p>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {user?.name} ({t('auth.roleAdmin')})
                </p>
              </button>
            ) : (
              <div>
                <p className="font-bold text-base truncate">
                  {settings?.shopName || t('app.name')}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {user?.name} ({t('auth.roleCashier')})
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            className="lg:hidden p-1 rounded-md hover:bg-accent"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>

          {isAdmin && shopMenuOpen && (
            <div className="absolute left-3 right-3 top-15 z-50 rounded-xl border border-border bg-popover p-1.5 shadow-xl space-y-1">
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Your Shops ({shops.length})
              </p>
              <div className="max-h-48 overflow-y-auto space-y-0.5">
                {shops.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={async () => {
                      setShopMenuOpen(false);
                      if (!s.isActive) await switchShop(s.id);
                    }}
                    className={cn(
                      'w-full text-left px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors flex items-center justify-between gap-2',
                      s.isActive
                        ? 'bg-primary/12 text-primary font-semibold'
                        : 'hover:bg-accent text-foreground'
                    )}
                  >
                    <span className="truncate">{s.name}</span>
                    {s.isActive && <Badge variant="default" className="text-[10px] px-1.5 py-0">Active</Badge>}
                  </button>
                ))}
              </div>
              <div className="pt-1 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setShopMenuOpen(false);
                    setNewShopOpen(true);
                  }}
                  className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-primary hover:bg-primary/10 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add New Shop
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="p-3">
          <Button
            size="lg"
            className="w-full justify-start text-base font-semibold shadow-sm"
            onClick={() => {
              navigate('/bill');
              setSidebarOpen(false);
            }}
          >
            <PlusCircle className="h-5 w-5" />
            {t('app.newBillCta')}
          </Button>
        </div>

        <nav className="flex-1 px-3 py-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary/12 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border space-y-2">
          <div className="flex items-center justify-between px-2 py-1 text-xs">
            <span className="flex items-center gap-1.5">
              {connState === 'online' ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-500" />
              )}
              <span>
                {connState === 'online'
                  ? USE_MOCKS
                    ? t('app.mockMode')
                    : t('app.online')
                  : connState === 'starting_up'
                  ? 'Starting up...'
                  : connState === 'retrying'
                  ? 'Retrying...'
                  : 'Offline'}
              </span>
            </span>
            <button
              type="button"
              onClick={toggleDark}
              className="p-1.5 rounded-md hover:bg-accent text-muted-foreground"
              aria-label="Toggle theme"
              title="Toggle light/dark mode"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground hover:text-destructive"
            onClick={() => void logout()}
          >
            <LogOut className="h-4 w-4" />
            {t('nav.logout')}
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-14 border-b border-border bg-card/80 backdrop-blur-xs flex items-center justify-between px-4 gap-3 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              className="lg:hidden p-2 rounded-lg hover:bg-accent"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h2 className="font-semibold text-base truncate capitalize">
              {navItems.find((n) => location.pathname.startsWith(n.to))?.label ?? t('app.name')}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {connState === 'starting_up' && (
              <Badge variant="warning">{t('app.startingUp')}</Badge>
            )}
            {connState === 'retrying' && (
              <Badge variant="warning">{t('app.offlineRetrying')}</Badge>
            )}
            {connState === 'offline' && (
              <Badge variant="destructive">Server unreachable</Badge>
            )}
            {location.pathname !== '/bill' && (
              <Button size="sm" onClick={() => navigate('/bill')}>
                <PlusCircle className="h-4 w-4" />
                {t('app.newBillCta')}
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 overflow-x-hidden">{children}</main>
      </div>

      <Modal
        open={newShopOpen}
        onClose={() => setNewShopOpen(false)}
        title="Add New Shop"
        description="Manage multiple shops under your owner account"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newShopName.trim() || !newShopCategory.trim()) return;
            setCreatingShop(true);
            try {
              await createShop({
                shopName: newShopName.trim(),
                shopCategory: newShopCategory.trim(),
                copyFromCurrentShop: copySettings,
              });
              setNewShopName('');
              setNewShopCategory('General Retail');
              setNewShopOpen(false);
            } finally {
              setCreatingShop(false);
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-1">
            <label className="text-sm font-medium">Shop Name *</label>
            <Input
              autoFocus
              value={newShopName}
              onChange={(e) => setNewShopName(e.target.value)}
              placeholder="e.g., Gupta Electronics Branch 2"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium">Shop Type *</label>
            <ShopTypeSelector value={newShopCategory} onChange={setNewShopCategory} />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={copySettings}
              onChange={(e) => setCopySettings(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Copy tax/paper settings &amp; custom categories from current shop</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setNewShopOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingShop || !newShopName.trim()}>
              {creatingShop ? 'Creating...' : 'Create & Switch Shop'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
