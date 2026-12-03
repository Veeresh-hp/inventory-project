import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, FileText, PackageCheck, Plus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatDateTime } from "../lib/utils";
import type { Customer, Product, StockTransaction, Vendor, Warehouse } from "../types/erp";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Modal, Select } from "../components/ui/primitives";

type TabType = "inward" | "outward" | "all";

export function StockMovementsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isManager = user?.role.name === "admin";

  const [tab, setTab] = useState<TabType>("inward");
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [modalMode, setModalMode] = useState<"inward" | "outward" | null>(null);

  const [form, setForm] = useState({
    product_id: "",
    storage_location_id: "",
    quantity: "1",
    counterparty_name: "",
    reference_code: "",
    reason: "",
  });

  const allLocations = warehouses.flatMap((w) =>
    w.locations.map((l) => ({
      id: l.id,
      label: `${w.name} • ${l.zone}-${l.rack_number}-${l.bin_code}`,
    }))
  );

  const load = async (activeTab: TabType = tab) => {
    try {
      const qs = activeTab === "all" ? "?limit=100" : `?transaction_type=${activeTab}&limit=100`;
      const [txList, prodList, whList, vendList, custList] = await Promise.all([
        apiRequest<StockTransaction[]>(`/api/inventory/transactions${qs}`),
        apiRequest<Product[]>("/api/inventory/products"),
        apiRequest<Warehouse[]>("/api/warehouses"),
        apiRequest<Vendor[]>("/api/vendors"),
        apiRequest<Customer[]>("/api/customers"),
      ]);
      setTransactions(txList);
      setProducts(prodList);
      setWarehouses(whList);
      setVendors(vendList);
      setCustomers(custList);
    } catch (err) {
      toast("Failed to load stock movements", err instanceof Error ? err.message : "Error", "error");
    }
  };

  useEffect(() => {
    load(tab);
  }, [tab]);

  const openModal = (mode: "inward" | "outward") => {
    const firstProd = products[0];
    const firstLoc = firstProd?.locations[0]?.storage_location_id || allLocations[0]?.id || "";
    setForm({
      product_id: firstProd ? String(firstProd.id) : "",
      storage_location_id: firstLoc ? String(firstLoc) : "",
      quantity: "1",
      counterparty_name: mode === "inward" ? vendors[0]?.company_name || "" : customers[0]?.name || "",
      reference_code: "",
      reason: mode === "inward" ? "Stock inward receipt" : "Warehouse dispatch outward",
    });
    setModalMode(mode);
  };

  const selectedProduct = products.find((p) => String(p.id) === form.product_id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode) return;
    try {
      await apiRequest("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          product_id: Number(form.product_id),
          storage_location_id: Number(form.storage_location_id),
          transaction_type: modalMode === "inward" ? "received" : "issued",
          quantity: Number(form.quantity),
          counterparty_name: form.counterparty_name || null,
          recipient_name: modalMode === "outward" ? form.counterparty_name || null : null,
          reference_code: form.reference_code.trim() || null,
          reason: form.reason.trim() || (modalMode === "inward" ? "Stock Inward" : "Stock Outward"),
        }),
      });
      toast(
        modalMode === "inward" ? "Stock Inward recorded" : "Stock Outward dispatched",
        `${selectedProduct?.name || "Item"} (${form.quantity} units)`,
        "success"
      );
      setModalMode(null);
      await load(tab);
    } catch (err) {
      toast("Transaction rejected", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PackageCheck className="h-6 w-6 text-teal-600" /> Stock Inward & Outward
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Log incoming supplier receipts and customer dispatches with duplicate-reference protection and negative-stock guards.
          </p>
        </div>
        {isManager && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openModal("inward")}>
              <ArrowDownToLine className="h-4 w-4" /> Record Stock Inward
            </Button>
            <Button variant="outline" onClick={() => openModal("outward")}>
              <ArrowUpFromLine className="h-4 w-4" /> Record Stock Outward
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={tab === "inward" ? "primary" : "outline"} onClick={() => setTab("inward")}>
          <ArrowDownToLine className="h-3.5 w-3.5" /> Stock Inward
        </Button>
        <Button size="sm" variant={tab === "outward" ? "primary" : "outline"} onClick={() => setTab("outward")}>
          <ArrowUpFromLine className="h-3.5 w-3.5" /> Stock Outward
        </Button>
        <Button size="sm" variant={tab === "all" ? "primary" : "outline"} onClick={() => setTab("all")}>
          All Transactions
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="capitalize">
            {tab === "all" ? "All Stock Movements" : `Stock ${tab} Ledger`} ({transactions.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Txn Code</th>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Supplier / Customer</th>
                <th className="px-4 py-3">Invoice / Ref #</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3 text-right">Challan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-400">
                    No {tab === "all" ? "" : tab} records found.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono font-semibold">{t.transaction_code}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(t.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">
                      {t.product_name}
                      <div className="text-[11px] font-mono text-slate-400">{t.sku}</div>
                    </td>
                    <td className="px-4 py-2.5 capitalize font-semibold">{t.transaction_type}</td>
                    <td className="px-4 py-2.5">{t.counterparty_name || t.recipient_name || "—"}</td>
                    <td className="px-4 py-2.5 font-mono">{t.reference_code || "—"}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{t.quantity}</td>
                    <td className="px-4 py-2.5 text-right">{t.balance_after}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {t.warehouse_name} ({t.location})
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {t.transaction_type === "issued" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/inventory/transactions/${t.id}/challan-pdf`,
                              `DC-${t.transaction_code}.pdf`
                            )
                          }
                        >
                          <FileText className="h-3 w-3" /> PDF
                        </Button>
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
        open={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        title={modalMode === "inward" ? "Record Stock Inward (Receipt)" : "Record Stock Outward (Dispatch)"}
        subtitle={
          modalMode === "inward"
            ? "Automatically increases warehouse stock. Duplicate invoice/reference numbers are blocked."
            : "Automatically decreases warehouse stock. Prevents dispatching above available quantity."
        }
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <Label>Product *</Label>
            <Select
              value={form.product_id}
              onChange={(e) => {
                const p = products.find((item) => String(item.id) === e.target.value);
                setForm((f) => ({
                  ...f,
                  product_id: e.target.value,
                  storage_location_id: String(p?.locations[0]?.storage_location_id || f.storage_location_id),
                }));
              }}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku}) — Available: {p.total_available}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Warehouse / Rack Bin *</Label>
            <Select
              value={form.storage_location_id}
              onChange={(e) => setForm((f) => ({ ...f, storage_location_id: e.target.value }))}
            >
              {allLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quantity *</Label>
              <Input
                type="number"
                min={1}
                max={modalMode === "outward" && selectedProduct ? Math.max(1, selectedProduct.total_available) : undefined}
                required
                value={form.quantity}
                onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
              />
              {modalMode === "outward" && selectedProduct && (
                <p className="text-[11px] text-slate-400 mt-1">Max available: {selectedProduct.total_available}</p>
              )}
            </div>
            <div>
              <Label>{modalMode === "inward" ? "Invoice / GRN Ref #" : "Dispatch / Order Ref #"}</Label>
              <Input
                placeholder={modalMode === "inward" ? "e.g., SUP-INV-2026-01" : "e.g., DSP-2026-09"}
                value={form.reference_code}
                onChange={(e) => setForm((f) => ({ ...f, reference_code: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>{modalMode === "inward" ? "Supplier Name" : "Customer / Recipient Name"}</Label>
            <Input
              list="counterparty-suggestions"
              placeholder={modalMode === "inward" ? "Enter or pick supplier" : "Enter or pick customer"}
              value={form.counterparty_name}
              onChange={(e) => setForm((f) => ({ ...f, counterparty_name: e.target.value }))}
            />
            <datalist id="counterparty-suggestions">
              {modalMode === "inward"
                ? vendors.map((v) => <option key={v.id} value={v.company_name} />)
                : customers.map((c) => <option key={c.id} value={c.name} />)}
            </datalist>
          </div>
          <div>
            <Label>Remarks *</Label>
            <Input
              required
              placeholder="Reason or batch notes"
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalMode(null)}>
              Cancel
            </Button>
            <Button type="submit">
              <Plus className="h-4 w-4" /> Save {modalMode === "inward" ? "Inward" : "Outward"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
