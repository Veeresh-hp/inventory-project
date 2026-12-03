import React, { useEffect, useState } from "react";
import { Building, Phone, Plus, Search, Star } from "lucide-react";
import { useToast } from "../context/ToastContext";
import { apiRequest } from "../lib/api";
import { formatDate, formatINR } from "../lib/utils";
import type { Vendor } from "../types/erp";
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
  Textarea,
} from "../components/ui/primitives";

interface VendorHistory {
  vendor: Vendor;
  products_supplied: Array<{
    product_id: number;
    product_name: string;
    sku: string;
    last_purchase_price?: number | null;
    lead_time_days: number;
  }>;
  quotations: Array<{
    id: number;
    quotation_code: string;
    product_name: string;
    quoted_unit_price: number;
    gst_rate: number;
    delivery_days: number;
    created_at: string;
  }>;
  purchase_orders: Array<{
    id: number;
    po_code: string;
    product_name: string;
    ordered_quantity: number;
    total_amount: number;
    status: string;
    payment_status: string;
  }>;
}

export function VendorsPage() {
  const { toast } = useToast();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [search, setSearch] = useState("");
  const [selectedHistory, setSelectedHistory] = useState<VendorHistory | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    vendor_code: "",
    company_name: "",
    contact_person: "",
    email: "",
    phone: "",
    city: "",
    gst_number: "",
    is_regular_vendor: false,
    avg_delivery_days: "3",
    notes: "",
  });

  const load = async () => {
    const q = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
    const data = await apiRequest<Vendor[]>(`/api/vendors${q}`);
    setVendors(data);
  };

  useEffect(() => {
    void load();
  }, [search]);

  const openHistory = async (vendorId: number) => {
    const hist = await apiRequest<VendorHistory>(`/api/vendors/${vendorId}/history`);
    setSelectedHistory(hist);
  };

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/vendors", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          avg_delivery_days: Number(form.avg_delivery_days),
        }),
      });
      toast("Vendor registered", form.company_name, "success");
      setModalOpen(false);
      await load();
    } catch (err) {
      toast("Registration failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Centralized Vendor Directory</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage regular and alternative suppliers, GST details, historical quotes, and delivery performance
          </p>
        </div>
        <div className="flex gap-2">
          <div className="relative w-60">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input placeholder="Search vendor or city..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Register Vendor
          </Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
          {vendors.map((v) => (
            <Card key={v.id} className="hover:border-blue-300 dark:hover:border-blue-800 transition-colors">
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-400">{v.vendor_code}</span>
                      {v.is_regular_vendor && <Badge tone="info">Regular Vendor</Badge>}
                    </div>
                    <h3 className="font-semibold text-sm mt-1">{v.company_name}</h3>
                    <p className="text-xs text-slate-500">{v.contact_person} {v.city ? `• ${v.city}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-1 text-xs font-semibold text-amber-600">
                    <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" /> {v.rating}
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-slate-400" /> {v.phone}
                  </div>
                  {v.gst_number && (
                    <div className="flex items-center gap-1.5 font-mono text-[11px]">
                      <Building className="h-3.5 w-3.5 text-slate-400" /> GST: {v.gst_number}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500">
                    Lead: <strong>{v.avg_delivery_days}d</strong> • On-time: <strong>{v.on_time_delivery_pct}%</strong>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => openHistory(v.id)}>
                    History & Quotes
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>
              {selectedHistory ? `Vendor Profile: ${selectedHistory.vendor.company_name}` : "Select a Vendor"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {!selectedHistory ? (
              <p className="text-slate-500">Click "History & Quotes" on any vendor card to inspect past pricing, POs, and quotations.</p>
            ) : (
              <>
                <div>
                  <h4 className="font-semibold uppercase text-slate-400 mb-1.5">Products & Last Purchase Prices</h4>
                  {selectedHistory.products_supplied.length === 0 ? (
                    <p className="text-slate-400">No historical purchase items recorded.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedHistory.products_supplied.map((p) => (
                        <div key={p.product_id} className="flex justify-between rounded bg-slate-50 dark:bg-slate-800/60 p-2">
                          <span>{p.product_name}</span>
                          <span className="font-mono font-semibold">
                            {p.last_purchase_price ? formatINR(p.last_purchase_price) : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="font-semibold uppercase text-slate-400 mb-1.5">Historical Quotations</h4>
                  {selectedHistory.quotations.map((q) => (
                    <div key={q.id} className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="font-mono text-blue-600">{q.quotation_code}</span> • {q.product_name}
                      </div>
                      <div className="font-semibold">{formatINR(q.quoted_unit_price)} ({formatDate(q.created_at)})</div>
                    </div>
                  ))}
                </div>

                <div>
                  <h4 className="font-semibold uppercase text-slate-400 mb-1.5">Purchase Orders</h4>
                  {selectedHistory.purchase_orders.length === 0 ? (
                    <p className="text-slate-400">No POs placed yet.</p>
                  ) : (
                    selectedHistory.purchase_orders.map((po) => (
                      <div key={po.id} className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                        <span>{po.po_code} — {po.product_name} (x{po.ordered_quantity})</span>
                        <span className="font-semibold">{formatINR(po.total_amount)}</span>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Register New Vendor">
        <form onSubmit={handleCreateVendor} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Vendor Code *</Label>
              <Input required placeholder="VND-005" value={form.vendor_code} onChange={(e) => setForm((f) => ({ ...f, vendor_code: e.target.value }))} />
            </div>
            <div>
              <Label>Company Name *</Label>
              <Input required value={form.company_name} onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Contact Person *</Label>
              <Input required value={form.contact_person} onChange={(e) => setForm((f) => ({ ...f, contact_person: e.target.value }))} />
            </div>
            <div>
              <Label>Phone *</Label>
              <Input required value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Email</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </div>
            <div>
              <Label>GST Number (optional)</Label>
              <Input value={form.gst_number} onChange={(e) => setForm((f) => ({ ...f, gst_number: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>City</Label>
              <Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
            <div>
              <Label>Avg Delivery Days</Label>
              <Input type="number" value={form.avg_delivery_days} onChange={(e) => setForm((f) => ({ ...f, avg_delivery_days: e.target.value }))} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={form.is_regular_vendor} onChange={(e) => setForm((f) => ({ ...f, is_regular_vendor: e.target.checked }))} />
            Mark as Regular / Default Vendor
          </label>
          <div>
            <Label>Notes</Label>
            <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Register Vendor</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
