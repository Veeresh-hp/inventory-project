import React, { useEffect, useState } from "react";
import { FileText, Plus, Receipt } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatDateTime, formatINR } from "../lib/utils";
import type { Customer, Product, Warehouse } from "../types/erp";
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Modal,
  Select,
} from "../components/ui/primitives";
import { StatusBadge } from "../components/shared/StatusBadge";

interface SaleRow {
  id: number;
  invoice_number: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_gst?: string | null;
  sku: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal?: number;
  gst_rate: number;
  gst_amount: number;
  total_amount: number;
  payment_status: string;
  created_at: string;
}

export function SalesInvoicesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isManager = user?.role.name === "admin";

  const [sales, setSales] = useState<SaleRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [open, setOpen] = useState(false);

  const [form, setForm] = useState({
    product_id: "",
    storage_location_id: "",
    quantity: "1",
    unit_price: "0",
    gst_rate: "18",
    customer_name: "",
    customer_phone: "",
    customer_gst: "",
    payment_status: "paid",
  });

  const load = async () => {
    const [sList, pList, wList, cList] = await Promise.all([
      apiRequest<SaleRow[]>("/api/sales"),
      apiRequest<Product[]>("/api/inventory/products"),
      apiRequest<Warehouse[]>("/api/warehouses"),
      apiRequest<Customer[]>("/api/customers").catch(() => [] as Customer[]),
    ]);
    setSales(sList);
    setProducts(pList);
    setWarehouses(wList);
    setCustomers(cList);
  };

  useEffect(() => {
    void load();
  }, []);

  const allLocations = warehouses.flatMap((w) =>
    w.locations.map((l) => ({
      id: l.id,
      label: `${w.name} (${l.rack_number}/${l.bin_code})`,
    }))
  );

  const openModal = () => {
    const p = products[0];
    setSelectedCustomerId("");
    setForm({
      product_id: String(p?.id || ""),
      storage_location_id: String(p?.locations[0]?.storage_location_id || allLocations[0]?.id || ""),
      quantity: "1",
      unit_price: String(p?.selling_price || p?.standard_cost || 0),
      gst_rate: String(p?.gst_rate || 18),
      customer_name: "",
      customer_phone: "",
      customer_gst: "",
      payment_status: "paid",
    });
    setOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ invoice_number: string; total_amount: number }>("/api/sales", {
        method: "POST",
        body: JSON.stringify({
          product_id: Number(form.product_id),
          storage_location_id: Number(form.storage_location_id),
          quantity: Number(form.quantity),
          unit_price: Number(form.unit_price),
          gst_rate: Number(form.gst_rate),
          customer_name: form.customer_name,
          customer_phone: form.customer_phone || null,
          customer_gst: form.customer_gst || null,
          payment_status: form.payment_status,
        }),
      });
      toast("GST Invoice generated", `${res.invoice_number} • ${formatINR(res.total_amount)}`, "success");
      setOpen(false);
      await load();
    } catch (err) {
      toast("Invoice failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sales Orders & GST Invoices</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create customer sales invoices (auto-deducts stock, triggers reorder rules) and download PDF Tax Invoices
          </p>
        </div>
        {isManager && (
          <Button onClick={openModal}>
            <Plus className="h-4 w-4" /> New GST Invoice
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Without GST</th>
                <th className="px-4 py-3 text-right">GST</th>
                <th className="px-4 py-3 text-right">After GST Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sales.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-400">
                    No sales invoices created yet. Click <strong>New GST Invoice</strong> to bill a customer.
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-teal-600">{s.invoice_number}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(s.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{s.customer_name}</div>
                      {s.customer_gst && <div className="text-[11px] font-mono text-slate-400">GST: {s.customer_gst}</div>}
                    </td>
                    <td className="px-4 py-3">{s.product_name}</td>
                    <td className="px-4 py-3 text-right">{s.quantity}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {formatINR(s.subtotal ?? s.unit_price * s.quantity)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs">{formatINR(s.gst_amount)} ({s.gst_rate}%)</td>
                    <td className="px-4 py-3 text-right font-bold text-teal-600">{formatINR(s.total_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={s.payment_status} /></td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadAuthenticatedFile(`/api/sales/${s.id}/invoice-pdf`, `${s.invoice_number}.pdf`)}
                      >
                        <FileText className="h-3.5 w-3.5" /> Invoice PDF
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Sales Order & GST Invoice">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <Label>Product *</Label>
            <Select
              value={form.product_id}
              onChange={(e) => {
                const p = products.find((item) => String(item.id) === e.target.value);
                setForm((f) => ({
                  ...f,
                  product_id: e.target.value,
                  unit_price: String(p?.selling_price || p?.standard_cost || 0),
                  gst_rate: String(p?.gst_rate || 18),
                  storage_location_id: String(p?.locations[0]?.storage_location_id || f.storage_location_id),
                }));
              }}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (In Stock: {p.total_available})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Dispatch Location *</Label>
            <Select value={form.storage_location_id} onChange={(e) => setForm((f) => ({ ...f, storage_location_id: e.target.value }))}>
              {allLocations.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Qty *</Label>
              <Input type="number" min={1} required value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} />
            </div>
            <div>
              <Label>Selling Price (₹) *</Label>
              <Input type="number" step="0.01" required value={form.unit_price} onChange={(e) => setForm((f) => ({ ...f, unit_price: e.target.value }))} />
            </div>
            <div>
              <Label>GST %</Label>
              <Input type="number" step="0.1" value={form.gst_rate} onChange={(e) => setForm((f) => ({ ...f, gst_rate: e.target.value }))} />
            </div>
          </div>
          {customers.length > 0 && (
            <div>
              <Label>Saved Customer (optional auto-fill)</Label>
              <Select
                value={selectedCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCustomerId(id);
                  const c = customers.find((item) => String(item.id) === id);
                  if (c) {
                    setForm((f) => ({
                      ...f,
                      customer_name: c.name,
                      customer_phone: c.phone || "",
                      customer_gst: c.gst_number || "",
                    }));
                  }
                }}
              >
                <option value="">-- Enter customer manually --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ""}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Customer Name *</Label>
              <Input required placeholder="e.g., Horizon Solutions" value={form.customer_name} onChange={(e) => setForm((f) => ({ ...f, customer_name: e.target.value }))} />
            </div>
            <div>
              <Label>Customer Phone</Label>
              <Input value={form.customer_phone} onChange={(e) => setForm((f) => ({ ...f, customer_phone: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Customer GSTIN (optional)</Label>
              <Input placeholder="e.g., 07AABCH1234F1Z2" value={form.customer_gst} onChange={(e) => setForm((f) => ({ ...f, customer_gst: e.target.value }))} />
            </div>
            <div>
              <Label>Payment Status</Label>
              <Select value={form.payment_status} onChange={(e) => setForm((f) => ({ ...f, payment_status: e.target.value }))}>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
              </Select>
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-3 text-xs flex flex-wrap justify-between gap-2">
            <span>
              Without GST: <strong>{formatINR(Number(form.unit_price || 0) * Number(form.quantity || 0))}</strong>
            </span>
            <span>
              GST ({form.gst_rate}%):{" "}
              <strong>
                {formatINR((Number(form.unit_price || 0) * Number(form.quantity || 0) * Number(form.gst_rate || 0)) / 100)}
              </strong>
            </span>
            <span className="text-teal-700 dark:text-teal-400">
              After GST Total:{" "}
              <strong>
                {formatINR(
                  Number(form.unit_price || 0) * Number(form.quantity || 0) * (1 + Number(form.gst_rate || 0) / 100)
                )}
              </strong>
            </span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit"><Receipt className="h-4 w-4" /> Create Invoice</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
