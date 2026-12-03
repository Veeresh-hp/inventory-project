import React, { useEffect, useState } from "react";
import { CreditCard, FileText, PackageCheck, Plus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatDate, formatINR } from "../lib/utils";
import type { PurchaseOrder, Warehouse } from "../types/erp";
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
import { DirectPurchaseModal } from "../components/shared/DirectPurchaseModal";

export function PurchaseOrdersPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const role = user?.role.name === "boss" ? "boss" : "admin";

  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [buyModalOpen, setBuyModalOpen] = useState(false);

  const [grnTarget, setGrnTarget] = useState<PurchaseOrder | null>(null);
  const [grnForm, setGrnForm] = useState({
    warehouse_id: "",
    storage_location_id: "",
    received_quantity: "0",
    damaged_quantity: "0",
    verification_notes: "",
  });

  const [payTarget, setPayTarget] = useState<PurchaseOrder | null>(null);
  const [payForm, setPayForm] = useState({
    amount: "0",
    payment_method: "bank_transfer",
    transaction_reference: "",
    notes: "",
  });

  const load = async () => {
    const [poList, whList] = await Promise.all([
      apiRequest<PurchaseOrder[]>("/api/purchases/orders"),
      apiRequest<Warehouse[]>("/api/warehouses"),
    ]);
    setOrders(poList);
    setWarehouses(whList);
  };

  useEffect(() => {
    void load();
  }, []);

  const selectedWarehouse = warehouses.find((w) => String(w.id) === grnForm.warehouse_id) || warehouses[0];

  const handleReceiveGoods = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnTarget) return;
    try {
      const res = await apiRequest<{ grn_code: string }>(`/api/purchases/orders/${grnTarget.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          warehouse_id: Number(grnForm.warehouse_id),
          storage_location_id: Number(grnForm.storage_location_id),
          received_quantity: Number(grnForm.received_quantity),
          damaged_quantity: Number(grnForm.damaged_quantity),
          verification_notes: grnForm.verification_notes,
        }),
      });
      toast("Goods Received & Inventory Updated", res.grn_code, "success");
      setGrnTarget(null);
      await load();
    } catch (err) {
      toast("GRN failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      const res = await apiRequest<{ payment_code: string }>(`/api/purchases/orders/${payTarget.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(payForm.amount),
          payment_method: payForm.payment_method,
          transaction_reference: payForm.transaction_reference,
          notes: payForm.notes,
        }),
      });
      toast("Payment recorded", res.payment_code, "success");
      setPayTarget(null);
      await load();
    } catch (err) {
      toast("Payment failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Purchase Orders, Goods Receipts (GRN) & Payments</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Buy new stocks directly or receive approved Boss POs — inventory updates once verified.
          </p>
        </div>
        {role === "admin" && (
          <Button onClick={() => setBuyModalOpen(true)}>
            <Plus className="h-4 w-4" /> Buy New Stock
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">PO Code</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Ordered / Recv</th>
                <th className="px-4 py-3 text-right">Without GST</th>
                <th className="px-4 py-3 text-right">GST</th>
                <th className="px-4 py-3 text-right">After GST Total</th>
                <th className="px-4 py-3">Expected</th>
                <th className="px-4 py-3">PO Status</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.map((po) => (
                <tr key={po.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-600">{po.po_code}</td>
                  <td className="px-4 py-3 font-medium">{po.supplier_name}</td>
                  <td className="px-4 py-3">{po.product_name}</td>
                  <td className="px-4 py-3 text-right">
                    {po.ordered_quantity} / <strong>{po.received_quantity}</strong>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">{formatINR(po.unit_price * po.ordered_quantity)}</td>
                  <td className="px-4 py-3 text-right text-xs text-slate-500">{formatINR(po.gst_amount)}</td>
                  <td className="px-4 py-3 text-right font-bold text-teal-600">{formatINR(po.total_amount)}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDate(po.expected_delivery_date)}</td>
                  <td className="px-4 py-3"><StatusBadge status={po.status} /></td>
                  <td className="px-4 py-3"><StatusBadge status={po.payment_status} /></td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadAuthenticatedFile(`/api/purchases/orders/${po.id}/po-pdf`, `${po.po_code}.pdf`)}
                      >
                        <FileText className="h-3.5 w-3.5" /> PO PDF
                      </Button>
                      {role !== "boss" && po.status !== "received" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const wh = warehouses[0];
                            setGrnTarget(po);
                            setGrnForm({
                              warehouse_id: String(wh?.id || ""),
                              storage_location_id: String(wh?.locations[0]?.id || ""),
                              received_quantity: String(Math.max(0, po.ordered_quantity - po.received_quantity)),
                              damaged_quantity: "0",
                              verification_notes: "Physical count & quality verified",
                            });
                          }}
                        >
                          <PackageCheck className="h-3.5 w-3.5" /> Receive & Verify
                        </Button>
                      )}
                      {role === "admin" && po.payment_status !== "paid" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPayTarget(po);
                            setPayForm({
                              amount: String(po.total_amount),
                              payment_method: "bank_transfer",
                              transaction_reference: "",
                              notes: "",
                            });
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Record Payment
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Goods Receipt Modal */}
      <Modal
        open={Boolean(grnTarget)}
        onClose={() => setGrnTarget(null)}
        title={`Verify & Receive Goods (${grnTarget?.po_code})`}
      >
        <form onSubmit={handleReceiveGoods} className="space-y-3">
          <div>
            <Label>Target Warehouse *</Label>
            <Select
              value={grnForm.warehouse_id}
              onChange={(e) => {
                const wh = warehouses.find((w) => String(w.id) === e.target.value);
                setGrnForm((f) => ({
                  ...f,
                  warehouse_id: e.target.value,
                  storage_location_id: String(wh?.locations[0]?.id || ""),
                }));
              }}
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Rack / Storage Location *</Label>
            <Select
              value={grnForm.storage_location_id}
              onChange={(e) => setGrnForm((f) => ({ ...f, storage_location_id: e.target.value }))}
            >
              {selectedWarehouse?.locations.map((l) => (
                <option key={l.id} value={l.id}>{l.zone} / {l.rack_number} / {l.bin_code}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Accepted Quantity *</Label>
              <Input
                type="number"
                min={0}
                required
                value={grnForm.received_quantity}
                onChange={(e) => setGrnForm((f) => ({ ...f, received_quantity: e.target.value }))}
              />
            </div>
            <div>
              <Label>Damaged Quantity</Label>
              <Input
                type="number"
                min={0}
                value={grnForm.damaged_quantity}
                onChange={(e) => setGrnForm((f) => ({ ...f, damaged_quantity: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Verification Notes</Label>
            <Input
              value={grnForm.verification_notes}
              onChange={(e) => setGrnForm((f) => ({ ...f, verification_notes: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGrnTarget(null)}>Cancel</Button>
            <Button type="submit" variant="success">Verify & Update Inventory</Button>
          </div>
        </form>
      </Modal>

      {/* Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record Authorized Payment (${payTarget?.po_code})`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Amount (INR) *</Label>
              <Input
                type="number"
                step="0.01"
                required
                value={payForm.amount}
                onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
              />
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select
                value={payForm.payment_method}
                onChange={(e) => setPayForm((f) => ({ ...f, payment_method: e.target.value }))}
              >
                <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                <option value="upi">Corporate UPI</option>
                <option value="cheque">Cheque</option>
                <option value="corporate_card">Corporate Card</option>
              </Select>
            </div>
          </div>
          <div>
            <Label>Transaction Reference / UTR *</Label>
            <Input
              required
              placeholder="e.g., UTR202612029981"
              value={payForm.transaction_reference}
              onChange={(e) => setPayForm((f) => ({ ...f, transaction_reference: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button type="submit">Save Payment Record</Button>
          </div>
        </form>
      </Modal>

      <DirectPurchaseModal
        open={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        onSuccess={() => void load()}
      />
    </div>
  );
}
