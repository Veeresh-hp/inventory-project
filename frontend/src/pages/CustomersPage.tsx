import { useEffect, useState } from "react";
import { Edit3, Mail, MapPin, Phone, Plus, Search, Trash2, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest } from "../lib/api";
import type { Customer } from "../types/erp";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Modal, Textarea } from "../components/ui/primitives";
import { ConfirmDialog } from "../components/shared/ConfirmDialog";

const EMPTY_FORM = {
  name: "",
  phone: "",
  email: "",
  address: "",
  gst_number: "",
  notes: "",
};

export function CustomersPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isBossOrManager = user?.role.name === "admin" || user?.role.name === "boss";

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  const load = async (qStr = search) => {
    try {
      const qs = qStr.trim() ? `?q=${encodeURIComponent(qStr.trim())}` : "";
      const rows = await apiRequest<Customer[]>(`/api/customers${qs}`);
      setCustomers(rows);
    } catch (err) {
      toast("Failed to load customers", err instanceof Error ? err.message : "Error", "error");
    }
  };

  useEffect(() => {
    load("");
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({
      name: c.name || "",
      phone: c.phone || "",
      email: c.email || "",
      address: c.address || "",
      gst_number: c.gst_number || "",
      notes: c.notes || "",
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/customers/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        toast("Customer updated", form.name, "success");
      } else {
        await apiRequest("/api/customers", {
          method: "POST",
          body: JSON.stringify(form),
        });
        toast("Customer added", form.name, "success");
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/customers/${deleteTarget.id}`, { method: "DELETE" });
      toast("Customer removed", deleteTarget.name, "success");
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast("Delete failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Users className="h-6 w-6 text-teal-600" /> Customers Directory
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage recurring buyers for fast GST invoice selection and dispatch tracking.
          </p>
        </div>
        {isBossOrManager && (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add Customer
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search customer name, phone, email, or GSTIN..."
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearch(val);
                  load(val);
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Saved Customers ({customers.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Customer Name</th>
                <th className="px-4 py-3">Phone / Email</th>
                <th className="px-4 py-3">GSTIN</th>
                <th className="px-4 py-3">Address</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-400">
                    No customers found. Click <strong>Add Customer</strong> to register one.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                      {c.notes && <div className="text-xs text-slate-400 truncate max-w-xs">{c.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs space-y-0.5">
                      {c.phone && (
                        <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <Phone className="h-3 w-3 text-slate-400" /> {c.phone}
                        </div>
                      )}
                      {c.email && (
                        <div className="flex items-center gap-1.5 text-slate-500">
                          <Mail className="h-3 w-3 text-slate-400" /> {c.email}
                        </div>
                      )}
                      {!c.phone && !c.email && <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{c.gst_number || "—"}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {c.address ? (
                        <span className="inline-flex items-start gap-1">
                          <MapPin className="h-3 w-3 mt-0.5 shrink-0 text-slate-400" /> {c.address}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isBossOrManager && (
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openEdit(c)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}>
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Customer: ${editing.name}` : "Add New Customer"}
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <Label>Customer / Company Name *</Label>
            <Input
              required
              placeholder="e.g., Horizon Solutions Pvt Ltd"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Phone Number</Label>
              <Input
                placeholder="+91 98..."
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
            <div>
              <Label>Email Address</Label>
              <Input
                type="email"
                placeholder="billing@customer.com"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>GSTIN (optional)</Label>
            <Input
              placeholder="e.g., 29ABCDE1234F1Z5"
              value={form.gst_number}
              onChange={(e) => setForm((f) => ({ ...f, gst_number: e.target.value }))}
            />
          </div>
          <div>
            <Label>Billing / Shipping Address</Label>
            <Textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Input
              placeholder="Credit terms or delivery preferences"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? "Save Changes" : "Create Customer"}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Customer"
        message={`Remove ${deleteTarget?.name} from the customer directory? Existing GST invoices will remain intact.`}
        confirmLabel="Remove Customer"
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
