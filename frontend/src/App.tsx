import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { ToastProvider } from "./context/ToastContext";
import { apiRequest } from "./lib/api";
import { AppShell, type NavTab } from "./components/layout/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ProcurementWorkflowPage } from "./pages/ProcurementWorkflowPage";
import { InventoryPage } from "./pages/InventoryPage";
import { WarehousesPage } from "./pages/WarehousesPage";
import { VendorsPage } from "./pages/VendorsPage";
import { PurchaseRequestsPage } from "./pages/PurchaseRequestsPage";
import { PurchaseOrdersPage } from "./pages/PurchaseOrdersPage";
import { ReportsPage } from "./pages/ReportsPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { SalesInvoicesPage } from "./pages/SalesInvoicesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ManagersPage } from "./pages/ManagersPage";
import { CustomersPage } from "./pages/CustomersPage";
import { StockMovementsPage } from "./pages/StockMovementsPage";

function MainRouter() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [inventoryStatusFilter, setInventoryStatusFilter] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ unread_count: number }>("/api/notifications")
      .then((res) => setUnreadCount(res.unread_count))
      .catch(() => {});
  }, [user, activeTab]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading SmartStock ERP...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const handleSelectTab = (tab: NavTab) => {
    if (tab === "inventory") {
      setInventoryStatusFilter("");
    }
    setActiveTab(tab);
  };

  return (
    <AppShell activeTab={activeTab} onSelectTab={handleSelectTab} unreadCount={unreadCount}>
      {activeTab === "dashboard" && (
        <DashboardPage
          onNavigate={handleSelectTab}
          onNavigateInventoryFilter={(status) => {
            setInventoryStatusFilter(status);
            setActiveTab("inventory");
          }}
        />
      )}
      {activeTab === "workflow" && <ProcurementWorkflowPage onNavigate={handleSelectTab} />}
      {activeTab === "inventory" && <InventoryPage initialStatusFilter={inventoryStatusFilter} />}
      {activeTab === "stock_ledger" && <StockMovementsPage />}
      {activeTab === "sales" && <SalesInvoicesPage />}
      {activeTab === "customers" && <CustomersPage />}
      {activeTab === "warehouses" && <WarehousesPage />}
      {activeTab === "vendors" && <VendorsPage />}
      {activeTab === "approvals" && <PurchaseRequestsPage onNavigate={setActiveTab} />}
      {activeTab === "orders" && <PurchaseOrdersPage />}
      {activeTab === "reports" && <ReportsPage />}
      {activeTab === "notifications" && <NotificationsPage onUnreadChange={setUnreadCount} />}
      {activeTab === "profile" && <ProfilePage onNavigate={handleSelectTab} />}
      {activeTab === "managers" && <ManagersPage />}
      {activeTab === "settings" && <SettingsPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <MainRouter />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
