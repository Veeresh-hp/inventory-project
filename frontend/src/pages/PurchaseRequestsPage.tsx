import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Mail,
  MessageSquare,
  PieChart as PieChartIcon,
  Send,
  ShoppingCart,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest } from "../lib/api";
import { formatDateTime, formatINR } from "../lib/utils";
import type { PurchaseRequest, Vendor } from "../types/erp";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Modal,
  Select,
  Textarea,
} from "../components/ui/primitives";
import { StatusBadge } from "../components/shared/StatusBadge";
import type { NavTab } from "../components/layout/AppShell";

interface SupplierComparisonPoint {
  name: string;
  type: string;
  unit_price: number;
  total_without_gst: number;
  gst_rate: number;
  total_after_gst: number;
  delivery_days: number;
  tag?: string;
}

interface LiveOfferFallback {
  platform_name: string;
  unit_price: number;
  gst_rate: number;
  shipping_charges: number;
  delivery_days: number;
}

const PIE_COLORS = ["#10b981", "#0f766e", "#3b82f6", "#f59e0b"];

export function PurchaseRequestsPage({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const role = user?.role.name === "boss" ? "boss" : "admin";

  const [prs, setPrs] = useState<PurchaseRequest[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selectedPR, setSelectedPR] = useState<PurchaseRequest | null>(null);
  const [decisionAction, setDecisionAction] = useState<"approved" | "rejected" | "info_requested" | "vendor_changed">("approved");
  const [comments, setComments] = useState("");
  const [overrideVendorId, setOverrideVendorId] = useState("");
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [chartType, setChartType] = useState<"bar" | "pie">("bar");
  const [liveFallbackByPr, setLiveFallbackByPr] = useState<Record<number, LiveOfferFallback[]>>({});
  const [loadingComparison, setLoadingComparison] = useState(false);

  const load = async () => {
    const [data, vList] = await Promise.all([
      apiRequest<PurchaseRequest[]>("/api/purchases/requests"),
      apiRequest<Vendor[]>("/api/vendors").catch(() => []),
    ]);
    setPrs(data);
    setVendors(vList);
    if (data.length > 0) {
      setSelectedPR((prev) => data.find((p) => p.id === prev?.id) || data[0]);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // Fallback live comparison for older PRs that don't yet store comparison_summary.top_suppliers
  useEffect(() => {
    if (!selectedPR) return;
    const saved = (selectedPR.comparison_summary as { top_suppliers?: unknown[] } | undefined)?.top_suppliers;
    if (Array.isArray(saved) && saved.length > 0) return;
    if (liveFallbackByPr[selectedPR.id]) return;
    const itemName = selectedPR.items[0]?.product_name;
    if (!itemName) return;

    setLoadingComparison(true);
    apiRequest<{ live_results: LiveOfferFallback[] }>(
      `/api/comparisons/live-search?q=${encodeURIComponent(itemName)}`
    )
      .then((res) => {
        setLiveFallbackByPr((prev) => ({ ...prev, [selectedPR.id]: res.live_results || [] }));
      })
      .catch(() => {
        setLiveFallbackByPr((prev) => ({ ...prev, [selectedPR.id]: [] }));
      })
      .finally(() => setLoadingComparison(false));
  }, [selectedPR?.id]);

  const comparisonChartSuppliers = useMemo<SupplierComparisonPoint[]>(() => {
    if (!selectedPR) return [];
    const qty = selectedPR.items.reduce((s, it) => s + it.quantity, 0) || 1;
    const summary = (selectedPR.comparison_summary || {}) as {
      top_suppliers?: SupplierComparisonPoint[];
      regular_vendor?: SupplierComparisonPoint | null;
    };

    let top3: SupplierComparisonPoint[] = [];
    if (Array.isArray(summary.top_suppliers) && summary.top_suppliers.length > 0) {
      top3 = summary.top_suppliers.slice(0, 3);
    } else {
      const map = new Map<string, SupplierComparisonPoint>();
      const recName = selectedPR.selected_source_name || selectedPR.recommended_source_name;
      const firstItem = selectedPR.items[0];
      if (recName && firstItem) {
        map.set(recName.trim().toLowerCase(), {
          name: recName.trim(),
          type: "Recommended",
          unit_price: firstItem.unit_price,
          total_without_gst: Number((firstItem.unit_price * firstItem.quantity).toFixed(2)),
          gst_rate: firstItem.gst_rate,
          total_after_gst: selectedPR.total_estimated_cost,
          delivery_days: 3,
        });
      }
      for (const offer of liveFallbackByPr[selectedPR.id] || []) {
        const key = offer.platform_name.trim().toLowerCase();
        const withoutGst = Number((offer.unit_price * qty).toFixed(2));
        const afterGst = Number((withoutGst * (1 + offer.gst_rate / 100) + (offer.shipping_charges || 0)).toFixed(2));
        const existing = map.get(key);
        if (!existing || afterGst < existing.total_after_gst) {
          map.set(key, {
            name: offer.platform_name.trim(),
            type: "Live SerpAPI",
            unit_price: offer.unit_price,
            total_without_gst: withoutGst,
            gst_rate: offer.gst_rate,
            total_after_gst: afterGst,
            delivery_days: offer.delivery_days || 3,
          });
        }
      }
      top3 = Array.from(map.values())
        .sort((a, b) => a.total_after_gst - b.total_after_gst)
        .slice(0, 3);
    }

    const tagged: SupplierComparisonPoint[] = top3.map((s, idx) => ({
      ...s,
      tag: idx === 0 ? "#1 Cheapest" : `#${idx + 1}`,
    }));

    // Include 1 Regular Vendor if present
    let regVendor: SupplierComparisonPoint | null = summary.regular_vendor || null;
    if (!regVendor && selectedPR.regular_vendor_cost > 0) {
      const regularRec =
        vendors.find((v) => v.id === selectedPR.regular_vendor_id) ||
        vendors.find((v) => v.is_regular_vendor);
      const regName = regularRec ? regularRec.company_name : "Regular Vendor";
      regVendor = {
        name: regName,
        type: "Regular Vendor",
        unit_price: Number((selectedPR.regular_vendor_cost / qty).toFixed(2)),
        total_without_gst: selectedPR.regular_vendor_cost,
        gst_rate: selectedPR.items[0]?.gst_rate ?? 18,
        total_after_gst: selectedPR.regular_vendor_cost,
        delivery_days: regularRec?.avg_delivery_days ?? 3,
      };
    }

    if (regVendor) {
      const existingIdx = tagged.findIndex(
        (s) => s.name.trim().toLowerCase() === regVendor!.name.trim().toLowerCase()
      );
      if (existingIdx >= 0) {
        tagged[existingIdx] = { ...tagged[existingIdx], tag: `${tagged[existingIdx].tag} • Regular` };
      } else {
        tagged.push({ ...regVendor, tag: "Regular Vendor" });
      }
    }

    return tagged;
  }, [selectedPR, liveFallbackByPr, vendors]);

  const handleSubmitDraft = async (prId: number) => {
    try {
      await apiRequest(`/api/purchases/requests/${prId}/submit`, { method: "POST" });
      toast("Purchase Request submitted to Boss", undefined, "success");
      await load();
    } catch (err) {
      toast("Submit failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleDispatch = async (prId: number, channel: "email" | "whatsapp") => {
    try {
      const res = await apiRequest<{ sent: boolean; status: string; detail?: string }>(
        `/api/purchases/requests/${prId}/dispatch`,
        {
          method: "POST",
          body: JSON.stringify({ channel }),
        }
      );
      toast(
        res.sent ? `Dispatched via ${channel}` : `${channel.toUpperCase()} Integration Not Configured`,
        res.detail || "Notification logged",
        res.sent ? "success" : "info"
      );
    } catch (err) {
      toast("Dispatch failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleDecision = async () => {
    if (!selectedPR) return;
    const chosenVendor = vendors.find((v) => String(v.id) === overrideVendorId);
    try {
      await apiRequest(`/api/purchases/requests/${selectedPR.id}/decide`, {
        method: "POST",
        body: JSON.stringify({
          action: decisionAction,
          comments,
          selected_vendor_id: chosenVendor ? chosenVendor.id : null,
          selected_source_name: chosenVendor ? chosenVendor.company_name : null,
        }),
      });
      toast(`PR ${selectedPR.pr_code} marked as ${decisionAction.replace("_", " ")}`, undefined, "success");
      setDecisionOpen(false);
      setComments("");
      await load();
    } catch (err) {
      toast("Decision failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleGeneratePO = async (prId: number) => {
    try {
      const po = await apiRequest<{ po_code: string }>("/api/purchases/orders", {
        method: "POST",
        body: JSON.stringify({ purchase_request_id: prId }),
      });
      toast("Purchase Order Generated", po.po_code, "success");
      await load();
      onNavigate("orders");
    } catch (err) {
      toast("PO creation blocked", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Boss Approval & Purchase Requests</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Management review of vendor comparisons, savings analysis, and explicit authorization before PO generation
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* PR List */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Purchase Requests ({prs.length})</CardTitle>
          </CardHeader>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[650px] overflow-y-auto">
            {prs.map((pr) => (
              <button
                key={pr.id}
                onClick={() => setSelectedPR(pr)}
                className={`w-full text-left p-4 transition-colors ${
                  selectedPR?.id === pr.id
                    ? "bg-blue-50/70 dark:bg-blue-950/30 border-l-4 border-blue-600"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-600">{pr.pr_code}</span>
                  <StatusBadge status={pr.status} />
                </div>
                <div className="text-sm font-semibold mt-1 line-clamp-2">{pr.title}</div>
                <div className="flex items-center justify-between mt-2 text-xs text-slate-500">
                  <span>Est: <strong>{formatINR(pr.total_estimated_cost)}</strong></span>
                  {pr.expected_savings > 0 && (
                    <span className="text-emerald-600 font-semibold">Saves {pr.savings_percentage}%</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </Card>

        {/* PR Detail & Actions */}
        <Card className="lg:col-span-8">
          {!selectedPR ? (
            <CardContent className="p-12 text-center text-sm text-slate-500">Select a Purchase Request to view details.</CardContent>
          ) : (
            <>
              <CardHeader className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-blue-600">{selectedPR.pr_code}</span>
                    <StatusBadge status={selectedPR.status} />
                  </div>
                  <CardTitle className="text-base mt-1">{selectedPR.title}</CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Requested by {selectedPR.requested_by} • {formatDateTime(selectedPR.created_at)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {role === "admin" && (selectedPR.status === "draft" || selectedPR.status === "info_requested") && (
                    <Button size="sm" onClick={() => handleSubmitDraft(selectedPR.id)}>
                      <Send className="h-3.5 w-3.5" /> Submit for Approval
                    </Button>
                  )}
                  {role === "admin" && selectedPR.status === "pending_approval" && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => handleDispatch(selectedPR.id, "email")}>
                        <Mail className="h-3.5 w-3.5" /> Email Boss
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleDispatch(selectedPR.id, "whatsapp")}>
                        <MessageSquare className="h-3.5 w-3.5" /> WhatsApp Boss
                      </Button>
                    </>
                  )}
                  {role === "boss" && (selectedPR.status === "pending_approval" || selectedPR.status === "info_requested") && (
                    <>
                      <Button
                        size="sm"
                        variant="success"
                        onClick={() => {
                          setDecisionAction("approved");
                          setDecisionOpen(true);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDecisionAction("info_requested");
                          setDecisionOpen(true);
                        }}
                      >
                        Request Info
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setDecisionAction("rejected");
                          setDecisionOpen(true);
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </>
                  )}
                  {role === "admin" && selectedPR.status === "approved" && (
                    <Button size="sm" variant="success" onClick={() => handleGeneratePO(selectedPR.id)}>
                      <ShoppingCart className="h-3.5 w-3.5" /> Generate Purchase Order
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-5 text-sm">
                {role === "admin" && selectedPR.status === "approved" && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 dark:border-emerald-800 dark:bg-emerald-950/40 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-emerald-900 dark:text-emerald-200 font-medium">
                      <strong>Boss Approved!</strong> Click <strong>Generate Purchase Order</strong> to issue the order, then record physical delivery in Orders & Receiving.
                    </span>
                    <Button size="sm" variant="success" onClick={() => handleGeneratePO(selectedPR.id)}>
                      <ShoppingCart className="h-3.5 w-3.5" /> Generate Purchase Order
                    </Button>
                  </div>
                )}
                <div className="grid sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">Recommended Supplier</div>
                    <div className="font-semibold text-xs mt-1">
                      {selectedPR.selected_source_name || selectedPR.recommended_source_name || "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 p-3">
                    <div className="text-[11px] text-blue-700 dark:text-blue-300">After GST Total</div>
                    <div className="text-base font-bold text-blue-700 dark:text-blue-300">
                      {formatINR(selectedPR.total_estimated_cost)}
                    </div>
                    <div className="text-[10px] text-blue-600/80 dark:text-blue-300/80">
                      Without GST:{" "}
                      {formatINR(
                        selectedPR.items.reduce((sum, it) => sum + it.unit_price * it.quantity, 0)
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">Regular Vendor Cost</div>
                    <div className="text-base font-bold">{formatINR(selectedPR.regular_vendor_cost)}</div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-3">
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Expected Savings</div>
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-300">
                      {formatINR(selectedPR.expected_savings)} ({selectedPR.savings_percentage}%)
                    </div>
                  </div>
                </div>

                {/* Top 3 Cheapest Suppliers + 1 Regular Vendor Comparison Chart */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold">
                        Top 3 Cheapest Suppliers &amp; Regular Vendor Comparison
                      </h4>
                      <p className="text-xs text-slate-500">
                        Comparing Without GST and After GST totals across the 3 lowest offers + 1 registered regular vendor (if present)
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                      <button
                        type="button"
                        onClick={() => setChartType("bar")}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          chartType === "bar"
                            ? "bg-teal-600 text-white"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5" /> Bar
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartType("pie")}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          chartType === "pie"
                            ? "bg-teal-600 text-white"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <PieChartIcon className="h-3.5 w-3.5" /> Pie
                      </button>
                    </div>
                  </div>

                  {loadingComparison && comparisonChartSuppliers.length <= 2 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Loading top 3 cheapest suppliers for comparison...
                    </div>
                  ) : comparisonChartSuppliers.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">
                      No supplier comparison data recorded for this PR.
                    </div>
                  ) : (
                    <>
                      <div className="h-56">
                        <ResponsiveContainer width="100%" height="100%">
                          {chartType === "bar" ? (
                            <BarChart
                              data={comparisonChartSuppliers.map((s) => ({
                                name: s.name.slice(0, 18),
                                withoutGst: s.total_without_gst,
                                afterGst: s.total_after_gst,
                              }))}
                            >
                              <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.35} />
                              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} />
                              <Tooltip formatter={(val) => formatINR(Number(val))} />
                              <Legend wrapperStyle={{ fontSize: 11 }} />
                              <Bar
                                dataKey="withoutGst"
                                name="Without GST"
                                fill="#64748b"
                                radius={[5, 5, 0, 0]}
                                maxBarSize={36}
                              />
                              <Bar
                                dataKey="afterGst"
                                name="After GST"
                                fill="#10b981"
                                radius={[5, 5, 0, 0]}
                                maxBarSize={36}
                              />
                            </BarChart>
                          ) : (
                            <PieChart>
                              <Pie
                                data={comparisonChartSuppliers.map((s) => ({
                                  name: `${s.name.slice(0, 16)} (${s.tag})`,
                                  value: s.total_after_gst,
                                }))}
                                dataKey="value"
                                nameKey="name"
                                innerRadius={42}
                                outerRadius={76}
                                paddingAngle={3}
                                label={({ value }) => formatINR(Number(value))}
                              >
                                {comparisonChartSuppliers.map((_, idx) => (
                                  <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                                ))}
                              </Pie>
                              <Tooltip formatter={(val) => formatINR(Number(val))} />
                              <Legend wrapperStyle={{ fontSize: 11 }} />
                            </PieChart>
                          )}
                        </ResponsiveContainer>
                      </div>

                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {comparisonChartSuppliers.map((s, idx) => {
                          const isRegular = s.tag?.includes("Regular");
                          const isCheapest = idx === 0;
                          return (
                            <div
                              key={`${s.name}-${idx}`}
                              className={`rounded-lg border p-2.5 text-xs ${
                                isCheapest
                                  ? "border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30"
                                  : isRegular
                                  ? "border-amber-300 bg-amber-50/60 dark:border-amber-700 dark:bg-amber-950/20"
                                  : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <Badge tone={isCheapest ? "success" : isRegular ? "warning" : "info"}>
                                  {s.tag}
                                </Badge>
                                <span className="text-[10px] text-slate-400">{s.delivery_days}d delivery</span>
                              </div>
                              <div className="font-semibold truncate" title={s.name}>
                                {s.name}
                              </div>
                              <div className="mt-1 font-mono font-bold text-sm">
                                {formatINR(s.total_after_gst)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Without GST: {formatINR(s.total_without_gst)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase text-slate-400 mb-1">Justification & Delivery</h4>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{selectedPR.reason}</p>
                  {selectedPR.delivery_info && (
                    <p className="text-xs text-slate-500 mt-1">Delivery: {selectedPR.delivery_info}</p>
                  )}
                  {selectedPR.product_links.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {selectedPR.product_links.map((url, idx) => (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                        >
                          Product Link #{idx + 1} <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* Line Items */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Unit Price</th>
                        <th className="px-3 py-2 text-right">Without GST</th>
                        <th className="px-3 py-2 text-right">GST %</th>
                        <th className="px-3 py-2 text-right">Shipping</th>
                        <th className="px-3 py-2 text-right">After GST Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedPR.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-2.5 font-medium">{it.product_name}</td>
                          <td className="px-3 py-2.5 text-right">{it.quantity}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatINR(it.unit_price)}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatINR(it.unit_price * it.quantity)}</td>
                          <td className="px-3 py-2.5 text-right">{it.gst_rate}%</td>
                          <td className="px-3 py-2.5 text-right">{formatINR(it.shipping_charges)}</td>
                          <td className="px-3 py-2.5 text-right font-bold">{formatINR(it.total_cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedPR.boss_comments && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-3 text-xs">
                    <strong>Management Comments:</strong> {selectedPR.boss_comments}
                  </div>
                )}

                {/* Approval Audit Trail */}
                <div>
                  <h4 className="text-xs font-semibold uppercase text-slate-400 mb-2">Approval History</h4>
                  <div className="space-y-2">
                    {selectedPR.history.map((h) => (
                      <div key={h.id} className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5 text-xs flex justify-between gap-3">
                        <div>
                          <span className="font-semibold capitalize">{h.action.replace("_", " ")}</span> by{" "}
                          <span className="font-medium">{h.actor_name}</span>
                          {h.comments && <p className="text-slate-500 mt-0.5">{h.comments}</p>}
                        </div>
                        <span className="text-slate-400 shrink-0">{formatDateTime(h.created_at)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </div>

      {/* Boss Decision Modal */}
      <Modal
        open={decisionOpen}
        onClose={() => setDecisionOpen(false)}
        title={`Management Decision: ${decisionAction.replace("_", " ").toUpperCase()}`}
      >
        <div className="space-y-4">
          {decisionAction === "approved" && vendors.length > 0 && (
            <div>
              <Label>Optional: Override / Select Different Approved Vendor</Label>
              <Select value={overrideVendorId} onChange={(e) => setOverrideVendorId(e.target.value)}>
                <option value="">Keep Recommended ({selectedPR?.recommended_source_name})</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>{v.company_name}</option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label>Comments {decisionAction === "rejected" ? "*" : "(optional)"}</Label>
            <Textarea
              required={decisionAction === "rejected"}
              placeholder="Add authorization notes, questions, or rejection reason..."
              value={comments}
              onChange={(e) => setComments(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDecisionOpen(false)}>Cancel</Button>
            <Button
              variant={decisionAction === "rejected" ? "danger" : decisionAction === "approved" ? "success" : "primary"}
              onClick={handleDecision}
            >
              Confirm Decision
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
