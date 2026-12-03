import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Crown,
  Mail,
  Phone,
  Send,
  ShieldCheck,
  ShieldOff,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { useToast } from "../context/ToastContext";
import { apiRequest } from "../lib/api";
import { formatDateTime } from "../lib/utils";
import type { ManagedAccount, Product } from "../types/erp";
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

export function ManagersPage() {
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [deptEdits, setDeptEdits] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);

  // Send order directly to a chosen Manager
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    assigned_manager_id: "",
    product_id: "",
    requested_product_name: "",
    requested_quantity: 1,
    requester_name: "Boss Office",
    reason: "",
  });

  const loadData = async () => {
    try {
      const [users, prods] = await Promise.all([
        apiRequest<ManagedAccount[]>("/api/auth/users"),
        apiRequest<Product[]>("/api/inventory/products"),
      ]);
      setAccounts(users);
      setProducts(prods);
      const depts: Record<number, string> = {};
      for (const u of users) {
        depts[u.id] = u.department || "Operations";
      }
      setDeptEdits(depts);
      if (prods.length > 0 && !orderForm.product_id) {
        setOrderForm((f) => ({
          ...f,
          product_id: String(prods[0].id),
          requested_product_name: prods[0].name,
        }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAssignManager = async (u: ManagedAccount) => {
    try {
      await apiRequest(`/api/auth/users/${u.id}/assign-manager`, {
        method: "POST",
        body: JSON.stringify({
          department: deptEdits[u.id] || u.department || "Operations",
          is_active: true,
        }),
      });
      toast(`${u.full_name} assigned as Manager`, "They can now access their independent Manager dashboard.", "success");
      await loadData();
    } catch (err) {
      toast("Assignment failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleUnassign = async (u: ManagedAccount) => {
    try {
      await apiRequest(`/api/auth/users/${u.id}/unassign`, { method: "POST" });
      toast(`${u.full_name} moved to Pending`, undefined, "info");
      await loadData();
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleToggleActive = async (u: ManagedAccount) => {
    try {
      await apiRequest(`/api/auth/users/${u.id}/status`, {
        method: "POST",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      toast(u.is_active ? `${u.full_name} suspended` : `${u.full_name} activated`, undefined, "success");
      await loadData();
    } catch (err) {
      toast("Update failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const openOrderForManager = (manager: ManagedAccount) => {
    setOrderForm((f) => ({
      ...f,
      assigned_manager_id: String(manager.id),
      product_id: f.product_id || String(products[0]?.id || ""),
      requested_product_name: f.requested_product_name || products[0]?.name || "",
    }));
    setOrderOpen(true);
  };

  const handleSendOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        request: { request_code: string; assigned_manager_name?: string | null; shortage_quantity: number };
      }>("/api/requests", {
        method: "POST",
        body: JSON.stringify({
          assigned_manager_id: orderForm.assigned_manager_id ? Number(orderForm.assigned_manager_id) : null,
          product_id: orderForm.product_id ? Number(orderForm.product_id) : null,
          requested_product_name: orderForm.requested_product_name,
          requested_quantity: Number(orderForm.requested_quantity),
          requester_name: orderForm.requester_name,
          urgency: "high",
          reason: orderForm.reason || `Boss assigned order to Manager for ${orderForm.requester_name}`,
        }),
      });
      toast(
        `Sent to ${res.request.assigned_manager_name || "Manager"}!`,
        `${res.request.request_code} created cleanly`,
        "success"
      );
      setOrderOpen(false);
      await loadData();
    } catch (err) {
      toast("Order failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const pendingAccounts = accounts.filter((a) => a.role_name === "pending");
  const managers = accounts.filter((a) => a.role_name === "admin");

  if (loading) {
    return <div className="py-14 text-center text-sm text-slate-500">Loading registered accounts...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Crown className="h-6 w-6 text-amber-500" />
            Boss Team &amp; Manager Assignment
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Assign Managers from registered accounts, manage independent access, and choose which Manager receives each goods order.
          </p>
        </div>
        {managers.filter((m) => m.is_active).length > 0 && (
          <Button
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
            onClick={() => openOrderForManager(managers.filter((m) => m.is_active)[0])}
          >
            <Send className="h-4 w-4" /> Send Order to Chosen Manager
          </Button>
        )}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Registered Users</div>
              <div className="text-2xl font-bold text-amber-600">{pendingAccounts.length}</div>
            </div>
            <Clock className="h-7 w-7 text-amber-500/80" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Active Managers</div>
              <div className="text-2xl font-bold text-emerald-600">
                {managers.filter((m) => m.is_active).length}
              </div>
            </div>
            <UserCheck className="h-7 w-7 text-emerald-600/80" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Total Non-Boss Accounts</div>
              <div className="text-2xl font-bold">{accounts.length}</div>
            </div>
            <Users className="h-7 w-7 text-slate-400" />
          </CardContent>
        </Card>
      </div>

      {/* Registered Standard Users (can be promoted to Manager if Boss wants) */}
      <Card className="border-amber-300/60 dark:border-amber-800/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-amber-500" />
            Registered Users ({pendingAccounts.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendingAccounts.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              No standard Users waiting right now. New signups start as User and appear here if you want to promote them to Manager.
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {pendingAccounts.map((u) => (
                <div
                  key={u.id}
                  className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{u.full_name}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Mail className="h-3 w-3" /> {u.email}
                      </div>
                      {u.phone && (
                        <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3" /> {u.phone}
                        </div>
                      )}
                    </div>
                    <Badge tone="info">User</Badge>
                  </div>

                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[150px]">
                      <Label>Department</Label>
                      <Input
                        value={deptEdits[u.id] ?? u.department ?? ""}
                        onChange={(e) => setDeptEdits((d) => ({ ...d, [u.id]: e.target.value }))}
                        placeholder="e.g., Retail & Procurement"
                      />
                    </div>
                    <Button
                      size="sm"
                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
                      onClick={() => handleAssignManager(u)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Make Manager
                    </Button>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Registered: {formatDateTime(u.created_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assigned Independent Managers */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-teal-600" />
            Assigned Managers ({managers.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Manager</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3 text-right">Assigned Orders</th>
                <th className="px-4 py-3 text-right">PRs Submitted</th>
                <th className="px-4 py-3 text-right">GST Sales</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {managers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No active Managers assigned yet. Approve a pending account above.
                  </td>
                </tr>
              ) : (
                managers.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold">{m.full_name}</div>
                      <div className="text-xs text-slate-400">{m.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">{m.department || "Operations"}</td>
                    <td className="px-4 py-3 text-right font-mono">{m.assigned_orders_count}</td>
                    <td className="px-4 py-3 text-right font-mono">{m.purchase_requests_count}</td>
                    <td className="px-4 py-3 text-right font-mono">{m.sales_count}</td>
                    <td className="px-4 py-3">
                      <Badge tone={m.is_active ? "success" : "danger"}>
                        {m.is_active ? "Active Manager" : "Suspended"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {m.is_active && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openOrderForManager(m)}
                          >
                            <Send className="h-3.5 w-3.5" /> Send Order
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleToggleActive(m)}
                        >
                          {m.is_active ? (
                            <>
                              <ShieldOff className="h-3.5 w-3.5" /> Suspend
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Activate
                            </>
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleUnassign(m)}
                        >
                          <UserX className="h-3.5 w-3.5" /> Demote to User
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

      {/* Send Order to Specific Manager Modal */}
      <Modal
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        title="Send Goods Order to Specific Manager"
        subtitle="Only the Manager you select will receive and handle this order independently."
      >
        <form onSubmit={handleSendOrder} className="space-y-3">
          <div>
            <Label>Send to Manager *</Label>
            <Select
              required
              value={orderForm.assigned_manager_id}
              onChange={(e) => setOrderForm((f) => ({ ...f, assigned_manager_id: e.target.value }))}
            >
              <option value="">-- Choose Manager --</option>
              {managers
                .filter((m) => m.is_active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.department || "Operations"} • {m.email})
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <Label>Product</Label>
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quantity * (Any amount)</Label>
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
                value={orderForm.requester_name}
                onChange={(e) => setOrderForm((f) => ({ ...f, requester_name: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Instructions</Label>
            <Textarea
              value={orderForm.reason}
              onChange={(e) => setOrderForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Optional instructions for the selected Manager..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOrderOpen(false)}>Cancel</Button>
            <Button type="submit" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold">
              <Send className="h-4 w-4" /> Send Order
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
