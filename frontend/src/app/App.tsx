import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './AppShell';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { NewBillPage } from '@/features/billing/NewBillPage';
import { CustomersPage } from '@/features/customers/CustomersPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { BillHistoryPage } from '@/features/history/BillHistoryPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ShopSetupPage } from '@/features/setup/ShopSetupPage';
import { AddStockPage } from '@/features/stock/AddStockPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthenticatedRoutes() {
  const { user, loading, isAdmin, settings } = useAuth();
  const [setupSkipped, setSetupSkipped] = useState(false);

  useEffect(() => {
    setSetupSkipped(false);
    if (!user) {
      queryClient.clear();
    }
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-sm text-muted-foreground">
        Loading VyaparBill...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (isAdmin && settings && !settings.setupCompleted && !setupSkipped) {
    return <ShopSetupPage onDone={() => setSetupSkipped(true)} />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to="/bill" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/bill" element={<NewBillPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/stock" element={<AddStockPage />} />
        <Route path="/history" element={<BillHistoryPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route
          path="/settings"
          element={isAdmin ? <SettingsPage /> : <Navigate to="/bill" replace />}
        />
        <Route path="*" element={<Navigate to="/bill" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <AuthenticatedRoutes />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
