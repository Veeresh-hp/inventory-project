import React, { useEffect, useState } from "react";
import { ArrowDownUp, Crown, Edit3, FileText, FolderPlus, Plus, QrCode, Search, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatDateTime, formatINR, withGst } from "../lib/utils";
import type { Category, Product, StockTransaction, Warehouse } from "../types/erp";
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
import { ConfirmDialog } from "../components/shared/ConfirmDialog";

const GUIDANCE_BADGE: Record<string, { label: string; tone: "warning" | "success" | "danger" }> = {
  pending_guidance: { label: "Needs Boss Guidance", tone: "warning" },
  approved_by_boss: { label: "Boss Approved", tone: "success" },
  changes_requested: { label: "Revision Requested", tone: "danger" },
};

export function InventoryPage({ initialStatusFilter = "" }: { initialStatusFilter?: string }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const isManager = user?.role.name === "admin";
  const isBoss = user?.role.name === "boss";
  const isUser = user?.role.name === "pending";

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [activeSubTab, setActiveSubTab] = useState<"catalog" | "transactions" | "categories">("catalog");

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catForm, setCatForm] = useState({ name: "", description: "" });
  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  // Add / Edit Product Modal
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState({
    sku: "",
    name: "",
    brand: "",
    category_id: "",
    image_url: "",
    product_purpose: "for_sale",
    unit_of_measure: "pcs",
    standard_cost: "0",
    selling_price: "0",
    gst_rate: "18",
    min_stock_level: "10",
    reorder_quantity: "20",
    initial_stock_qty: "0",
    description: "",
  });

  // Boss Guidance Modal
  const [guidanceTarget, setGuidanceTarget] = useState<Product | null>(null);
  const [guidanceForm, setGuidanceForm] = useState({
    guidance_status: "approved_by_boss",
    suggested_selling_price: "",
    boss_guidance: "",
  });

  // Stock Movement Modal
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveForm, setMoveForm] = useState({
    product_id: "",
    storage_location_id: "",
    transaction_type: "received",
    quantity: "1",
    recipient_name: "",
    reason: "",
  });

  const [deactivateTarget, setDeactivateTarget] = useState<Product | null>(null);

  const loadData = async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (catFilter) params.set("category_id", catFilter);
    if (statusFilter) params.set("stock_status", statusFilter);

    const [prods, cats, whs, txs] = await Promise.all([
      apiRequest<Product[]>(`/api/inventory/products?${params.toString()}`),
      apiRequest<Category[]>("/api/inventory/categories"),
      isUser ? Promise.resolve<Warehouse[]>([]) : apiRequest<Warehouse[]>("/api/warehouses"),
      isUser ? Promise.resolve<StockTransaction[]>([]) : apiRequest<StockTransaction[]>("/api/inventory/transactions?limit=80"),
    ]);
    setProducts(prods);
    setCategories(cats);
    setWarehouses(whs);
    setTransactions(txs);
  };

  useEffect(() => {
    void loadData();
  }, [search, catFilter, statusFilter]);

  const allLocations = warehouses.flatMap((w) =>
    w.locations.map((l) => ({
      id: l.id,
      label: `${w.name} — ${l.zone} / ${l.rack_number} / ${l.bin_code}`,
    }))
  );

  const openCreateProduct = () => {
    setEditingProd(null);
    setProdForm({
      sku: "",
      name: "",
      brand: "",
      category_id: String(categories[0]?.id || ""),
      image_url: "",
      product_purpose: "for_sale",
      unit_of_measure: "pcs",
      standard_cost: "0",
      selling_price: "0",
      gst_rate: "18",
      min_stock_level: "10",
      reorder_quantity: "20",
      initial_stock_qty: "0",
      description: "",
    });
    setProdModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProd(p);
    setProdForm({
      sku: p.sku,
      name: p.name,
      brand: p.brand || "",
      category_id: String(p.category_id),
      image_url: p.image_url || "",
      product_purpose: p.product_purpose || "for_sale",
      unit_of_measure: p.unit_of_measure,
      standard_cost: String(p.standard_cost),
      selling_price: String(p.selling_price),
      gst_rate: String(p.gst_rate),
      min_stock_level: String(p.min_stock_level),
      reorder_quantity: String(p.reorder_quantity),
      initial_stock_qty: "0",
      description: p.description || "",
    });
    setProdModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingProd) {
        await apiRequest(`/api/inventory/products/${editingProd.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: prodForm.name,
            brand: prodForm.brand || null,
            category_id: Number(prodForm.category_id),
            image_url: prodForm.image_url.trim() || null,
            product_purpose: prodForm.product_purpose,
            unit_of_measure: prodForm.unit_of_measure,
            standard_cost: Number(prodForm.standard_cost),
            selling_price: Number(prodForm.selling_price),
            gst_rate: Number(prodForm.gst_rate),
            min_stock_level: Number(prodForm.min_stock_level),
            reorder_quantity: Number(prodForm.reorder_quantity),
            description: prodForm.description || null,
          }),
        });
        toast("Product updated", prodForm.name, "success");
      } else {
        await apiRequest("/api/inventory/products", {
          method: "POST",
          body: JSON.stringify({
            sku: prodForm.sku,
            name: prodForm.name,
            brand: prodForm.brand || null,
            category_id: Number(prodForm.category_id),
            image_url: prodForm.image_url.trim() || null,
            product_purpose: prodForm.product_purpose,
            unit_of_measure: prodForm.unit_of_measure,
            standard_cost: Number(prodForm.standard_cost),
            selling_price: Number(prodForm.selling_price),
            gst_rate: Number(prodForm.gst_rate),
            min_stock_level: Number(prodForm.min_stock_level),
            reorder_quantity: Number(prodForm.reorder_quantity),
            initial_stock_qty: Number(prodForm.initial_stock_qty),
            storage_location_id: allLocations[0]?.id || null,
            description: prodForm.description || null,
          }),
        });
        toast("Product added & sent to Boss for guidance", prodForm.name, "success");
      }
      setProdModalOpen(false);
      await loadData();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSaveGuidance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guidanceTarget) return;
    try {
      await apiRequest(`/api/inventory/products/${guidanceTarget.id}/guidance`, {
        method: "POST",
        body: JSON.stringify({
          guidance_status: guidanceForm.guidance_status,
          boss_guidance: guidanceForm.boss_guidance,
          suggested_selling_price: guidanceForm.suggested_selling_price
            ? Number(guidanceForm.suggested_selling_price)
            : null,
        }),
      });
      toast("Boss guidance saved", guidanceTarget.name, "success");
      setGuidanceTarget(null);
      await loadData();
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleStockMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ transaction_code: string; balance_after: number }>("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          product_id: Number(moveForm.product_id),
          storage_location_id: Number(moveForm.storage_location_id),
          transaction_type: moveForm.transaction_type,
          quantity: Number(moveForm.quantity),
          recipient_name: moveForm.recipient_name || null,
          reason: moveForm.reason,
        }),
      });
      toast("Stock updated", `${res.transaction_code} • Balance: ${res.balance_after}`, "success");
      setMoveModalOpen(false);
      await loadData();
    } catch (err) {
      toast("Movement rejected", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await apiRequest(`/api/inventory/products/${deactivateTarget.id}`, { method: "DELETE" });
      toast("Product removed", deactivateTarget.name, "info");
      setDeactivateTarget(null);
      await loadData();
    } catch (err) {
      toast("Action failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const openCreateCat = () => {
    setEditingCat(null);
    setCatForm({ name: "", description: "" });
    setCatModalOpen(true);
  };

  const openEditCat = (c: Category) => {
    setEditingCat(c);
    setCatForm({ name: c.name, description: c.description || "" });
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCat) {
        await apiRequest(`/api/inventory/categories/${editingCat.id}`, {
          method: "PATCH",
          body: JSON.stringify(catForm),
        });
        toast("Category updated", catForm.name, "success");
      } else {
        await apiRequest("/api/inventory/categories", {
          method: "POST",
          body: JSON.stringify(catForm),
        });
        toast("Category created", catForm.name, "success");
      }
      setCatModalOpen(false);
      await loadData();
    } catch (err) {
      toast("Category save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const confirmDeleteCat = async () => {
    if (!deleteCatTarget) return;
    try {
      await apiRequest(`/api/inventory/categories/${deleteCatTarget.id}`, { method: "DELETE" });
      toast("Category deleted", deleteCatTarget.name, "success");
      setDeleteCatTarget(null);
      await loadData();
    } catch (err) {
      toast("Cannot delete category", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isUser ? "Products Catalog" : "Products for Sale & Warehouse Stock"}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isBoss
              ? "Review products added by Manager, approve selling prices, and share guidance."
              : isUser
              ? "Browse available products, check stock, and compare Without GST / After GST pricing."
              : "Add products to sell or stock, track warehouse counts, and receive Boss pricing guidance."}
          </p>
        </div>
        {isManager && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setMoveForm({
                  product_id: String(products[0]?.id || ""),
                  storage_location_id: String(allLocations[0]?.id || ""),
                  transaction_type: "received",
                  quantity: "1",
                  recipient_name: "",
                  reason: "",
                });
                setMoveModalOpen(true);
              }}
            >
              <ArrowDownUp className="h-4 w-4" /> Update Stock
            </Button>
            <Button onClick={openCreateProduct}>
              <Plus className="h-4 w-4" /> Add Product (Sell / Stock)
            </Button>
          </div>
        )}
      </div>

      {/* Filter & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={activeSubTab === "catalog" ? "primary" : "outline"}
            onClick={() => setActiveSubTab("catalog")}
          >
            Products ({products.length})
          </Button>
          {!isUser && (
            <>
              <Button
                size="sm"
                variant={activeSubTab === "categories" ? "primary" : "outline"}
                onClick={() => setActiveSubTab("categories")}
              >
                Categories ({categories.length})
              </Button>
              <Button
                size="sm"
                variant={activeSubTab === "transactions" ? "primary" : "outline"}
                onClick={() => setActiveSubTab("transactions")}
              >
                Stock History ({transactions.length})
              </Button>
            </>
          )}
        </div>

        {activeSubTab === "catalog" && (
          <div className="flex flex-wrap gap-2">
            <div className="relative w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search SKU or product..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="w-44">
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-40">
              <option value="">All Stock</option>
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </Select>
          </div>
        )}
      </div>

      {activeSubTab === "catalog" ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {products.map((p) => {
            const gBadge = GUIDANCE_BADGE[p.guidance_status] || GUIDANCE_BADGE.pending_guidance;
            const margin =
              p.selling_price > 0 && p.standard_cost > 0
                ? (((p.selling_price - p.standard_cost) / p.selling_price) * 100).toFixed(1)
                : null;
            return (
              <Card key={p.id} className="flex flex-col justify-between">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      {p.image_url && (
                        <img
                          src={p.image_url}
                          alt={p.name}
                          className="h-12 w-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs text-slate-400">{p.sku}</span>
                          {!isUser && <Badge tone={gBadge.tone}>{gBadge.label}</Badge>}
                        </div>
                        <h3 className="text-base font-bold mt-1">{p.name}</h3>
                        <p className="text-xs text-slate-500">
                          {p.brand || "Generic"} • {p.category_name} •{" "}
                          <span className="capitalize">{p.product_purpose.replace("_", " ")}</span>
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={p.stock_status} />
                  </div>

                  {isUser ? (
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
                      <div>
                        <div className="text-slate-400">Price (Without GST)</div>
                        <div className="font-bold">{formatINR(p.selling_price)}</div>
                        <div className="text-[10px] text-teal-600/90 dark:text-teal-400/90">
                          After {p.gst_rate}% GST: {formatINR(withGst(p.selling_price, p.gst_rate))}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Available</div>
                        <div className="font-bold">
                          {p.total_available} {p.unit_of_measure}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
                      <div>
                        <div className="text-slate-400">Cost (Excl. GST)</div>
                        <div className="font-bold">{formatINR(p.standard_cost)}</div>
                        <div className="text-[10px] text-slate-400">
                          After {p.gst_rate}% GST: {formatINR(withGst(p.standard_cost, p.gst_rate))}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Sell (Excl. GST)</div>
                        <div className="font-bold text-teal-700 dark:text-teal-400">{formatINR(p.selling_price)}</div>
                        <div className="text-[10px] text-teal-600/80 dark:text-teal-400/80">
                          After {p.gst_rate}% GST: {formatINR(withGst(p.selling_price, p.gst_rate))}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">In Stock</div>
                        <div className="font-bold">
                          {p.total_available} {p.unit_of_measure}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Stock Val: {formatINR(withGst(p.standard_cost, p.gst_rate) * p.total_available)}
                        </div>
                      </div>
                    </div>
                  )}

                  {!isUser && margin && (
                    <div className="text-xs text-emerald-600 font-medium">
                      Estimated Gross Margin: {margin}% ({formatINR(p.selling_price - p.standard_cost)}/unit)
                    </div>
                  )}

                  {!isUser && (p.boss_guidance ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-3 text-xs">
                      <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                        <Crown className="h-3.5 w-3.5" /> Boss Guidance
                      </div>
                      <p className="text-slate-700 dark:text-slate-200 mt-1">{p.boss_guidance}</p>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-2.5 text-xs text-slate-400">
                      Awaiting Boss pricing & stock guidance.
                    </div>
                  ))}
                </CardContent>

                {!isUser && (
                <div className="px-5 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  {isBoss ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setGuidanceTarget(p);
                        setGuidanceForm({
                          guidance_status: p.guidance_status === "pending_guidance" ? "approved_by_boss" : p.guidance_status,
                          suggested_selling_price: String(p.selling_price || ""),
                          boss_guidance: p.boss_guidance || "",
                        });
                      }}
                    >
                      <Crown className="h-3.5 w-3.5" /> Give Boss Guidance
                    </Button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Auto-reorder &le; {p.min_stock_level} (+{p.reorder_quantity})
                    </span>
                  )}

                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadAuthenticatedFile(`/api/inventory/products/${p.id}/label-pdf`, `${p.sku}_label.pdf`)
                      }
                    >
                      <QrCode className="h-3.5 w-3.5" /> Label PDF
                    </Button>
                    {isManager && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => openEditProduct(p)}>
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeactivateTarget(p)}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                )}
              </Card>
            );
          })}
        </div>
      ) : activeSubTab === "categories" ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Product Categories ({categories.length})</CardTitle>
            {(isManager || isBoss) && (
              <Button size="sm" onClick={openCreateCat}>
                <FolderPlus className="h-4 w-4" /> Add Category
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Category Name</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {categories.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold">{c.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{c.description || "—"}</td>
                    <td className="px-4 py-3 text-right">
                      {(isManager || isBoss) && (
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openEditCat(c)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setDeleteCatTarget(c)}>
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Stock Movement Audit History</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Challan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-mono">{t.transaction_code}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(t.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{t.product_name}</td>
                    <td className="px-4 py-2.5 capitalize font-semibold">{t.transaction_type}</td>
                    <td className="px-4 py-2.5 text-right font-bold">{t.quantity}</td>
                    <td className="px-4 py-2.5 text-right">{t.balance_after}</td>
                    <td className="px-4 py-2.5">{t.performed_by}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{t.reason}</td>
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
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        open={prodModalOpen}
        onClose={() => setProdModalOpen(false)}
        title={editingProd ? `Edit Product: ${editingProd.sku}` : "Add New Product (For Sale / Stock)"}
        subtitle="New products notify the Boss automatically so you can get pricing & stock guidance."
      >
        <form onSubmit={handleSaveProduct} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>SKU *</Label>
              <Input
                required
                disabled={Boolean(editingProd)}
                placeholder="e.g., RETL-002"
                value={prodForm.sku}
                onChange={(e) => setProdForm((f) => ({ ...f, sku: e.target.value }))}
              />
            </div>
            <div>
              <Label>Category *</Label>
              <Select value={prodForm.category_id} onChange={(e) => setProdForm((f) => ({ ...f, category_id: e.target.value }))}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label>Product Name *</Label>
            <Input
              required
              placeholder="e.g., HP Wired Keyboard"
              value={prodForm.name}
              onChange={(e) => setProdForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Cost Without GST (₹)</Label>
              <Input type="number" step="0.01" value={prodForm.standard_cost} onChange={(e) => setProdForm((f) => ({ ...f, standard_cost: e.target.value }))} />
              <div className="text-[10px] text-slate-400 mt-1">
                After GST: {formatINR(withGst(prodForm.standard_cost, prodForm.gst_rate))}
              </div>
            </div>
            <div>
              <Label>Sell Without GST (₹)</Label>
              <Input type="number" step="0.01" value={prodForm.selling_price} onChange={(e) => setProdForm((f) => ({ ...f, selling_price: e.target.value }))} />
              <div className="text-[10px] text-teal-600 mt-1">
                After GST: {formatINR(withGst(prodForm.selling_price, prodForm.gst_rate))}
              </div>
            </div>
            <div>
              <Label>GST %</Label>
              <Input type="number" step="0.1" value={prodForm.gst_rate} onChange={(e) => setProdForm((f) => ({ ...f, gst_rate: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Min Stock (Auto-Reorder)</Label>
              <Input type="number" min={0} value={prodForm.min_stock_level} onChange={(e) => setProdForm((f) => ({ ...f, min_stock_level: e.target.value }))} />
            </div>
            <div>
              <Label>Auto-Reorder Qty</Label>
              <Input type="number" min={1} value={prodForm.reorder_quantity} onChange={(e) => setProdForm((f) => ({ ...f, reorder_quantity: e.target.value }))} />
            </div>
            {!editingProd && (
              <div>
                <Label>Opening Stock</Label>
                <Input type="number" min={0} value={prodForm.initial_stock_qty} onChange={(e) => setProdForm((f) => ({ ...f, initial_stock_qty: e.target.value }))} />
              </div>
            )}
          </div>
          <div>
            <Label>Product Image URL (optional)</Label>
            <Input
              placeholder="https://example.com/product.jpg"
              value={prodForm.image_url}
              onChange={(e) => setProdForm((f) => ({ ...f, image_url: e.target.value }))}
            />
          </div>
          <div>
            <Label>Notes for Boss</Label>
            <Textarea value={prodForm.description} onChange={(e) => setProdForm((f) => ({ ...f, description: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setProdModalOpen(false)}>Cancel</Button>
            <Button type="submit">{editingProd ? "Save Changes" : "Add Product"}</Button>
          </div>
        </form>
      </Modal>

      {/* Boss Guidance Modal */}
      <Modal
        open={Boolean(guidanceTarget)}
        onClose={() => setGuidanceTarget(null)}
        title={`Boss Guidance: ${guidanceTarget?.name}`}
      >
        <form onSubmit={handleSaveGuidance} className="space-y-3">
          <div>
            <Label>Decision</Label>
            <Select
              value={guidanceForm.guidance_status}
              onChange={(e) => setGuidanceForm((f) => ({ ...f, guidance_status: e.target.value }))}
            >
              <option value="approved_by_boss">Approve Product & Pricing</option>
              <option value="changes_requested">Request Price / Spec Revision</option>
            </Select>
          </div>
          <div>
            <Label>Recommended Selling Price (₹)</Label>
            <Input
              type="number"
              step="0.01"
              value={guidanceForm.suggested_selling_price}
              onChange={(e) => setGuidanceForm((f) => ({ ...f, suggested_selling_price: e.target.value }))}
            />
          </div>
          <div>
            <Label>Guidance Note to Manager *</Label>
            <Textarea
              required
              placeholder="e.g., Good product for sale. Keep selling price at ₹849 and maintain 10 units minimum."
              value={guidanceForm.boss_guidance}
              onChange={(e) => setGuidanceForm((f) => ({ ...f, boss_guidance: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGuidanceTarget(null)}>Cancel</Button>
            <Button type="submit">Send Guidance to Manager</Button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement Modal */}
      <Modal open={moveModalOpen} onClose={() => setMoveModalOpen(false)} title="Update Warehouse Stock">
        <form onSubmit={handleStockMovement} className="space-y-3">
          <div>
            <Label>Product *</Label>
            <Select value={moveForm.product_id} onChange={(e) => setMoveForm((f) => ({ ...f, product_id: e.target.value }))}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.sku} — {p.name} (Avail: {p.total_available})</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Warehouse Location *</Label>
            <Select value={moveForm.storage_location_id} onChange={(e) => setMoveForm((f) => ({ ...f, storage_location_id: e.target.value }))}>
              {allLocations.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Type</Label>
              <Select value={moveForm.transaction_type} onChange={(e) => setMoveForm((f) => ({ ...f, transaction_type: e.target.value }))}>
                <option value="received">Stock Received (+)</option>
                <option value="issued">Sold / Issued (-)</option>
                <option value="returned">Customer Returned (+)</option>
                <option value="damaged">Damaged (-)</option>
              </Select>
            </div>
            <div>
              <Label>Quantity *</Label>
              <Input type="number" min={1} required value={moveForm.quantity} onChange={(e) => setMoveForm((f) => ({ ...f, quantity: e.target.value }))} />
            </div>
          </div>
          <div>
            <Label>Reason *</Label>
            <Input required placeholder="e.g., Sold to customer / New stock count" value={moveForm.reason} onChange={(e) => setMoveForm((f) => ({ ...f, reason: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMoveModalOpen(false)}>Cancel</Button>
            <Button type="submit">Update Stock</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={confirmDeactivate}
        title="Remove Product"
        message={`Deactivate '${deactivateTarget?.name}'?`}
        confirmLabel="Remove"
        variant="danger"
      />

      {/* Category Add / Edit Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? `Edit Category: ${editingCat.name}` : "Add New Category"}
      >
        <form onSubmit={handleSaveCategory} className="space-y-3">
          <div>
            <Label>Category Name *</Label>
            <Input
              required
              placeholder="e.g., Electronics, Furniture, Accessories"
              value={catForm.name}
              onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea
              rows={2}
              value={catForm.description}
              onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button type="submit">{editingCat ? "Save Category" : "Create Category"}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={confirmDeleteCat}
        title="Delete Category"
        message={`Delete category '${deleteCatTarget?.name}'? Categories with active products cannot be deleted.`}
        confirmLabel="Delete"
        variant="danger"
      />
    </div>
  );
}
