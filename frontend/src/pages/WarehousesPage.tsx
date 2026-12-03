import React, { useEffect, useState } from "react";
import { Building2, MapPin, Plus, QrCode } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatINR } from "../lib/utils";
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
} from "../components/ui/primitives";

interface WarehouseBreakdown {
  id: number;
  code: string;
  name: string;
  warehouse_type: string;
  city?: string | null;
  address?: string | null;
  location_count: number;
  sku_count: number;
  locations?: Array<{ id: number; zone: string; rack_number: string; bin_code: string }>;
  total_available: number;
  total_reserved: number;
  total_damaged: number;
  estimated_value: number;
  items: Array<{
    inventory_id: number;
    sku: string;
    product_name: string;
    zone: string;
    rack_number: string;
    bin_code: string;
    available_qty: number;
    reserved_qty: number;
    damaged_qty: number;
  }>;
}

export function WarehousesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role.name === "admin";

  const [warehouses, setWarehouses] = useState<WarehouseBreakdown[]>([]);
  const [whOpen, setWhOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [whForm, setWhForm] = useState({ code: "", name: "", warehouse_type: "godown", city: "", address: "" });
  const [locForm, setLocForm] = useState({ warehouse_id: "", zone: "", rack_number: "", bin_code: "", description: "" });

  const load = async () => {
    const data = await apiRequest<WarehouseBreakdown[]>("/api/warehouses/stock-breakdown");
    setWarehouses(data);
    if (data.length > 0 && !locForm.warehouse_id) {
      setLocForm((f) => ({ ...f, warehouse_id: String(data[0].id) }));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const createWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/warehouses", { method: "POST", body: JSON.stringify(whForm) });
      toast("Warehouse created", whForm.name, "success");
      setWhOpen(false);
      await load();
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const createLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/warehouses/locations", {
        method: "POST",
        body: JSON.stringify({ ...locForm, warehouse_id: Number(locForm.warehouse_id) }),
      });
      toast("Storage location added", `${locForm.zone} / ${locForm.rack_number}`, "success");
      setLocOpen(false);
      await load();
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Warehouses, Godowns & Storage Racks</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Multi-location storage hierarchy across stockrooms, godowns, and bulk annexes
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setLocOpen(true)}>
            <MapPin className="h-4 w-4" /> Add Rack / Bin
          </Button>
          {isAdmin && (
            <Button onClick={() => setWhOpen(true)}>
              <Plus className="h-4 w-4" /> Add Warehouse
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {warehouses.map((wh) => (
          <Card key={wh.id}>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle>{wh.name}</CardTitle>
                    <Badge tone="info">{wh.code}</Badge>
                    <Badge tone="neutral">{wh.warehouse_type.replace("_", " ")}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{wh.address} {wh.city ? `• ${wh.city}` : ""}</p>
                </div>
              </div>
              <div className="flex gap-5 text-xs">
                <div>
                  <span className="text-slate-500">Available</span>
                  <div className="text-sm font-bold text-emerald-600">{wh.total_available}</div>
                </div>
                <div>
                  <span className="text-slate-500">Reserved</span>
                  <div className="text-sm font-bold">{wh.total_reserved}</div>
                </div>
                <div>
                  <span className="text-slate-500">Damaged</span>
                  <div className="text-sm font-bold text-rose-600">{wh.total_damaged}</div>
                </div>
                <div>
                  <span className="text-slate-500">Est. Value</span>
                  <div className="text-sm font-bold">{formatINR(wh.estimated_value)}</div>
                </div>
              </div>
            </CardHeader>
            {wh.locations && wh.locations.length > 0 && (
              <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 bg-slate-50/60 dark:bg-slate-900/40">
                <span className="text-[11px] font-semibold text-slate-500">Rack QR Labels:</span>
                {wh.locations.map((loc) => (
                  <Button
                    key={loc.id}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadAuthenticatedFile(
                        `/api/warehouses/locations/${loc.id}/label-pdf`,
                        `${loc.rack_number}_${loc.bin_code}_qr.pdf`
                      )
                    }
                  >
                    <QrCode className="h-3.5 w-3.5" /> {loc.zone} / {loc.rack_number} / {loc.bin_code}
                  </Button>
                ))}
              </div>
            )}
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">SKU</th>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5">Zone / Rack / Bin</th>
                    <th className="px-4 py-2.5 text-right">Available</th>
                    <th className="px-4 py-2.5 text-right">Reserved</th>
                    <th className="px-4 py-2.5 text-right">Damaged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {wh.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-4 text-center text-slate-400">
                        No stock items stored in this facility yet.
                      </td>
                    </tr>
                  ) : (
                    wh.items.map((it) => (
                      <tr key={it.inventory_id}>
                        <td className="px-4 py-2.5 font-mono">{it.sku}</td>
                        <td className="px-4 py-2.5 font-medium">{it.product_name}</td>
                        <td className="px-4 py-2.5 font-mono">
                          {it.zone} / {it.rack_number} / {it.bin_code}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-600">{it.available_qty}</td>
                        <td className="px-4 py-2.5 text-right">{it.reserved_qty}</td>
                        <td className="px-4 py-2.5 text-right text-rose-600">{it.damaged_qty}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ))}
      </div>

      <Modal open={whOpen} onClose={() => setWhOpen(false)} title="Add Warehouse / Godown">
        <form onSubmit={createWarehouse} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Code *</Label>
              <Input required placeholder="WH-SOUTH" value={whForm.code} onChange={(e) => setWhForm((f) => ({ ...f, code: e.target.value }))} />
            </div>
            <div>
              <Label>Facility Type</Label>
              <Select value={whForm.warehouse_type} onChange={(e) => setWhForm((f) => ({ ...f, warehouse_type: e.target.value }))}>
                <option value="warehouse">Warehouse</option>
                <option value="godown">Godown</option>
                <option value="stockroom">Stockroom</option>
                <option value="bulk_storage">Bulk Storage</option>
              </Select>
            </div>
          </div>
          <div>
            <Label>Facility Name *</Label>
            <Input required value={whForm.name} onChange={(e) => setWhForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>City</Label>
              <Input value={whForm.city} onChange={(e) => setWhForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
            <div>
              <Label>Address</Label>
              <Input value={whForm.address} onChange={(e) => setWhForm((f) => ({ ...f, address: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWhOpen(false)}>Cancel</Button>
            <Button type="submit">Create Facility</Button>
          </div>
        </form>
      </Modal>

      <Modal open={locOpen} onClose={() => setLocOpen(false)} title="Add Storage Rack / Bin">
        <form onSubmit={createLocation} className="space-y-3">
          <div>
            <Label>Warehouse *</Label>
            <Select value={locForm.warehouse_id} onChange={(e) => setLocForm((f) => ({ ...f, warehouse_id: e.target.value }))}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Zone *</Label>
              <Input required placeholder="Zone-C" value={locForm.zone} onChange={(e) => setLocForm((f) => ({ ...f, zone: e.target.value }))} />
            </div>
            <div>
              <Label>Rack Number *</Label>
              <Input required placeholder="Rack-09" value={locForm.rack_number} onChange={(e) => setLocForm((f) => ({ ...f, rack_number: e.target.value }))} />
            </div>
            <div>
              <Label>Bin Code *</Label>
              <Input required placeholder="Bin-04" value={locForm.bin_code} onChange={(e) => setLocForm((f) => ({ ...f, bin_code: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setLocOpen(false)}>Cancel</Button>
            <Button type="submit">Add Location</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
