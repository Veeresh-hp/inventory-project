import React, { useEffect, useState } from "react";
import { ShoppingCart } from "lucide-react";
import { apiRequest } from "../../lib/api";
import { formatINR } from "../../lib/utils";
import { useToast } from "../../context/ToastContext";
import type { Product, Vendor, Warehouse } from "../../types/erp";
import { Button, Input, Label, Modal, Select } from "../ui/primitives";

export interface DirectBuyPrefill {
  product_id?: number | null;
  product_name?: string;
  quantity?: number;
  unit_price?: number;
  gst_rate?: number;
  shipping_charges?: number;
  supplier_name?: string;
  vendor_id?: number | null;
  product_request_id?: number | null;
  notes?: string;
}

export function DirectPurchaseModal({
  open,
  onClose,
  onSuccess,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  prefill?: DirectBuyPrefill | null;
}) {
  const { toast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    product_id: "",
    product_name: "",
    quantity: "1",
    unit_price: "0",
    gst_rate: "18",
    shipping_charges: "0",
    supplier_name: "",
    vendor_id: "",
    warehouse_id: "",
    storage_location_id: "",
    receive_immediately: true,
    notes: "",
  });

  useEffect(() => {
    if (!open) return;
    Promise.all([
      apiRequest<Product[]>("/api/inventory/products"),
      apiRequest<Vendor[]>("/api/vendors"),
      apiRequest<Warehouse[]>("/api/warehouses"),
    ])
      .then(([pList, vList, wList]) => {
        setProducts(pList);
        setVendors(vList);
        setWarehouses(wList);
        const firstWh = wList[0];
        const firstLoc = firstWh?.locations[0];
        setForm({
          product_id: prefill?.product_id ? String(prefill.product_id) : "",
          product_name: prefill?.product_name || pList[0]?.name || "",
          quantity: String(prefill?.quantity || 1),
          unit_price: String(prefill?.unit_price ?? pList[0]?.standard_cost ?? 0),
          gst_rate: String(prefill?.gst_rate ?? pList[0]?.gst_rate ?? 18),
          shipping_charges: String(prefill?.shipping_charges ?? 0),
          supplier_name: prefill?.supplier_name || vList[0]?.company_name || "",
          vendor_id: prefill?.vendor_id ? String(prefill.vendor_id) : vList[0]?.id ? String(vList[0].id) : "",
          warehouse_id: String(firstWh?.id || ""),
          storage_location_id: String(firstLoc?.id || ""),
          receive_immediately: true,
          notes: prefill?.notes || "Direct stock purchase by Manager",
        });
      })
      .catch((err) => {
        toast("Failed to load stock options", err instanceof Error ? err.message : "Error", "error");
      });
  }, [open, prefill]);

  const selectedWh = warehouses.find((w) => String(w.id) === form.warehouse_id) || warehouses[0];
  const qty = Math.max(0, Number(form.quantity || 0));
  const price = Math.max(0, Number(form.unit_price || 0));
  const gst = Math.max(0, Number(form.gst_rate || 0));
  const ship = Math.max(0, Number(form.shipping_charges || 0));
  const withoutGst = price * qty;
  const afterGst = withoutGst * (1 + gst / 100) + ship;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ po_code: string; status: string; grn_code?: string | null; total_amount: number }>(
        "/api/purchases/direct-buy",
        {
          method: "POST",
          body: JSON.stringify({
            product_id: form.product_id ? Number(form.product_id) : null,
            product_name: form.product_name.trim(),
            quantity: Number(form.quantity),
            unit_price: Number(form.unit_price),
            gst_rate: Number(form.gst_rate),
            shipping_charges: Number(form.shipping_charges),
            supplier_name: form.supplier_name.trim(),
            vendor_id: form.vendor_id ? Number(form.vendor_id) : null,
            warehouse_id: form.warehouse_id ? Number(form.warehouse_id) : null,
            storage_location_id: form.storage_location_id ? Number(form.storage_location_id) : null,
            receive_immediately: form.receive_immediately,
            notes: form.notes.trim() || null,
            product_request_id: prefill?.product_request_id || null,
          }),
        }
      );
      toast(
        res.grn_code ? `Stock Purchased & Added (${res.grn_code})` : `Purchase Order Created (${res.po_code})`,
        `${form.product_name} • ${formatINR(res.total_amount)}`,
        "success"
      );
      onClose();
      onSuccess();
    } catch (err) {
      toast("Stock purchase failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buy New Stock (Direct Purchase Order)"
      subtitle="Order restock or brand-new items directly from a supplier or online store."
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <Label>Existing Catalog Product (or leave blank to buy brand-new SKU)</Label>
          <Select
            value={form.product_id}
            onChange={(e) => {
              const pid = e.target.value;
              const p = products.find((item) => String(item.id) === pid);
              setForm((f) => ({
                ...f,
                product_id: pid,
                product_name: p ? p.name : f.product_name,
                unit_price: p ? String(p.standard_cost || p.selling_price || f.unit_price) : f.unit_price,
                gst_rate: p ? String(p.gst_rate) : f.gst_rate,
              }));
            }}
          >
            <option value="">-- New Product (Auto-registers SKU on receipt) --</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku}) — In Stock: {p.total_available}
              </option>
            ))}
          </Select>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label>Product Name *</Label>
            <Input
              required
              placeholder="e.g., LENOVO Laptop"
              value={form.product_name}
              onChange={(e) => setForm((f) => ({ ...f, product_name: e.target.value }))}
            />
          </div>
          <div>
            <Label>Supplier / Online Store *</Label>
            <Input
              required
              list="direct-buy-vendors"
              placeholder="e.g., Amazon.in / Apex Distributors"
              value={form.supplier_name}
              onChange={(e) => {
                const val = e.target.value;
                const matchedV = vendors.find((v) => v.company_name.toLowerCase() === val.trim().toLowerCase());
                setForm((f) => ({ ...f, supplier_name: val, vendor_id: matchedV ? String(matchedV.id) : "" }));
              }}
            />
            <datalist id="direct-buy-vendors">
              {vendors.map((v) => (
                <option key={v.id} value={v.company_name} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <Label>Qty *</Label>
            <Input
              type="number"
              min={1}
              required
              value={form.quantity}
              onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
            />
          </div>
          <div>
            <Label>Unit Cost (₹) *</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={form.unit_price}
              onChange={(e) => setForm((f) => ({ ...f, unit_price: e.target.value }))}
            />
          </div>
          <div>
            <Label>GST %</Label>
            <Input
              type="number"
              step="0.1"
              min="0"
              value={form.gst_rate}
              onChange={(e) => setForm((f) => ({ ...f, gst_rate: e.target.value }))}
            />
          </div>
          <div>
            <Label>Shipping (₹)</Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.shipping_charges}
              onChange={(e) => setForm((f) => ({ ...f, shipping_charges: e.target.value }))}
            />
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-2.5 text-xs flex flex-wrap justify-between gap-2">
          <span>
            Without GST: <strong>{formatINR(withoutGst)}</strong>
          </span>
          <span className="text-teal-700 dark:text-teal-400">
            After GST Total: <strong>{formatINR(afterGst)}</strong>
          </span>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={form.receive_immediately}
            onChange={(e) => setForm((f) => ({ ...f, receive_immediately: e.target.checked }))}
          />
          Receive into Warehouse Stock immediately (creates GRN & adds stock right away)
        </label>

        {form.receive_immediately && warehouses.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Receiving Warehouse</Label>
              <Select
                value={form.warehouse_id}
                onChange={(e) => {
                  const wh = warehouses.find((w) => String(w.id) === e.target.value);
                  setForm((f) => ({
                    ...f,
                    warehouse_id: e.target.value,
                    storage_location_id: String(wh?.locations[0]?.id || ""),
                  }));
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Rack / Bin</Label>
              <Select
                value={form.storage_location_id}
                onChange={(e) => setForm((f) => ({ ...f, storage_location_id: e.target.value }))}
              >
                {selectedWh?.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.zone} / {l.rack_number} / {l.bin_code}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        <div>
          <Label>Notes</Label>
          <Input
            placeholder="Invoice ref or purchase remarks"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            <ShoppingCart className="h-4 w-4" />
            {submitting
              ? "Processing..."
              : form.receive_immediately
              ? "Buy & Add to Stock"
              : "Create Purchase Order"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
