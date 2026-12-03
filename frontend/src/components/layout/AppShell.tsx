import React, { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  ClipboardCheck,
  Crown,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Tag,
  Truck,
  UserCheck,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { apiRequest } from "../../lib/api";
import { cn } from "../../lib/utils";

export type NavTab =
  | "dashboard"
  | "profile"
  | "managers"
  | "workflow"
  | "inventory"
  | "stock_ledger"
  | "sales"
  | "customers"
  | "warehouses"
  | "vendors"
  | "approvals"
  | "orders"
  | "reports"
  | "notifications"
  | "settings";

interface NavItem {
  id: NavTab;
  label: string;
  bossLabel?: string;
  userLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<"admin" | "boss" | "pending">;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Overview", bossLabel: "Executive Overview", userLabel: "Home & My Orders", icon: LayoutDashboard, roles: ["admin", "boss", "pending"] },
  { id: "profile", label: "Manager Profile", bossLabel: "Boss Profile", userLabel: "My Profile", icon: UserCheck, roles: ["admin", "boss", "pending"] },
  { id: "managers", label: "Assign Managers", bossLabel: "Assign Managers", icon: Users, roles: ["boss"] },
  { id: "workflow", label: "Live Price Compare", icon: Tag, roles: ["admin"] },
  { id: "approvals", label: "Boss Approvals", bossLabel: "Approval Queue", icon: ClipboardCheck, roles: ["admin", "boss"] },
  { id: "inventory", label: "Products & Guidance", bossLabel: "Catalog & Guidance", userLabel: "Products Catalog", icon: Boxes, roles: ["admin", "boss", "pending"] },
  { id: "stock_ledger", label: "Stock In & Out", bossLabel: "Stock In & Out", icon: ArrowLeftRight, roles: ["admin", "boss"] },
  { id: "sales", label: "Sales & GST Invoice", bossLabel: "Sales & GST Revenue", icon: Receipt, roles: ["admin", "boss"] },
  { id: "customers", label: "Customers", bossLabel: "Customers", icon: UserRound, roles: ["admin", "boss"] },
  { id: "vendors", label: "Suppliers", icon: Truck, roles: ["admin"] },
  { id: "orders", label: "Orders & Receiving", bossLabel: "POs & Spend", icon: PackageCheck, roles: ["admin", "boss"] },
  { id: "warehouses", label: "Warehouse Racks", icon: Building2, roles: ["admin"] },
  { id: "reports", label: "Reports", bossLabel: "Executive Reports", icon: FileSpreadsheet, roles: ["admin", "boss"] },
  { id: "notifications", label: "Alerts", bossLabel: "Boss Inbox & Alerts", userLabel: "My Alerts", icon: Bell, roles: ["admin", "boss", "pending"] },
  { id: "settings", label: "Settings", bossLabel: "Settings", userLabel: "Settings", icon: Settings, roles: ["admin", "boss", "pending"] },
];

const ROLE_META = {
  admin: {
    label: "Manager",
    hint: "Add products, check stock, compare live SerpAPI prices, send to Boss",
    badgeClass: "bg-teal-600 text-white",
    icon: ShieldCheck,
  },
  boss: {
    label: "Boss",
    hint: "Guide Manager on product pricing & approve or reject purchases",
    badgeClass: "bg-amber-500 text-slate-950",
    icon: Crown,
  },
  pending: {
    label: "User",
    hint: "Browse catalog, request goods, and track your orders",
    badgeClass: "bg-indigo-600 text-white",
    icon: UserRound,
  },
} as const;

export function AppShell({
  activeTab,
  onSelectTab,
  unreadCount,
  children,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  unreadCount: number;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<{
    products: Array<{ id: number; sku: string; name: string }>;
    vendors: Array<{ id: number; vendor_code: string; company_name: string }>;
    purchase_requests: Array<{ id: number; pr_code: string; title: string; status: string }>;
  } | null>(null);

  useEffect(() => {
    const q = searchTerm.trim();
    if (q.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<typeof searchResults>(`/api/dashboard/search?q=${encodeURIComponent(q)}`);
        setSearchResults(res);
      } catch {
        setSearchResults(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const role: "admin" | "boss" | "pending" =
    user?.role.name === "boss" ? "boss" : user?.role.name === "pending" ? "pending" : "admin";
  const isBoss = role === "boss";
  const isUser = role === "pending";
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(role));
  const roleInfo = ROLE_META[role];
  const RoleIcon = roleInfo.icon;
  const initials = (user?.full_name || "U")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="min-h-screen flex bg-[#f6f8f9] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Role-Distinct Sidebar: Executive Gold/Indigo for Boss vs Teal/Slate for Manager */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-60 text-slate-100 flex flex-col border-r transition-transform duration-200 lg:static lg:translate-x-0",
          isBoss
            ? "bg-[#0b1020] border-amber-500/25"
            : "bg-slate-950 border-slate-800/80",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div
          className={cn(
            "h-16 px-5 border-b flex items-center justify-between",
            isBoss ? "border-amber-500/20" : "border-slate-800/80"
          )}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                "h-9 w-9 rounded-xl flex items-center justify-center shadow",
                isBoss
                  ? "bg-gradient-to-br from-amber-400 to-orange-600 text-slate-950"
                  : "bg-gradient-to-br from-teal-500 to-emerald-600 text-white"
              )}
            >
              {isBoss ? <Crown className="h-5 w-5" /> : <BarChart3 className="h-5 w-5" />}
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">SmartStock</div>
              <div className={cn("text-[11px] font-semibold", isBoss ? "text-amber-400" : isUser ? "text-indigo-400" : "text-teal-400")}>
                {isBoss ? "Boss • Executive Portal" : isUser ? "User Portal" : "Manager Operations"}
              </div>
            </div>
          </div>
          <button className="lg:hidden text-slate-400" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const label = isBoss && item.bossLabel ? item.bossLabel : isUser && item.userLabel ? item.userLabel : item.label;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectTab(item.id);
                  setSidebarOpen(false);
                }}
                className={cn(
                  "w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                  active
                    ? isBoss
                      ? "bg-gradient-to-r from-amber-500 to-amber-400 text-slate-950 font-semibold shadow-sm"
                      : "bg-teal-600 text-white shadow-sm"
                    : isBoss
                    ? "text-slate-300 hover:bg-amber-500/10 hover:text-amber-200"
                    : "text-slate-300 hover:bg-slate-900 hover:text-white"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      "h-4 w-4",
                      active ? (isBoss ? "text-slate-950" : "text-white") : isBoss ? "text-amber-400/70" : "text-slate-400"
                    )}
                  />
                  {label}
                </span>
                {item.id === "notifications" && unreadCount > 0 && (
                  <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className={cn("p-3 border-t space-y-2", isBoss ? "border-amber-500/20" : "border-slate-800/80")}>
          <button
            type="button"
            onClick={() => {
              onSelectTab("profile");
              setSidebarOpen(false);
            }}
            className={cn(
              "w-full text-left rounded-xl p-2 transition-colors flex items-center gap-2.5",
              isBoss
                ? "bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25"
                : "bg-slate-900/90 hover:bg-slate-800 border border-slate-800"
            )}
          >
            <div
              className={cn(
                "h-9 w-9 rounded-lg font-bold text-xs flex items-center justify-center shrink-0",
                isBoss
                  ? "bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950"
                  : "bg-gradient-to-br from-teal-500 to-emerald-600 text-white"
              )}
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{user?.full_name}</div>
              <div className={cn("text-[10px] font-medium truncate", isBoss ? "text-amber-300" : isUser ? "text-indigo-300" : "text-teal-300")}>
                {isBoss ? "Boss • Approver" : isUser ? "User • Standard" : "Manager • Operations"}
              </div>
              <div className="text-[10px] text-slate-400 truncate">{user?.email}</div>
            </div>
          </button>
          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-rose-600/20 hover:text-rose-300 px-3 py-2 text-xs font-medium text-slate-300 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={cn(
            "border-b border-slate-200/80 bg-white/90 backdrop-blur px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 dark:border-slate-800 dark:bg-slate-900/90",
            isBoss && "border-t-2 border-t-amber-500"
          )}
        >
          <div className="flex items-center gap-3 flex-1 min-w-[200px] max-w-md relative">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products, suppliers, PRs..."
                className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm focus:bg-white focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-900"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 top-11 rounded-xl border border-slate-200 bg-white shadow-xl p-3 z-50 dark:border-slate-700 dark:bg-slate-900 space-y-2 text-xs">
                  {searchResults.products.length === 0 &&
                  searchResults.vendors.length === 0 &&
                  searchResults.purchase_requests.length === 0 ? (
                    <div className="text-slate-500 py-2 text-center">No matching records</div>
                  ) : (
                    <>
                      {searchResults.products.length > 0 && (
                        <div>
                          <div className="font-semibold text-slate-400 uppercase tracking-wider mb-1">Products</div>
                          {searchResults.products.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => {
                                setSearchTerm("");
                                setSearchResults(null);
                                onSelectTab("inventory");
                              }}
                              className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 flex justify-between"
                            >
                              <span className="font-medium">{p.name}</span>
                              <span className="font-mono text-slate-400">{p.sku}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.purchase_requests.length > 0 && (
                        <div>
                          <div className="font-semibold text-slate-400 uppercase tracking-wider mb-1">Approvals</div>
                          {searchResults.purchase_requests.map((pr) => (
                            <button
                              key={pr.id}
                              onClick={() => {
                                setSearchTerm("");
                                setSearchResults(null);
                                onSelectTab("approvals");
                              }}
                              className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 flex justify-between"
                            >
                              <span className="font-medium truncate mr-2">{pr.title}</span>
                              <span className="font-mono text-teal-600">{pr.pr_code}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Independent Signed-In Account Status Pill */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectTab("profile")}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 hover:border-amber-500/60 transition-colors"
            >
              <span className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold", roleInfo.badgeClass)}>
                <RoleIcon className="h-3.5 w-3.5" />
                {roleInfo.label}
              </span>
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {user?.full_name}
              </span>
              <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400">
                • {user?.department || roleInfo.hint}
              </span>
            </button>

            <button
              onClick={toggleTheme}
              title="Toggle light/dark mode"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => onSelectTab("notifications")}
              className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1380px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
