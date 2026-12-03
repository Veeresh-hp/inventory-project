import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Award,
  Bell,
  Boxes,
  ClipboardCheck,
  Crown,
  FileSpreadsheet,
  FileText,
  Globe,
  IndianRupee,
  LogOut,
  Mail,
  MessageSquare,
  PackageCheck,
  Phone,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatDateTime, formatINR, withGst } from "../lib/utils";
import type { ManagerSummary, NotificationItem, Product, PurchaseOrder, PurchaseRequest } from "../types/erp";
import type { NavTab } from "../components/layout/AppShell";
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

interface ProductRequestItem {
  id: number;
  request_code: string;
  requester_name: string;
  assigned_manager_id?: number | null;
  assigned_manager_name?: string | null;
  product_id?: number | null;
  requested_product_name: string;
  requested_quantity: number;
  available_at_check: number;
  shortage_quantity: number;
  urgency: string;
  reason?: string | null;
  status: string;
  created_at: string;
}

interface SaleRow {
  id: number;
  invoice_number: string;
  quantity: number;
  unit_price: number;
  subtotal?: number;
  gst_amount: number;
  total_amount: number;
}

function getInitials(name?: string) {
  if (!name) return "U";
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export function ProfilePage({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user, logout, refreshUser } = useAuth();
  const { toast } = useToast();
  const isBoss = user?.role.name === "boss";
  const isUser = user?.role.name === "pending";

  const [products, setProducts] = useState<Product[]>([]);
  const [prs, setPrs] = useState<PurchaseRequest[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [requests, setRequests] = useState<ProductRequestItem[]>([]);
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const [managers, setManagers] = useState<ManagerSummary[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [loading, setLoading] = useState(true);

  // Order Goods to Manager modal (Boss)
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    assigned_manager_id: "",
    product_id: "",
    requested_product_name: "",
    requested_quantity: 1,
    requester_name: "Boss Office",
    reason: "",
  });

  // Message Manager / Boss modal
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgRequestId, setMsgRequestId] = useState<string>("");
  const [msgChannel, setMsgChannel] = useState<"in_app" | "email" | "whatsapp">("in_app");
  const [msgText, setMsgText] = useState("");

  const loadProfileData = async () => {
    try {
      const [prods, prList, poList, saleList, reqList, notifData, mgrs] = await Promise.all([
        apiRequest<Product[]>("/api/inventory/products"),
        isUser ? Promise.resolve<PurchaseRequest[]>([]) : apiRequest<PurchaseRequest[]>("/api/purchases/requests"),
        isUser ? Promise.resolve<PurchaseOrder[]>([]) : apiRequest<PurchaseOrder[]>("/api/purchases/orders"),
        isUser ? Promise.resolve<SaleRow[]>([]) : apiRequest<SaleRow[]>("/api/sales"),
        apiRequest<ProductRequestItem[]>("/api/requests"),
        apiRequest<{ unread_count: number; items: NotificationItem[] }>("/api/notifications?unread_only=true"),
        isBoss ? apiRequest<ManagerSummary[]>("/api/auth/managers").catch(() => []) : Promise.resolve([]),
      ]);
      setProducts(prods);
      setPrs(prList);
      setPos(poList);
      setSales(saleList);
      setRequests(reqList);
      setAlerts(notifData.items);
      setManagers(mgrs);
      setUnreadAlerts(notifData.unread_count);
      setOrderForm((f) => ({
        ...f,
        assigned_manager_id: f.assigned_manager_id || (mgrs[0] ? String(mgrs[0].id) : ""),
        product_id: f.product_id || (prods[0] ? String(prods[0].id) : ""),
        requested_product_name: f.requested_product_name || (prods[0] ? prods[0].name : ""),
      }));
      if (reqList.length > 0 && !msgRequestId) {
        setMsgRequestId(String(reqList[0].id));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfileData();
  }, []);

  const handleOrderGoods = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ request: { request_code: string; shortage_quantity: number; assigned_manager_name?: string | null } }>("/api/requests", {
        method: "POST",
        body: JSON.stringify({
          assigned_manager_id: orderForm.assigned_manager_id ? Number(orderForm.assigned_manager_id) : null,
          product_id: orderForm.product_id ? Number(orderForm.product_id) : null,
          requested_product_name: orderForm.requested_product_name,
          requested_quantity: Number(orderForm.requested_quantity),
          requester_name: orderForm.requester_name,
          urgency: "high",
          reason: orderForm.reason || `Boss ordered goods for ${orderForm.requester_name}`,
        }),
      });
      const mgrName = res.request.assigned_manager_name || "Manager";
      toast(
        `Order sent to ${mgrName}!`,
        res.request.shortage_quantity === 0
          ? `${res.request.request_code} — In stock, ${mgrName} notified`
          : `${res.request.request_code} — Shortage: ${res.request.shortage_quantity}, ${mgrName} notified`,
        "success"
      );
      setOrderOpen(false);
      await loadProfileData();
    } catch (err) {
      toast("Order failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgRequestId) {
      toast("Select a Goods Order first", "Create an order to message about.", "error");
      return;
    }
    const targetRole = isBoss ? "admin" : "boss";
    try {
      await apiRequest(`/api/requests/${msgRequestId}/message`, {
        method: "POST",
        body: JSON.stringify({
          message: msgText,
          recipient_role: targetRole,
          channel: msgChannel,
        }),
      });
      toast(`Message sent to ${isBoss ? "Manager" : "Boss"}`, undefined, "success");
      setMsgOpen(false);
      setMsgText("");
    } catch (err) {
      toast("Message failed", err instanceof Error ? err.message : "Error", "error");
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
      await loadProfileData();
    } catch (err) {
      toast("Response failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading profile...</div>;
  }

  const pendingGuidance = products.filter((p) => p.guidance_status === "pending_guidance");
  const pendingPRs = prs.filter((pr) => pr.status === "pending_approval" || pr.status === "submitted");
  const decidedPRs = prs.filter((pr) => pr.status !== "pending_approval" && pr.status !== "submitted");

  const stockCostExcl = products.reduce((s, p) => s + p.standard_cost * p.total_available, 0);
  const stockCostAfter = products.reduce((s, p) => s + withGst(p.standard_cost, p.gst_rate) * p.total_available, 0);
  const stockSellExcl = products.reduce((s, p) => s + p.selling_price * p.total_available, 0);
  const stockSellAfter = products.reduce((s, p) => s + withGst(p.selling_price, p.gst_rate) * p.total_available, 0);

  const salesExcl = sales.reduce((s, x) => s + (x.subtotal ?? x.unit_price * x.quantity), 0);
  const salesAfter = sales.reduce((s, x) => s + x.total_amount, 0);
  const poExcl = pos.reduce((s, po) => s + po.unit_price * po.ordered_quantity, 0);
  const poAfter = pos.reduce((s, po) => s + po.total_amount, 0);
  const permissionList = Object.entries(user?.role.permissions || {}).filter(([, allowed]) => allowed);

  if (isUser) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-indigo-400 to-violet-600 text-white font-bold text-xl flex items-center justify-center shadow">
                {getInitials(user?.full_name)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight">{user?.full_name}</h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/25 border border-indigo-400/40 px-2.5 py-0.5 text-xs font-semibold text-indigo-200">
                    <UserRound className="h-3.5 w-3.5" /> User Account
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  {user?.role.description || "Browse products, submit goods orders, and track dispatches."}
                </p>
                <div className="flex flex-wrap gap-4 mt-2 text-xs text-slate-400">
                  <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5 text-indigo-400" /> {user?.email}</span>
                  {user?.phone && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5 text-indigo-400" /> {user.phone}</span>}
                  {user?.department && <span className="flex items-center gap-1"><UserCheck className="h-3.5 w-3.5 text-indigo-400" /> {user.department}</span>}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="border-slate-700 text-slate-200 hover:bg-slate-800" onClick={() => void refreshUser()}>
                <RefreshCw className="h-4 w-4" /> Refresh Role
              </Button>
              <Button variant="outline" className="border-slate-700 text-slate-200 hover:bg-rose-600/20" onClick={logout}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <Card className="cursor-pointer hover:border-indigo-500 transition-colors" onClick={() => onNavigate("inventory")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Catalog Products</div>
              <div className="text-2xl font-bold mt-1">{products.length}</div>
              <div className="text-xs text-indigo-600 mt-1">Browse catalog</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-indigo-500 transition-colors" onClick={() => onNavigate("dashboard")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">My Requests</div>
              <div className="text-2xl font-bold mt-1">{requests.length}</div>
              <div className="text-xs text-slate-500 mt-1">Manage my orders</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-indigo-500 transition-colors" onClick={() => onNavigate("notifications")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Unread Alerts</div>
              <div className="text-2xl font-bold mt-1">{unreadAlerts}</div>
              <div className="text-xs text-indigo-600 mt-1">View updates</div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!isBoss) {
    return (
      <div className="space-y-6">
        {/* Manager Operations Profile Hero */}
        <div className="rounded-2xl border border-teal-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950 font-bold text-xl flex items-center justify-center shadow">
                {getInitials(user?.full_name)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight">{user?.full_name}</h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/20 border border-teal-400/40 px-2.5 py-0.5 text-xs font-semibold text-teal-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Operations Manager
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1">{user?.role.description || "Warehouse, Sourcing & GST Billing Operations"}</p>
                <div className="flex flex-wrap gap-4 mt-2 text-xs text-slate-400">
                  <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5 text-teal-400" /> {user?.email}</span>
                  {user?.phone && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5 text-teal-400" /> {user.phone}</span>}
                  {user?.department && <span className="flex items-center gap-1"><UserCheck className="h-3.5 w-3.5 text-teal-400" /> {user.department}</span>}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="border-slate-700 text-slate-200 hover:bg-slate-800" onClick={() => onNavigate("workflow")}>
                <Globe className="h-4 w-4" /> Compare Live Prices
              </Button>
              {requests.length > 0 && (
                <Button onClick={() => setMsgOpen(true)}>
                  <MessageSquare className="h-4 w-4" /> Message Boss
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="cursor-pointer hover:border-teal-500 transition-colors" onClick={() => onNavigate("inventory")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Catalog Products</div>
              <div className="text-2xl font-bold mt-1">{products.length}</div>
              <div className="text-xs text-teal-600 mt-1">{pendingGuidance.length} awaiting Boss guidance</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-teal-500 transition-colors" onClick={() => onNavigate("sales")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Sales Invoices (After GST)</div>
              <div className="text-2xl font-bold mt-1">{formatINR(salesAfter)}</div>
              <div className="text-xs text-slate-500 mt-1">Without GST: {formatINR(salesExcl)}</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-teal-500 transition-colors" onClick={() => onNavigate("orders")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Purchase Orders (After GST)</div>
              <div className="text-2xl font-bold mt-1">{formatINR(poAfter)}</div>
              <div className="text-xs text-slate-500 mt-1">{pos.length} PO(s) • Excl. GST {formatINR(poExcl)}</div>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-teal-500 transition-colors" onClick={() => onNavigate("notifications")}>
            <CardContent className="p-4">
              <div className="text-xs text-slate-500">Unread Boss Orders & Alerts</div>
              <div className="text-2xl font-bold mt-1">{unreadAlerts}</div>
              <div className="text-xs text-teal-600 mt-1">Open alerts inbox</div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Manager Account & Permissions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {permissionList.length > 0 ? (
                permissionList.map(([key]) => (
                  <Badge key={key} tone="success">{key.replace(/_/g, " ")}</Badge>
                ))
              ) : (
                <span className="text-xs text-slate-500">Full Operations Manager access active</span>
              )}
            </div>
            <div className="pt-2">
              <Button variant="outline" size="sm" onClick={logout}>
                <LogOut className="h-4 w-4" /> Sign Out
              </Button>
            </div>
          </CardContent>
        </Card>

        <Modal open={msgOpen} onClose={() => setMsgOpen(false)} title="Send Message to Boss">
          <form onSubmit={handleSendMessage} className="space-y-3">
            <div>
              <Label>Related Request</Label>
              <Select value={msgRequestId} onChange={(e) => setMsgRequestId(e.target.value)}>
                {requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.request_code} — {r.requested_product_name} ({r.requester_name})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Channel</Label>
              <Select value={msgChannel} onChange={(e) => setMsgChannel(e.target.value as "in_app" | "email" | "whatsapp")}>
                <option value="in_app">In-App Notification</option>
                <option value="email">Email (SMTP)</option>
                <option value="whatsapp">WhatsApp Cloud API</option>
              </Select>
            </div>
            <div>
              <Label>Message *</Label>
              <Textarea required value={msgText} onChange={(e) => setMsgText(e.target.value)} placeholder="Update Boss on dispatch or pricing..." />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMsgOpen(false)}>Cancel</Button>
              <Button type="submit"><Send className="h-4 w-4" /> Send Message</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // BOSS EXECUTIVE PROFILE — Visually Distinct Royal Gold & Obsidian Command Center
  return (
    <div className="space-y-6">
      {/* Executive Hero Identity Banner */}
      <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-[#0b1020] via-[#131a30] to-amber-950/60 text-white p-6 lg:p-7 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="relative">
              <div className="h-20 w-20 rounded-2xl bg-gradient-to-br from-amber-300 via-amber-500 to-orange-600 text-slate-950 font-extrabold text-2xl flex items-center justify-center shadow-lg shadow-amber-500/20">
                {getInitials(user?.full_name)}
              </div>
              <div className=" -bottom-1.5 -right-1.5 absolute h-7 w-7 rounded-full bg-slate-950 border border-amber-400 flex items-center justify-center text-amber-400">
                <Crown className="h-4 w-4" />
              </div>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight text-white">{user?.full_name}</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 text-slate-950 px-3 py-0.5 text-xs font-extrabold uppercase tracking-wide">
                  <Crown className="h-3.5 w-3.5" /> Boss • Director / Final Approver
                </span>
              </div>
              <p className="text-sm text-amber-100/80 mt-1">
                {user?.role.description ||
                  "Executive pricing authority, final Purchase Request approval, GST & revenue oversight, and direct Manager dispatch orders."}
              </p>
              <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-amber-400" /> {user?.email}
                </span>
                <span className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-amber-400" /> {user?.phone || "Executive Direct Line"}
                </span>
                <span className="flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-amber-400" /> {user?.department || "Executive Board & Approvals"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold"
              onClick={() => setOrderOpen(true)}
            >
              <Send className="h-4 w-4" /> Order Goods to Manager
            </Button>
            {requests.length > 0 && (
              <Button
                variant="outline"
                className="border-amber-400/50 text-amber-200 hover:bg-amber-500/20"
                onClick={() => setMsgOpen(true)}
              >
                <MessageSquare className="h-4 w-4" /> Message Manager
              </Button>
            )}
            <Button
              variant="outline"
              className="border-slate-600 text-slate-200 hover:bg-rose-600/20 hover:text-rose-200"
              onClick={logout}
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </div>
      </div>

      {/* Shortage Reorder Questions from Manager */}
      {alerts
        .filter((a) => a.category === "shortage_reorder_question" && a.entity_id)
        .map((a) => (
          <div
            key={a.id}
            className="rounded-xl border border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <Crown className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-amber-950 dark:text-amber-100">{a.title}</div>
                <p className="text-xs text-amber-900 dark:text-amber-300 mt-0.5">{a.message}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                onClick={() => handleRespondShortageReorder(a.entity_id!, a.id, true)}
              >
                Yes, Order Shortage
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleRespondShortageReorder(a.entity_id!, a.id, false)}
              >
                No, Skip
              </Button>
            </div>
          </div>
        ))}

      {/* Executive Financial & Pending Action Snapshot (All Necessary Boss KPIs) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("approvals")}
          className="text-left rounded-xl border border-amber-300/60 dark:border-amber-700/40 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-amber-500 transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Approval Queue</span>
            <ClipboardCheck className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
            {pendingPRs.length} pending
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Est. {formatINR(pendingPRs.reduce((s, pr) => s + pr.total_estimated_cost, 0))} • {decidedPRs.length} decided
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventory")}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-amber-500 transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Catalog &amp; Price Guidance</span>
            <Boxes className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold">{products.length} product(s)</div>
          <div className="mt-1 text-xs text-slate-500">
            {pendingGuidance.length} need guidance • Sell Val {formatINR(stockSellAfter)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("sales")}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-amber-500 transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Sales Revenue (After GST)</span>
            <Receipt className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-600">{formatINR(salesAfter)}</div>
          <div className="mt-1 text-xs text-slate-500">
            Without GST: {formatINR(salesExcl)} • {sales.length} invoice(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("orders")}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-amber-500 transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">PO Spend (After GST)</span>
            <IndianRupee className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold">{formatINR(poAfter)}</div>
          <div className="mt-1 text-xs text-slate-500">
            Without GST: {formatINR(poExcl)} • {pos.length} PO(s)
          </div>
        </button>
      </div>

      {/* Quick Navigation + Role Authority Separation */}
      <div className="grid lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 border-amber-200/70 dark:border-amber-900/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Crown className="h-4 w-4 text-amber-500" />
              Boss Executive Authority &amp; All Necessary Controls
            </CardTitle>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-2 gap-3">
            {[
              {
                title: "Assign Managers & Team",
                desc: "Approve new signups as independent Managers & assign orders.",
                tab: "managers" as NavTab,
                icon: Users,
                badge: `${managers.length} active`,
              },
              {
                title: "Approve Purchase Requests",
                desc: "Review Without/After GST quotes, override suppliers, approve or reject POs.",
                tab: "approvals" as NavTab,
                icon: ClipboardCheck,
                badge: `${pendingPRs.length} pending`,
              },
              {
                title: "Guide Product Selling Prices",
                desc: "Approve Manager's new products & set selling price guidance.",
                tab: "inventory" as NavTab,
                icon: Boxes,
                badge: `${pendingGuidance.length} waiting`,
              },
              {
                title: "Audit Sales & GST Invoices",
                desc: "Verify Without GST / GST / After GST sales totals & download PDFs.",
                tab: "sales" as NavTab,
                icon: Receipt,
                badge: `${sales.length} invoices`,
              },
              {
                title: "Monitor POs & Payments",
                desc: "Track supplier POs, delivery status, payments, and download PO PDFs.",
                tab: "orders" as NavTab,
                icon: PackageCheck,
                badge: `${pos.length} orders`,
              },
              {
                title: "Executive Reports & CSVs",
                desc: "Download real-time inventory, procurement, and savings reports.",
                tab: "reports" as NavTab,
                icon: FileSpreadsheet,
                badge: "Export CSV",
              },
              {
                title: "Manager Updates & Alerts",
                desc: "View goods dispatch confirmations and direct messages from Manager.",
                tab: "notifications" as NavTab,
                icon: Bell,
                badge: `${unreadAlerts} unread`,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 hover:border-amber-500 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <Icon className="h-4 w-4 text-amber-500" />
                      {item.title}
                    </span>
                    <Badge tone="warning">{item.badge}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">{item.desc}</p>
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Role Boundary &amp; Account Credentials</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-3.5 space-y-1.5">
              <div className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <Crown className="h-3.5 w-3.5" /> What Boss Handles (Executive)
              </div>
              <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                Final Purchase Request sign-off, product selling price guidance, ordering goods to Manager, financial GST audits, and executive reporting.
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
              <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" /> Delegated to Manager (Operations)
              </div>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Live SerpAPI price comparison, warehouse rack/bin stock movements, supplier directory, customer GST invoicing, and GRN receiving.
              </p>
            </div>

            <div>
              <div className="font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Warehouse Valuation Summary</div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-400">Stock Cost (After GST)</div>
                  <div className="font-mono font-bold text-sm">{formatINR(stockCostAfter)}</div>
                  <div className="text-[10px] text-slate-400">Excl. GST: {formatINR(stockCostExcl)}</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                  <div className="text-[11px] text-slate-400">Stock Retail (After GST)</div>
                  <div className="font-mono font-bold text-sm text-emerald-600">{formatINR(stockSellAfter)}</div>
                  <div className="text-[10px] text-slate-400">Excl. GST: {formatINR(stockSellExcl)}</div>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Active Executive Permissions</div>
              <div className="flex flex-wrap gap-1.5">
                {permissionList.length > 0 ? (
                  permissionList.map(([key]) => (
                    <Badge key={key} tone="info">{key.replace(/_/g, " ")}</Badge>
                  ))
                ) : (
                  <Badge tone="warning">Full Executive Approver Authority</Badge>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Boss Goods Orders & Delivery Challans + Approval History */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Goods Orders Sent to Manager ({requests.length})</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setOrderOpen(true)}>
              <Send className="h-3.5 w-3.5" /> New Order
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Order</th>
                  <th className="px-4 py-2.5">Product &amp; Qty</th>
                  <th className="px-4 py-2.5">Allocated To</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No goods orders sent yet.
                    </td>
                  </tr>
                ) : (
                  requests.slice(0, 8).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono font-semibold text-amber-600">{r.request_code}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{r.requested_product_name}</div>
                        <div className="text-[11px] text-slate-400">Qty: {r.requested_quantity}</div>
                      </td>
                      <td className="px-4 py-2.5">{r.requester_name}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={r.status} /></td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          {r.status === "fulfilled_internally" && (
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
                              <FileText className="h-3.5 w-3.5" /> Challan
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setMsgRequestId(String(r.id));
                              setMsgOpen(true);
                            }}
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Recent Boss PR Decisions ({decidedPRs.length})</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => onNavigate("approvals")}>
              View All <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">PR</th>
                  <th className="px-4 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5 text-right">After GST</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Decided</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {decidedPRs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No PR decisions recorded yet.
                    </td>
                  </tr>
                ) : (
                  decidedPRs.slice(0, 8).map((pr) => (
                    <tr
                      key={pr.id}
                      onClick={() => onNavigate("approvals")}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-amber-600">{pr.pr_code}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[160px]">{pr.title}</div>
                      </td>
                      <td className="px-4 py-2.5">{pr.selected_source_name || pr.recommended_source_name || "-"}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {formatINR(pr.total_estimated_cost)}
                      </td>
                      <td className="px-4 py-2.5"><StatusBadge status={pr.status} /></td>
                      <td className="px-4 py-2.5 text-slate-400">{formatDateTime(pr.decided_at || pr.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      {/* Boss Order Goods Modal */}
      <Modal
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        title="Order Goods to Manager"
        subtitle="Select which independent Manager receives and handles this order."
      >
        <form onSubmit={handleOrderGoods} className="space-y-3">
          <div>
            <Label>Send to Manager *</Label>
            <Select
              required
              value={orderForm.assigned_manager_id}
              onChange={(e) => setOrderForm((f) => ({ ...f, assigned_manager_id: e.target.value }))}
            >
              {managers.length === 0 ? (
                <option value="">-- No active Managers assigned yet --</option>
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
              <Label>Allocate To *</Label>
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
              value={orderForm.reason}
              onChange={(e) => setOrderForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g., Please deliver 5 laptops to Sales today and update me once dispatched."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOrderOpen(false)}>Cancel</Button>
            <Button type="submit" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">
              <Send className="h-4 w-4" /> Send Order to Manager
            </Button>
          </div>
        </form>
      </Modal>

      {/* Direct Message Manager Modal */}
      <Modal
        open={msgOpen}
        onClose={() => setMsgOpen(false)}
        title="Send Direct Message to Manager"
        subtitle="Send instructions or follow-ups linked to an active order."
      >
        <form onSubmit={handleSendMessage} className="space-y-3">
          <div>
            <Label>Regarding Order / Request</Label>
            <Select value={msgRequestId} onChange={(e) => setMsgRequestId(e.target.value)}>
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.request_code} — {r.requested_product_name} ({r.requester_name})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Delivery Channel</Label>
            <Select value={msgChannel} onChange={(e) => setMsgChannel(e.target.value as "in_app" | "email" | "whatsapp")}>
              <option value="in_app">In-App Notification</option>
              <option value="email">Email (SMTP)</option>
              <option value="whatsapp">WhatsApp Cloud API</option>
            </Select>
          </div>
          <div>
            <Label>Message to Manager *</Label>
            <Textarea
              required
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              placeholder="Write instructions for the Manager..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMsgOpen(false)}>Cancel</Button>
            <Button type="submit" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">
              <Send className="h-4 w-4" /> Send Message
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
