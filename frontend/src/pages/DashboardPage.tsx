import { useEffect, useState } from "react";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Crown,
  FileText,
  Globe,
  IndianRupee,
  MessageSquare,
  PackageCheck,
  RefreshCw,
  Send,
  ShoppingCart,
  TrendingDown,
  UserRound,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatINR, withGst } from "../lib/utils";
import type { ManagerSummary, NotificationItem, Product, ProductRequest, PurchaseOrder, PurchaseRequest } from "../types/erp";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Modal,
  Select,
  Textarea,
} from "../components/ui/primitives";
import { StatusBadge } from "../components/shared/StatusBadge";
import type { NavTab } from "../components/layout/AppShell";

interface DashboardSummary {
  kpis: {
    total_products: number;
    total_available_stock: number;
    total_categories: number;
    total_stock_inward: number;
    total_stock_outward: number;
    low_stock_products: number;
    out_of_stock_products: number;
    total_warehouses: number;
    total_vendors: number;
    pending_purchase_requests: number;
    approved_purchase_requests: number;
    rejected_purchase_requests: number;
    total_procurement_expenses: number;
    estimated_savings: number;
  };
  charts?: {
    stock_movements: Array<{
      date: string;
      received: number;
      issued: number;
      damaged: number;
    }>;
  };
  low_stock_list?: Array<{
    id: number;
    sku: string;
    name: string;
    available: number;
    min_stock_level: number;
    stock_status: string;
  }>;
  recent_products?: Array<{
    id: number;
    sku: string;
    name: string;
    category_name: string;
    selling_price: number;
    created_at: string;
  }>;
  recent_product_requests: Array<{
    id: number;
    request_code: string;
    product_name: string;
    quantity: number;
    shortage: number;
    status: string;
    requester_name: string;
    assigned_manager_id?: number | null;
    assigned_manager_name?: string | null;
  }>;
}

interface LiveOffer {
  platform_name: string;
  unit_price: number;
  price_display?: string;
  image_url?: string | null;
}

interface SaleRow {
  id: number;
  invoice_number: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal?: number;
  gst_amount: number;
  total_amount: number;
  created_at: string;
}

const CHART_COLORS = ["#0f766e", "#10b981", "#f59e0b", "#6366f1", "#0284c7", "#ec4899"];

export function DashboardPage({
  onNavigate,
  onNavigateInventoryFilter,
}: {
  onNavigate: (tab: NavTab) => void;
  onNavigateInventoryFilter?: (statusFilter: string) => void;
}) {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const role: "admin" | "boss" | "pending" =
    user?.role.name === "boss" ? "boss" : user?.role.name === "pending" ? "pending" : "admin";

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProdId, setSelectedProdId] = useState<number>(0);
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [salesOrders, setSalesOrders] = useState<SaleRow[]>([]);
  const [myRequests, setMyRequests] = useState<ProductRequest[]>([]);
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const [managers, setManagers] = useState<ManagerSummary[]>([]);
  const [liveOffers, setLiveOffers] = useState<LiveOffer[]>([]);
  const [loadingLive, setLoadingLive] = useState(false);
  const [loading, setLoading] = useState(true);

  // Order Goods Modal (Boss -> Manager OR User -> Company)
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    assigned_manager_id: "",
    product_id: "",
    requested_product_name: "",
    requested_quantity: 1,
    requester_name: user?.role.name === "pending" ? user.full_name : "Boss Office",
    reason: "",
  });

  const loadDashboard = () => {
    const isStandardUser = role === "pending";
    Promise.all([
      apiRequest<DashboardSummary>("/api/dashboard/summary"),
      apiRequest<Product[]>("/api/inventory/products"),
      isStandardUser ? Promise.resolve<PurchaseRequest[]>([]) : apiRequest<PurchaseRequest[]>("/api/purchases/requests"),
      isStandardUser ? Promise.resolve<PurchaseOrder[]>([]) : apiRequest<PurchaseOrder[]>("/api/purchases/orders"),
      isStandardUser ? Promise.resolve<SaleRow[]>([]) : apiRequest<SaleRow[]>("/api/sales"),
      apiRequest<{ items: NotificationItem[] }>("/api/notifications?unread_only=true"),
      role === "boss" ? apiRequest<ManagerSummary[]>("/api/auth/managers").catch(() => []) : Promise.resolve([]),
      isStandardUser ? apiRequest<ProductRequest[]>("/api/requests").catch(() => []) : Promise.resolve([]),
    ])
      .then(([summary, prods, prs, pos, sales, notifs, mgrs, userReqs]) => {
        setData(summary);
        setProducts(prods);
        setPurchaseRequests(prs);
        setPurchaseOrders(pos);
        setSalesOrders(sales);
        setAlerts(notifs.items);
        setManagers(mgrs);
        setMyRequests(userReqs);
        if (prods.length > 0 && selectedProdId === 0) {
          setSelectedProdId(prods[0].id);
        }
        setOrderForm((f) => ({
          ...f,
          assigned_manager_id: f.assigned_manager_id || (mgrs[0] ? String(mgrs[0].id) : ""),
          product_id: f.product_id || (prods[0] ? String(prods[0].id) : ""),
          requested_product_name: f.requested_product_name || (prods[0] ? prods[0].name : ""),
          requester_name: role === "pending" ? (user?.full_name || f.requester_name) : f.requester_name,
        }));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDashboard();
  }, [role]);

  const handleAssignManagerToReq = async (requestId: number, mgrId: number) => {
    try {
      const res = await apiRequest<{ assigned_manager_name: string }>(
        `/api/requests/${requestId}/assign-manager`,
        { method: "POST", body: JSON.stringify({ assigned_manager_id: mgrId }) }
      );
      toast(`Assigned to ${res.assigned_manager_name}`, undefined, "success");
      loadDashboard();
    } catch (err) {
      toast("Assignment failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleBossOrderGoods = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payloadBody =
        role === "boss"
          ? {
              assigned_manager_id: orderForm.assigned_manager_id ? Number(orderForm.assigned_manager_id) : null,
              product_id: orderForm.product_id ? Number(orderForm.product_id) : null,
              requested_product_name: orderForm.requested_product_name,
              requested_quantity: Number(orderForm.requested_quantity),
              requester_name: orderForm.requester_name,
              urgency: "high",
              reason: orderForm.reason || `Boss ordered goods for ${orderForm.requester_name}`,
            }
          : {
              product_id: orderForm.product_id ? Number(orderForm.product_id) : null,
              requested_product_name: orderForm.requested_product_name,
              requested_quantity: Number(orderForm.requested_quantity),
              requester_name: orderForm.requester_name || user?.full_name || "User",
              urgency: "normal",
              reason: orderForm.reason || `User order by ${user?.full_name}`,
            };

      const res = await apiRequest<{ request: { request_code: string; shortage_quantity: number; assigned_manager_name?: string | null } }>("/api/requests", {
        method: "POST",
        body: JSON.stringify(payloadBody),
      });
      if (role === "pending") {
        toast("Order Request Submitted!", `${res.request.request_code} sent for fulfillment.`, "success");
      } else {
        const mgrLabel = res.request.assigned_manager_name || "Manager";
        toast(
          `Order sent to ${mgrLabel}!`,
          res.request.shortage_quantity === 0
            ? `${res.request.request_code} — In stock, ${mgrLabel} notified to dispatch`
            : `${res.request.request_code} — Shortage: ${res.request.shortage_quantity}, ${mgrLabel} notified`,
          "success"
        );
      }
      setOrderOpen(false);
      loadDashboard();
    } catch (err) {
      toast("Order failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const dismissAlert = async (id: number) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: "POST" });
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  const handleQuickAskBossReorder = async (requestId: number, alertId?: number) => {
    try {
      const res = await apiRequest<{ in_stock: number; shortage: number }>(
        `/api/requests/${requestId}/ask-boss-reorder`,
        { method: "POST", body: JSON.stringify({}) }
      );
      toast(
        "Asked Boss!",
        `${res.in_stock} is in stock, ${res.shortage} is shortage — asked Boss to order ${res.shortage} again.`,
        "success"
      );
      if (alertId) {
        await dismissAlert(alertId);
      }
      loadDashboard();
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleRespondShortageReorder = async (
    requestId: number,
    notificationId: number,
    approved: boolean
  ) => {
    try {
      const res = await apiRequest<{ status: string; reorder_qty: number }>(
        `/api/requests/${requestId}/respond-shortage-reorder`,
        {
          method: "POST",
          body: JSON.stringify({ approved, notification_id: notificationId }),
        }
      );
      toast(
        approved ? `Approved! Manager told to order ${res.reorder_qty}` : "Skipped shortage reorder",
        undefined,
        approved ? "success" : "info"
      );
      setAlerts((prev) => prev.filter((a) => a.id !== notificationId));
      loadDashboard();
    } catch (err) {
      toast("Response failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const activeProduct = products.find((p) => p.id === selectedProdId) || products[0] || null;

  useEffect(() => {
    if (!activeProduct || role !== "admin") return;
    setLoadingLive(true);
    apiRequest<{ live_results: LiveOffer[] }>(
      `/api/comparisons/live-search?q=${encodeURIComponent(activeProduct.name)}`
    )
      .then((live) => {
        // Show lowest 6 realistic offers sorted ascending by price
        setLiveOffers(live.live_results.slice(0, 6));
      })
      .catch(() => setLiveOffers([]))
      .finally(() => setLoadingLive(false));
  }, [activeProduct?.id, role]);

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading workspace snapshot...</div>;
  }
  if (!data) {
    return <div className="py-16 text-center text-sm text-rose-500">Unable to load dashboard summary.</div>;
  }

  const { kpis, recent_product_requests, charts, low_stock_list = [], recent_products = [] } = data;
  const pendingGuidanceCount = products.filter((p) => p.guidance_status === "pending_guidance").length;
  const approvedReadyPRs = purchaseRequests.filter((pr) => pr.status === "approved");
  const infoOrRejectedPRs = purchaseRequests.filter(
    (pr) => pr.status === "info_requested" || pr.status === "rejected"
  );

  const liveChartData = liveOffers.map((o) => ({
    name: o.platform_name.slice(0, 15),
    price: o.unit_price,
  }));

  // Boss financial & approval metrics (Without GST vs After GST)
  const stockCostWithoutGst = products.reduce((sum, p) => sum + p.standard_cost * p.total_available, 0);
  const stockCostAfterGst = products.reduce(
    (sum, p) => sum + withGst(p.standard_cost, p.gst_rate) * p.total_available,
    0
  );
  const stockRetailWithoutGst = products.reduce((sum, p) => sum + p.selling_price * p.total_available, 0);
  const stockRetailAfterGst = products.reduce(
    (sum, p) => sum + withGst(p.selling_price, p.gst_rate) * p.total_available,
    0
  );
  const salesWithoutGst = salesOrders.reduce(
    (sum, s) => sum + (s.subtotal ?? s.unit_price * s.quantity),
    0
  );
  const salesAfterGst = salesOrders.reduce((sum, s) => sum + s.total_amount, 0);
  const poWithoutGst = purchaseOrders.reduce(
    (sum, po) => sum + po.unit_price * po.ordered_quantity,
    0
  );
  const poAfterGst = purchaseOrders.reduce((sum, po) => sum + po.total_amount, 0);

  const bossFinancialChartData = [
    {
      name: "Stock Cost",
      withoutGst: Number(stockCostWithoutGst.toFixed(2)),
      afterGst: Number(stockCostAfterGst.toFixed(2)),
    },
    {
      name: "Sell Value",
      withoutGst: Number(stockRetailWithoutGst.toFixed(2)),
      afterGst: Number(stockRetailAfterGst.toFixed(2)),
    },
    {
      name: "Sales Rev.",
      withoutGst: Number(salesWithoutGst.toFixed(2)),
      afterGst: Number(salesAfterGst.toFixed(2)),
    },
    {
      name: "PO Spend",
      withoutGst: Number(poWithoutGst.toFixed(2)),
      afterGst: Number(poAfterGst.toFixed(2)),
    },
  ];

  const pendingPRs = purchaseRequests.filter(
    (pr) => pr.status === "pending_approval" || pr.status === "submitted"
  );
  const approvedPRs = purchaseRequests.filter(
    (pr) => pr.status === "approved" || pr.status === "converted_to_po"
  );
  const rejectedPRs = purchaseRequests.filter(
    (pr) => pr.status === "rejected" || pr.status === "info_requested"
  );

  const approvalChartData = [
    {
      name: "Pending",
      amount: Number(pendingPRs.reduce((s, pr) => s + pr.total_estimated_cost, 0).toFixed(2)),
      count: pendingPRs.length,
      fill: "#f59e0b",
    },
    {
      name: "Approved",
      amount: Number(approvedPRs.reduce((s, pr) => s + pr.total_estimated_cost, 0).toFixed(2)),
      count: approvedPRs.length,
      fill: "#10b981",
    },
    {
      name: "Rejected/Info",
      amount: Number(rejectedPRs.reduce((s, pr) => s + pr.total_estimated_cost, 0).toFixed(2)),
      count: rejectedPRs.length,
      fill: "#ef4444",
    },
  ];

  if (role === "pending") {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <UserRound className="h-6 w-6 text-indigo-500" />
              Welcome, {user?.full_name}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Browse available products, submit goods requests, and track your orders.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void refreshUser()}>
              <RefreshCw className="h-4 w-4" /> Refresh Role Status
            </Button>
            <Button onClick={() => setOrderOpen(true)}>
              <Send className="h-4 w-4" /> Request / Order Goods
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-bold text-indigo-900 dark:text-indigo-200">Standard User Account</div>
            <p className="text-indigo-800/80 dark:text-indigo-300/80 mt-0.5">
              You can browse the product catalog and request goods anytime. If Boss promotes your account to Manager, click Refresh Role Status to unlock Manager tools.
            </p>
          </div>
          <Badge tone="info">Role: User</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="cursor-pointer hover:border-indigo-400 transition-colors" onClick={() => onNavigate("inventory")}>
            <CardContent className="p-5">
              <div className="text-xs text-slate-500">Available Products</div>
              <div className="mt-2 text-2xl font-bold">{products.length}</div>
              <div className="text-xs text-slate-500 mt-1">{kpis.total_available_stock} total units in stock</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-xs text-slate-500">My Orders / Requests</div>
              <div className="mt-2 text-2xl font-bold text-indigo-600">{myRequests.length}</div>
              <div className="text-xs text-slate-500 mt-1">
                {myRequests.filter((r) => r.status === "fulfilled_internally").length} dispatched
              </div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-indigo-400 transition-colors" onClick={() => onNavigate("notifications")}>
            <CardContent className="p-5">
              <div className="text-xs text-slate-500">Unread Updates</div>
              <div className="mt-2 text-2xl font-bold">{alerts.length}</div>
              <div className="text-xs text-indigo-600 mt-1">Open alerts inbox</div>
            </CardContent>
          </Card>
        </div>

        {/* Products Available to Order */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Products Catalog ({products.length})</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => onNavigate("inventory")}>
              Full Catalog <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">Price (Without GST)</th>
                  <th className="px-4 py-3 text-right">Price (After GST)</th>
                  <th className="px-4 py-3 text-right">In Stock</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs">{p.sku}</td>
                    <td className="px-4 py-3 font-semibold">{p.name}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">{formatINR(p.selling_price)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-teal-600 font-semibold">
                      {formatINR(withGst(p.selling_price, p.gst_rate))}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{p.total_available} {p.unit_of_measure}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.stock_status} /></td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        onClick={() => {
                          setOrderForm((f) => ({
                            ...f,
                            product_id: String(p.id),
                            requested_product_name: p.name,
                            requester_name: user?.full_name || "User",
                          }));
                          setOrderOpen(true);
                        }}
                      >
                        Request
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* My Requests */}
        <Card>
          <CardHeader>
            <CardTitle>My Goods Requests ({myRequests.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Request</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3">Assigned Manager</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Challan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {myRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                      No requests placed yet. Click Request / Order Goods above to submit your first request.
                    </td>
                  </tr>
                ) : (
                  myRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-xs">{r.request_code}</td>
                      <td className="px-4 py-3 font-medium">{r.requested_product_name}</td>
                      <td className="px-4 py-3 text-right">{r.requested_quantity}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{r.assigned_manager_name || "Pending Boss routing"}</td>
                      <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                      <td className="px-4 py-3 text-right">
                        {r.status === "fulfilled_internally" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadAuthenticatedFile(
                                `/api/requests/${r.id}/challan-pdf`,
                                `Challan-${r.request_code}.pdf`
                              )
                            }
                          >
                            <FileText className="h-3.5 w-3.5" /> PDF
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* User Request / Order Modal */}
        <Modal
          open={orderOpen}
          onClose={() => setOrderOpen(false)}
          title="Request / Order Goods"
          subtitle="Submit a product request — Boss or an assigned Manager will process it."
        >
          <form onSubmit={handleBossOrderGoods} className="space-y-3">
            <div>
              <Label>Select Product</Label>
              <Select
                value={orderForm.product_id}
                onChange={(e) => {
                  const pid = e.target.value;
                  const prod = products.find((p) => String(p.id) === pid);
                  setOrderForm((f) => ({
                    ...f,
                    product_id: pid,
                    requested_product_name: prod ? prod.name : f.requested_product_name,
                  }));
                }}
              >
                <option value="">-- Custom Item --</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.total_available} in stock)
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Product Name *</Label>
              <Input
                required
                value={orderForm.requested_product_name}
                onChange={(e) => setOrderForm((f) => ({ ...f, requested_product_name: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Quantity *</Label>
                <Input
                  type="number"
                  min={1}
                  required
                  value={orderForm.requested_quantity}
                  onChange={(e) => setOrderForm((f) => ({ ...f, requested_quantity: Number(e.target.value) }))}
                />
              </div>
              <div>
                <Label>Your Name / Department *</Label>
                <Input
                  required
                  value={orderForm.requester_name}
                  onChange={(e) => setOrderForm((f) => ({ ...f, requester_name: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <Label>Notes / Reason</Label>
              <Textarea
                value={orderForm.reason}
                onChange={(e) => setOrderForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Optional delivery notes or urgency..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOrderOpen(false)}>Cancel</Button>
              <Button type="submit"><Send className="h-4 w-4" /> Submit Request</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {role === "boss" ? "Boss Executive Overview" : "Manager Operations Overview"}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {role === "boss"
              ? "Guide Manager on product selling prices and approve real-time purchase requests."
              : "Manage warehouse stock, add products to sell with Boss guidance, and compare live SerpAPI prices."}
          </p>
        </div>
        <div className="flex gap-2">
          {role === "boss" ? (
            <>
              <Button variant="outline" onClick={() => onNavigate("profile")}>
                <Crown className="h-4 w-4 text-amber-500" /> Boss Profile
              </Button>
              <Button variant="outline" onClick={() => onNavigate("inventory")}>
                <Crown className="h-4 w-4" /> Guide Products ({pendingGuidanceCount})
              </Button>
              <Button variant="outline" onClick={() => onNavigate("approvals")}>
                Approvals ({kpis.pending_purchase_requests})
              </Button>
              <Button
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                onClick={() => setOrderOpen(true)}
              >
                <Send className="h-4 w-4" /> Order Goods to Manager
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onNavigate("inventory")}>
                Add Product to Sell
              </Button>
              <Button onClick={() => onNavigate("workflow")}>
                <Globe className="h-4 w-4" /> Compare Live Prices
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Live Boss <-> Manager Messages, Shortage Reorder Prompts & Goods Dispatch Banners */}
      {alerts
        .filter((a) =>
          role === "boss"
            ? a.category === "shortage_reorder_question" ||
              a.category === "manager_signup" ||
              a.category === "goods_dispatched" ||
              a.category === "direct_message"
            : a.category === "boss_goods_order" ||
              a.category === "shortage_reorder_approved" ||
              a.category === "manager_assigned" ||
              a.category === "direct_message"
        )
        .slice(0, 4)
        .map((a) => {
          const isQuestion = a.category === "shortage_reorder_question";
          const isApproved = a.category === "shortage_reorder_approved";
          return (
            <div
              key={a.id}
              className={
                isQuestion
                  ? "rounded-xl border border-amber-400 bg-amber-50/95 dark:border-amber-700 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm"
                  : isApproved
                  ? "rounded-xl border border-emerald-400 bg-emerald-50/95 dark:border-emerald-700 dark:bg-emerald-950/40 p-4 flex flex-wrap items-center justify-between gap-3"
                  : "rounded-xl border border-teal-300 bg-teal-50/90 dark:border-teal-800 dark:bg-teal-950/40 p-4 flex flex-wrap items-center justify-between gap-3"
              }
            >
              <div className="flex items-start gap-3">
                {a.category === "goods_dispatched" ? (
                  <PackageCheck className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                ) : isQuestion ? (
                  <Crown className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                ) : isApproved ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <MessageSquare className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{a.title}</div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">{a.message}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {role === "boss" && isQuestion && a.entity_id ? (
                  <>
                    <Button
                      size="sm"
                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                      onClick={() => handleRespondShortageReorder(a.entity_id!, a.id, true)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Yes, Order Shortage
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRespondShortageReorder(a.entity_id!, a.id, false)}
                    >
                      No, Skip
                    </Button>
                  </>
                ) : (
                  <>
                    {role === "boss" && a.category === "manager_signup" && (
                      <Button
                        size="sm"
                        className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                        onClick={() => onNavigate("managers")}
                      >
                        Assign Manager <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {role === "admin" && a.category === "boss_goods_order" && a.entity_id && a.message.includes("shortage") && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleQuickAskBossReorder(a.entity_id!, a.id)}
                      >
                        Ask Boss Reorder
                      </Button>
                    )}
                    {role === "admin" && (a.category === "boss_goods_order" || isApproved) && (
                      <Button size="sm" onClick={() => onNavigate("workflow")}>
                        {isApproved ? "Compare & Order" : "Dispatch / Fulfill"} <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => dismissAlert(a.id)}>
                      Mark Read
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}

      {/* Clear Boss Decision Signal on Manager Overview */}
      {role === "admin" && approvedReadyPRs.length > 0 && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 dark:border-emerald-800 dark:bg-emerald-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Boss Approved {approvedReadyPRs.length} Purchase Request{approvedReadyPRs.length > 1 ? "s" : ""}!
              </div>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                {approvedReadyPRs.map((pr) => `${pr.pr_code} (${pr.title} — ${formatINR(pr.total_estimated_cost)})`).join(" • ")}
                {" "}— Ready to generate Purchase Order.
              </p>
            </div>
          </div>
          <Button size="sm" variant="success" onClick={() => onNavigate("approvals")}>
            <ShoppingCart className="h-4 w-4" /> Open & Generate PO
          </Button>
        </div>
      )}

      {role === "admin" && infoOrRejectedPRs.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <strong>Boss Action Update:</strong>{" "}
            {infoOrRejectedPRs.map((pr) => `${pr.pr_code} (${pr.status.replace("_", " ")})`).join(", ")}
          </div>
          <Button size="sm" variant="outline" onClick={() => onNavigate("approvals")}>
            View Feedback
          </Button>
        </div>
      )}

      {/* 4 Clean Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => (onNavigateInventoryFilter ? onNavigateInventoryFilter("") : onNavigate("inventory"))}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Warehouse Stock</span>
            <div className="h-8 w-8 rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 flex items-center justify-center">
              <Boxes className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold">{kpis.total_available_stock} units</div>
          <div className="mt-1 text-xs text-slate-500">{kpis.total_products} active product(s)</div>
        </button>

        <button
          type="button"
          onClick={() => (onNavigateInventoryFilter ? onNavigateInventoryFilter("") : onNavigate("inventory"))}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-amber-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Needs Boss Guidance</span>
            <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 flex items-center justify-center">
              <Crown className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold">{pendingGuidanceCount} product(s)</div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.low_stock_products + kpis.out_of_stock_products} low/out-of-stock
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("approvals")}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Boss Approvals</span>
            <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-bold">{kpis.pending_purchase_requests} pending</div>
          <div className="mt-1 text-xs text-slate-500">{kpis.approved_purchase_requests} approved</div>
        </button>

        {role === "boss" ? (
          <button
            type="button"
            onClick={() => onNavigate(salesOrders.length > 0 ? "sales" : "inventory")}
            className="text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-emerald-500 transition-all dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                {salesOrders.length > 0 ? "Sales Revenue (After GST)" : "Stock Value (After GST)"}
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center">
                <IndianRupee className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-600">
              {formatINR(salesOrders.length > 0 ? salesAfterGst : stockRetailAfterGst)}
            </div>
            <div className="mt-1 text-xs text-slate-500 truncate">
              {salesOrders.length > 0
                ? `Without GST: ${formatINR(salesWithoutGst)} • ${salesOrders.length} invoice(s)`
                : `Without GST: ${formatINR(stockRetailWithoutGst)}`}
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate("workflow")}
            className="text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-emerald-500 transition-all dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Live Market Lowest</span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center">
                <TrendingDown className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-emerald-600">
              {liveOffers.length > 0
                ? formatINR(Math.min(...liveOffers.map((o) => o.unit_price)))
                : "Check Live"}
            </div>
            <div className="mt-1 text-xs text-slate-500 truncate">
              {activeProduct ? activeProduct.name : "SerpAPI Google Shopping"}
            </div>
          </button>
        )}
      </div>

      {/* Secondary Stock Inward / Outward / Category Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("inventory")}
          className="text-left rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm hover:border-teal-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="text-xs font-medium text-slate-500">Total Categories</div>
          <div className="mt-1 text-xl font-bold">{kpis.total_categories ?? 0}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Active product groups</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate("stock_ledger")}
          className="text-left rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm hover:border-emerald-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="text-xs font-medium text-slate-500">Total Stock Inward</div>
          <div className="mt-1 text-xl font-bold text-emerald-600">+{kpis.total_stock_inward ?? 0} units</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Received &amp; returned</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate("stock_ledger")}
          className="text-left rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm hover:border-rose-500 transition-all dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="text-xs font-medium text-slate-500">Total Stock Outward</div>
          <div className="mt-1 text-xl font-bold text-rose-600">-{kpis.total_stock_outward ?? 0} units</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Issued &amp; sales dispatches</div>
        </button>
      </div>

      {/* Boss Executive Financial & Approval Charts OR Manager Live SerpAPI Charts */}
      {role === "boss" ? (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base">
                  Executive Financial &amp; Approval Summary
                </CardTitle>
                <Badge tone="info">Without GST vs After GST</Badge>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Warehouse stock valuation, sales revenue, PO spend, and purchase request approvals
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => onNavigate("sales")}>
                Sales &amp; GST <ArrowRight className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="outline" onClick={() => onNavigate("reports")}>
                Full Reports <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid lg:grid-cols-2 gap-6">
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-2">
                  Stock Value, Sales &amp; PO Spend (Without GST vs After GST)
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={bossFinancialChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val) => formatINR(Number(val))} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="withoutGst" name="Without GST" fill="#64748b" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="afterGst" name="After GST" fill="#0f766e" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500">
                    Purchase Approval &amp; Spend Summary (₹ After GST)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    PO Total: {formatINR(poAfterGst)}
                  </span>
                </div>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={approvalChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val, _name, props) => [
                          `${formatINR(Number(val))} (${props?.payload?.count ?? 0} PRs)`,
                          "PR Value",
                        ]}
                      />
                      <Bar dataKey="amount" name="PR Amount (₹)" radius={[6, 6, 0, 0]} maxBarSize={48}>
                        {approvalChartData.map((entry, idx) => (
                          <Cell key={idx} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 px-2 py-1.5">
                    <div className="font-semibold text-amber-700 dark:text-amber-300">
                      Pending ({pendingPRs.length})
                    </div>
                    <div className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                      {formatINR(approvalChartData[0].amount)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 px-2 py-1.5">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Approved ({approvedPRs.length})
                    </div>
                    <div className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                      {formatINR(approvalChartData[1].amount)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 px-2 py-1.5">
                    <div className="font-semibold text-rose-700 dark:text-rose-300">
                      Rejected/Info ({rejectedPRs.length})
                    </div>
                    <div className="font-mono text-[11px] text-rose-600 dark:text-rose-400">
                      {formatINR(approvalChartData[2].amount)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        activeProduct && (
          <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base">
                  Live SerpAPI Market Price Charts: {activeProduct.name}
                </CardTitle>
                <Badge tone="success">Real-Time Data</Badge>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Lowest live online offers fetched directly from Google Shopping India
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={String(activeProduct.id)}
                onChange={(e) => setSelectedProdId(Number(e.target.value))}
                className="w-64"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.total_available} {p.unit_of_measure})
                  </option>
                ))}
              </Select>
              <Button size="sm" variant="outline" onClick={() => onNavigate("workflow")}>
                Open Full Comparison <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loadingLive ? (
              <div className="py-12 text-center text-xs text-slate-500">Fetching live SerpAPI prices for {activeProduct.name}...</div>
            ) : liveChartData.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">No live offers loaded for this product right now.</div>
            ) : (
              <div className="grid lg:grid-cols-2 gap-6">
                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-2">Live Store Share (Pie Chart)</div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={liveChartData}
                          dataKey="price"
                          nameKey="name"
                          innerRadius={45}
                          outerRadius={80}
                          paddingAngle={3}
                          label={({ price }) => `₹${price}`}
                        >
                          {liveChartData.map((_, idx) => (
                            <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val) => formatINR(Number(val))} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-2">Lowest Live Store Prices (Bar Chart)</div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={liveChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => formatINR(Number(val))} />
                        <Bar dataKey="price" name="Unit Price (₹)" fill="#0f766e" radius={[6, 6, 0, 0]} maxBarSize={46} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        )
      )}

      {/* Stock Inward vs Outward Trend + Low Stock & Recent Products */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Stock Inward vs Outward</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">Daily warehouse unit receipts vs dispatches</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate("stock_ledger")}>
              Stock Ledger <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {!charts?.stock_movements || charts.stock_movements.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No inward or outward transactions recorded yet.
              </div>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.stock_movements}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="received" name="Inward (+)" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    <Bar dataKey="issued" name="Outward (-)" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between py-3">
              <CardTitle className="text-sm">Low Stock Alerts ({low_stock_list.length})</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => (onNavigateInventoryFilter ? onNavigateInventoryFilter("low_stock") : onNavigate("inventory"))}
              >
                View
              </Button>
            </CardHeader>
            <CardContent className="pt-0 space-y-2 text-xs">
              {low_stock_list.length === 0 ? (
                <div className="text-slate-400 py-2">All stocked items are above minimum thresholds.</div>
              ) : (
                low_stock_list.map((item) => (
                  <div key={item.id} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5 last:border-0">
                    <div className="truncate pr-2">
                      <div className="font-semibold truncate">{item.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">{item.sku} • Min {item.min_stock_level}</div>
                    </div>
                    <Badge tone={item.available <= 0 ? "danger" : "warning"}>{item.available} left</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between py-3">
              <CardTitle className="text-sm">Recently Added Products</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => onNavigate("inventory")}>Catalog</Button>
            </CardHeader>
            <CardContent className="pt-0 space-y-2 text-xs">
              {recent_products.length === 0 ? (
                <div className="text-slate-400 py-2">No products created yet.</div>
              ) : (
                recent_products.map((rp) => (
                  <div key={rp.id} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5 last:border-0">
                    <div className="truncate pr-2">
                      <div className="font-semibold truncate">{rp.name}</div>
                      <div className="text-[10px] text-slate-400">{rp.category_name} • {rp.sku}</div>
                    </div>
                    <span className="font-mono font-semibold text-teal-600">{formatINR(rp.selling_price)}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* All Products & Stock Overview Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Products in Warehouse ({products.length})</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => onNavigate("inventory")}>
            Manage Products <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Cost (Excl. / After GST)</th>
                <th className="px-4 py-3 text-right">Sell (Excl. / After GST)</th>
                <th className="px-4 py-3 text-right">In Stock</th>
                <th className="px-4 py-3">Boss Guidance</th>
                <th className="px-4 py-3">Stock Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs">{p.sku}</td>
                  <td className="px-4 py-3 font-semibold">{p.name}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs">
                    <div>{formatINR(p.standard_cost)}</div>
                    <div className="text-[10px] text-slate-400">After {p.gst_rate}%: {formatINR(withGst(p.standard_cost, p.gst_rate))}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-teal-600">
                    <div>{formatINR(p.selling_price)}</div>
                    <div className="text-[10px] text-teal-500/80">After {p.gst_rate}%: {formatINR(withGst(p.selling_price, p.gst_rate))}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-bold">{p.total_available} {p.unit_of_measure}</td>
                  <td className="px-4 py-3">
                    <Badge tone={p.guidance_status === "approved_by_boss" ? "success" : "warning"}>
                      {p.guidance_status.replace(/_/g, " ")}
                    </Badge>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={p.stock_status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Recent Product Requests */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Active Requests</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => onNavigate(role === "boss" ? "profile" : "workflow")}>
            View All <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Request</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Requested By</th>
                {role === "boss" && <th className="px-4 py-3">Assigned Manager</th>}
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Shortage</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Challan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {recent_product_requests.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs">{r.request_code}</td>
                  <td className="px-4 py-3 font-medium">{r.product_name}</td>
                  <td className="px-4 py-3 text-slate-500">{r.requester_name}</td>
                  {role === "boss" && (
                    <td className="px-4 py-3 text-xs font-medium text-amber-600 dark:text-amber-400">
                      {r.assigned_manager_name ? (
                        r.assigned_manager_name
                      ) : managers.length > 0 ? (
                        <Select
                          className="h-7 text-xs w-40"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              void handleAssignManagerToReq(r.id, Number(e.target.value));
                            }
                          }}
                        >
                          <option value="">Assign Manager...</option>
                          {managers.map((m) => (
                            <option key={m.id} value={m.id}>{m.full_name}</option>
                          ))}
                        </Select>
                      ) : (
                        "Unassigned"
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right">{r.quantity}</td>
                  <td className="px-4 py-3 text-right">
                    {r.shortage > 0 ? <Badge tone="warning">{r.shortage}</Badge> : <span className="text-emerald-600">0</span>}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {r.status === "fulfilled_internally" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/api/requests/${r.id}/challan-pdf`,
                            `Challan-${r.request_code}.pdf`
                          )
                        }
                      >
                        <FileText className="h-3.5 w-3.5" /> PDF
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Boss Order Goods Modal */}
      <Modal
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        title="Order Goods to Manager"
        subtitle="Choose which Manager receives this order and specify the quantity."
      >
        <form onSubmit={handleBossOrderGoods} className="space-y-3">
          <div>
            <Label>Send to Manager *</Label>
            <Select
              required
              value={orderForm.assigned_manager_id}
              onChange={(e) => setOrderForm((f) => ({ ...f, assigned_manager_id: e.target.value }))}
            >
              {managers.length === 0 ? (
                <option value="">-- No active Managers assigned (Assign in Boss Portal) --</option>
              ) : (
                managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.department || "Operations"} • {m.email})
                  </option>
                ))
              )}
            </Select>
          </div>
          <div>
            <Label>Select Product (or leave custom below)</Label>
            <Select
              value={orderForm.product_id}
              onChange={(e) => {
                const pid = e.target.value;
                const prod = products.find((p) => String(p.id) === pid);
                setOrderForm((f) => ({
                  ...f,
                  product_id: pid,
                  requested_product_name: prod ? prod.name : f.requested_product_name,
                }));
              }}
            >
              <option value="">-- Custom Item --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (In Warehouse: {p.total_available} {p.unit_of_measure})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Product Name *</Label>
            <Input
              required
              value={orderForm.requested_product_name}
              onChange={(e) => setOrderForm((f) => ({ ...f, requested_product_name: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quantity * (Any amount allowed)</Label>
              <Input
                type="number"
                min={1}
                required
                value={orderForm.requested_quantity}
                onChange={(e) => setOrderForm((f) => ({ ...f, requested_quantity: Number(e.target.value) }))}
              />
            </div>
            <div>
              <Label>Allocate To (Boss / Person / Dept) *</Label>
              <Input
                required
                placeholder="e.g., Rahul (Sales) or Boss Office"
                value={orderForm.requester_name}
                onChange={(e) => setOrderForm((f) => ({ ...f, requester_name: e.target.value }))}
              />
            </div>
          </div>
          {(() => {
            const selProd = products.find((p) => String(p.id) === orderForm.product_id);
            if (!selProd) return null;
            const reqQty = Math.max(0, Number(orderForm.requested_quantity) || 0);
            const inStock = selProd.total_available;
            const shortage = Math.max(0, reqQty - inStock);
            return shortage > 0 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 text-xs">
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  Order {reqQty} allowed: {inStock} is in stock, {shortage} is shortage
                </div>
                <div className="text-amber-800 dark:text-amber-300 mt-0.5">
                  {inStock > 0
                    ? `First ${inStock} will be sent from warehouse, then Manager will send a buy request to Boss for the remaining ${shortage}.`
                    : `0 in stock — Manager will send a purchase request to Boss for all ${shortage} units.`}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 p-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                <strong>{inStock} is in stock</strong> — full quantity ({reqQty}) ready to dispatch.
              </div>
            );
          })()}
          <div>
            <Label>Instructions for Manager</Label>
            <Textarea
              placeholder="e.g., Please deliver 5 laptops to Rahul in Sales today and update me once sent."
              value={orderForm.reason}
              onChange={(e) => setOrderForm((f) => ({ ...f, reason: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOrderOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              <Send className="h-4 w-4" /> Send Order to Manager
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
