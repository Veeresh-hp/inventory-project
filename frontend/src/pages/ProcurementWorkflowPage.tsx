import React, { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  MessageSquare,
  PackageCheck,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Sparkles,
  Star,
  Store,
  TrendingDown,
  Warehouse,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadAuthenticatedFile } from "../lib/api";
import { formatINR } from "../lib/utils";
import type { ComparisonEngineResult, Product, ProductRequest } from "../types/erp";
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
import { DirectPurchaseModal, type DirectBuyPrefill } from "../components/shared/DirectPurchaseModal";
import type { NavTab } from "../components/layout/AppShell";

interface SourcingPayload {
  request: ProductRequest;
  internal_inventory: {
    total_available: number;
    total_reserved: number;
    total_damaged: number;
    already_issued?: number;
    remaining_to_fulfill?: number;
    shortage_quantity: number;
    sufficient_stock: boolean;
    locations: Array<{
      inventory_id: number;
      warehouse_id: number;
      warehouse_code: string;
      warehouse_name: string;
      warehouse_type: string;
      storage_location_id: number;
      zone: string;
      rack_number: string;
      bin_code: string;
      available_qty: number;
      reserved_qty: number;
      damaged_qty: number;
    }>;
  };
  all_vendors: Array<{
    id: number;
    company_name: string;
    is_regular_vendor: boolean;
    phone: string;
    email?: string | null;
    avg_delivery_days: number;
    rating: number;
  }>;
  comparison_engine: ComparisonEngineResult;
}

interface LiveSerpResult {
  platform_name: string;
  seller_name?: string | null;
  source_icon?: string | null;
  product_name: string;
  image_url?: string | null;
  specifications?: string | null;
  unit_price: number;
  price_display?: string;
  gst_rate: number;
  shipping_charges: number;
  delivery_days: number;
  delivery_text?: string;
  product_url?: string | null;
  rating?: number | null;
  reviews?: number | null;
}

interface LiveSearchPayload {
  query: string;
  live_results: LiveSerpResult[];
  adapter_status: Array<{ adapter: string; status: string; message: string }>;
  direct_store_links: Array<{ platform: string; url: string; badge: string }>;
}

interface PriceHistoryPayload {
  points: Array<{ label: string; source: string; channel: string; price: number }>;
  lowest_price: number | null;
  highest_price: number | null;
  average_price: number | null;
  buy_signal: string;
}

const COLORS = ["#0f766e", "#10b981", "#f59e0b", "#6366f1", "#0284c7", "#ec4899"];

export function ProcurementWorkflowPage({ onNavigate }: { onNavigate: (tab: NavTab) => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const role = user?.role.name === "boss" ? "boss" : "admin";

  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedReqId, setSelectedReqId] = useState<number | null>(null);
  const [sourcing, setSourcing] = useState<SourcingPayload | null>(null);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryPayload | null>(null);
  const [liveData, setLiveData] = useState<LiveSearchPayload | null>(null);
  const [loadingSourcing, setLoadingSourcing] = useState(false);
  const [loadingLive, setLoadingLive] = useState(false);

  // Instant BuyHatke-Style Search Bar (can search ANY product name live on SerpAPI!)
  const [searchQuery, setSearchQuery] = useState("Logitech M185 Wireless Mouse");
  const [quickQty, setQuickQty] = useState<number>(15);

  // Modals
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState({
    product_id: "",
    requested_product_name: "",
    requested_quantity: 10,
    requester_name: user?.role.name === "boss" ? "Boss Office" : "Boss / Team",
    reason: "",
  });

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueLocId, setIssueLocId] = useState<number>(0);
  const [issueQty, setIssueQty] = useState<number>(1);
  const [issueRecipient, setIssueRecipient] = useState<string>("");
  const [issueMsgToBoss, setIssueMsgToBoss] = useState<string>("");
  const [issueNotifyBoss, setIssueNotifyBoss] = useState<boolean>(true);
  const [issueAskBossReorder, setIssueAskBossReorder] = useState<boolean>(true);

  const [msgModalOpen, setMsgModalOpen] = useState(false);
  const [directMsg, setDirectMsg] = useState("");
  const [directMsgChannel, setDirectMsgChannel] = useState<"in_app" | "email" | "whatsapp">("in_app");

  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    vendor_id: "",
    quoted_unit_price: "",
    gst_rate: "18",
    shipping_charges: "0",
    delivery_days: "2",
    notes: "",
  });

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [buyPrefill, setBuyPrefill] = useState<DirectBuyPrefill | null>(null);
  const [prTitle, setPrTitle] = useState("");
  const [prReason, setPrReason] = useState("");
  const [chosenSource, setChosenSource] = useState<{
    name: string;
    unit_price: number;
    gst_rate: number;
    shipping: number;
    days: number;
    url?: string | null;
    vendor_id?: number | null;
  } | null>(null);

  const loadBase = async () => {
    const [reqs, prods] = await Promise.all([
      apiRequest<ProductRequest[]>("/api/requests"),
      apiRequest<Product[]>("/api/inventory/products"),
    ]);
    setRequests(reqs);
    setProducts(prods);
    if (reqs.length > 0 && !selectedReqId) {
      setSelectedReqId(reqs[0].id);
    }
  };

  useEffect(() => {
    void loadBase();
  }, []);

  const fetchLiveSerp = async (query: string) => {
    if (!query.trim()) return;
    setLoadingLive(true);
    try {
      const res = await apiRequest<LiveSearchPayload>(
        `/api/comparisons/live-search?q=${encodeURIComponent(query.trim())}`
      );
      setLiveData(res);
    } catch (err) {
      toast("SerpAPI search failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingLive(false);
    }
  };

  const loadSourcing = async (reqId: number) => {
    setLoadingSourcing(true);
    try {
      const data = await apiRequest<SourcingPayload>(`/api/requests/${reqId}/sourcing`);
      setSourcing(data);
      setSearchQuery(data.request.requested_product_name);
      setQuickQty(data.internal_inventory.shortage_quantity || data.request.requested_quantity);
      if (data.internal_inventory.locations.length > 0) {
        setIssueLocId(data.internal_inventory.locations[0].storage_location_id);
      }
      const histParams = data.request.product_id
        ? `product_id=${data.request.product_id}`
        : `product_name=${encodeURIComponent(data.request.requested_product_name)}`;
      const hist = await apiRequest<PriceHistoryPayload>(`/api/comparisons/price-history?${histParams}`);
      setPriceHistory(hist);

      // Automatically fetch real-time SerpAPI prices for shortage items!
      if (!data.internal_inventory.sufficient_stock) {
        void fetchLiveSerp(data.request.requested_product_name);
      } else {
        setLiveData(null);
      }
    } catch (err) {
      toast("Failed to load sourcing details", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingSourcing(false);
    }
  };

  useEffect(() => {
    if (selectedReqId) {
      void loadSourcing(selectedReqId);
    }
  }, [selectedReqId]);

  const handleInstantCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    // Check internal stock first via product request, then fetch live SerpAPI
    const matched = products.find((p) => p.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));
    try {
      const res = await apiRequest<{ request: ProductRequest }>("/api/requests", {
        method: "POST",
        body: JSON.stringify({
          product_id: matched?.id || null,
          requested_product_name: searchQuery.trim(),
          requested_quantity: Number(quickQty || 1),
          requester_name: user?.full_name || "Manager",
          urgency: "normal",
          reason: `Live SerpAPI price comparison for ${searchQuery.trim()}`,
        }),
      });
      await loadBase();
      setSelectedReqId(res.request.id);
    } catch (err) {
      toast("Lookup failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ request: ProductRequest }>("/api/requests", {
        method: "POST",
        body: JSON.stringify({
          product_id: reqForm.product_id ? Number(reqForm.product_id) : null,
          requested_product_name: reqForm.requested_product_name,
          requested_quantity: Number(reqForm.requested_quantity),
          requester_name: reqForm.requester_name || user?.full_name || "Manager",
          urgency: "normal",
          reason: reqForm.reason || "Business requirement",
        }),
      });
      toast("Stock checked across warehouse", res.request.request_code, "success");
      setNewReqOpen(false);
      await loadBase();
      setSelectedReqId(res.request.id);
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSaveLiveOffer = async (item: LiveSerpResult) => {
    if (!sourcing) return;
    try {
      await apiRequest("/api/comparisons/manual", {
        method: "POST",
        body: JSON.stringify({
          product_request_id: sourcing.request.id,
          product_id: sourcing.request.product_id,
          platform_name: item.platform_name,
          seller_name: item.seller_name || item.platform_name,
          product_name: item.product_name,
          image_url: item.image_url,
          specifications: item.specifications,
          pack_size: 1,
          unit_price: item.unit_price,
          gst_rate: item.gst_rate,
          shipping_charges: item.shipping_charges,
          delivery_days: item.delivery_days,
          product_url: item.product_url,
          availability_status: "in_stock",
          data_source: "live_api",
          is_equivalent_spec: true,
        }),
      });
      toast("Saved real SerpAPI quote to comparison", item.platform_name, "success");
      await loadSourcing(sourcing.request.id);
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleIssueStock = async () => {
    if (!sourcing) return;
    const remNeed = sourcing.internal_inventory.remaining_to_fulfill ?? sourcing.request.requested_quantity;
    const remainingShortage = Math.max(0, remNeed - issueQty);
    try {
      const res = await apiRequest<{ transaction_code: string; recipient_name: string; notified_boss: boolean }>(
        `/api/requests/${sourcing.request.id}/issue`,
        {
          method: "POST",
          body: JSON.stringify({
            storage_location_id: issueLocId,
            quantity: issueQty,
            recipient_name: issueRecipient || sourcing.request.requester_name,
            message_to_boss: issueMsgToBoss || null,
            notify_boss: issueNotifyBoss,
            ask_boss_reorder: issueAskBossReorder && remainingShortage > 0,
          }),
        }
      );
      toast(
        `Sent to ${res.recipient_name}`,
        res.notified_boss ? `${res.transaction_code} • Boss notified!` : res.transaction_code,
        "success"
      );
      setIssueModalOpen(false);
      setIssueMsgToBoss("");
      await loadBase();
      await loadSourcing(sourcing.request.id);
    } catch (err) {
      toast("Dispatch failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleAskBossReorder = async () => {
    if (!sourcing) return;
    try {
      const res = await apiRequest<{ in_stock: number; shortage: number }>(
        `/api/requests/${sourcing.request.id}/ask-boss-reorder`,
        {
          method: "POST",
          body: JSON.stringify({
            in_stock_qty: sourcing.internal_inventory.total_available,
            shortage_qty: sourcing.internal_inventory.shortage_quantity,
          }),
        }
      );
      toast(
        "Asked Boss!",
        `${res.in_stock} is in stock, ${res.shortage} is shortage — asked Boss to order ${res.shortage} again.`,
        "success"
      );
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourcing) return;
    const targetRole = role === "boss" ? "admin" : "boss";
    try {
      await apiRequest(`/api/requests/${sourcing.request.id}/message`, {
        method: "POST",
        body: JSON.stringify({
          message: directMsg,
          recipient_role: targetRole,
          channel: directMsgChannel,
        }),
      });
      toast(`Message sent to ${targetRole === "boss" ? "Boss" : "Manager"}`, undefined, "success");
      setMsgModalOpen(false);
      setDirectMsg("");
    } catch (err) {
      toast("Message failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleAddQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourcing) return;
    try {
      await apiRequest("/api/vendors/quotations", {
        method: "POST",
        body: JSON.stringify({
          vendor_id: Number(quoteForm.vendor_id),
          product_id: sourcing.request.product_id,
          product_request_id: sourcing.request.id,
          product_name: sourcing.request.requested_product_name,
          quoted_unit_price: Number(quoteForm.quoted_unit_price),
          gst_rate: Number(quoteForm.gst_rate),
          shipping_charges: Number(quoteForm.shipping_charges),
          delivery_days: Number(quoteForm.delivery_days),
          notes: quoteForm.notes,
        }),
      });
      toast("Supplier quote recorded", undefined, "success");
      setQuoteModalOpen(false);
      await loadSourcing(sourcing.request.id);
    } catch (err) {
      toast("Error", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const openSendToBoss = (src: NonNullable<typeof chosenSource>) => {
    if (!sourcing) return;
    const qty = sourcing.internal_inventory.shortage_quantity || sourcing.request.requested_quantity;
    setChosenSource(src);
    setPrTitle(`Purchase ${qty} × ${sourcing.request.requested_product_name}`);
    setPrReason(sourcing.request.reason);
    setPrModalOpen(true);
  };

  const handleCreatePR = async (submitNow: boolean) => {
    if (!sourcing || !chosenSource) return;
    const qty = sourcing.internal_inventory.shortage_quantity || sourcing.request.requested_quantity;
    const regBaseline = sourcing.comparison_engine.regular_vendor_baseline;
    const regCost = regBaseline?.total_landed_cost ?? 0;

    // Collect top 3 cheapest suppliers across live SerpAPI + saved comparison quotes + chosen source
    const candidates = new Map<
      string,
      {
        name: string;
        type: string;
        unit_price: number;
        total_without_gst: number;
        gst_rate: number;
        total_after_gst: number;
        delivery_days: number;
      }
    >();

    const addCandidate = (
      name: string,
      type: string,
      unitPrice: number,
      gstRate: number,
      shipping: number,
      deliveryDays: number
    ) => {
      const key = name.trim().toLowerCase();
      const withoutGst = Number((unitPrice * qty).toFixed(2));
      const afterGst = Number((withoutGst * (1 + gstRate / 100) + shipping).toFixed(2));
      const existing = candidates.get(key);
      if (!existing || afterGst < existing.total_after_gst) {
        candidates.set(key, {
          name: name.trim(),
          type,
          unit_price: unitPrice,
          total_without_gst: withoutGst,
          gst_rate: gstRate,
          total_after_gst: afterGst,
          delivery_days: deliveryDays,
        });
      }
    };

    addCandidate(
      chosenSource.name,
      "Recommended",
      chosenSource.unit_price,
      chosenSource.gst_rate,
      chosenSource.shipping,
      chosenSource.days
    );

    for (const opt of sourcing.comparison_engine.options || []) {
      addCandidate(
        opt.source_name.split(" (")[0],
        opt.source_type === "vendor_quotation" ? "Vendor Quote" : "Online Offer",
        opt.unit_price,
        opt.gst_rate,
        opt.shipping_charges,
        opt.delivery_days
      );
    }

    for (const live of liveData?.live_results || []) {
      addCandidate(
        live.platform_name,
        "Live SerpAPI",
        live.unit_price,
        live.gst_rate,
        live.shipping_charges,
        live.delivery_days
      );
    }

    const topSuppliers = Array.from(candidates.values())
      .sort((a, b) => a.total_after_gst - b.total_after_gst)
      .slice(0, 3);

    const regularVendorObj = regBaseline
      ? {
          name: regBaseline.source_name.split(" (")[0],
          type: "Regular Vendor",
          unit_price: regBaseline.unit_price,
          total_without_gst: Number((regBaseline.unit_price * qty).toFixed(2)),
          gst_rate: regBaseline.gst_rate,
          total_after_gst: regBaseline.total_landed_cost,
          delivery_days: regBaseline.delivery_days,
        }
      : sourcing.all_vendors.find((v) => v.is_regular_vendor) && regCost > 0
      ? {
          name: sourcing.all_vendors.find((v) => v.is_regular_vendor)!.company_name,
          type: "Regular Vendor",
          unit_price: Number((regCost / qty).toFixed(2)),
          total_without_gst: regCost,
          gst_rate: 18,
          total_after_gst: regCost,
          delivery_days: sourcing.all_vendors.find((v) => v.is_regular_vendor)!.avg_delivery_days,
        }
      : null;

    try {
      await apiRequest("/api/purchases/requests", {
        method: "POST",
        body: JSON.stringify({
          product_request_id: sourcing.request.id,
          product_id: sourcing.request.product_id,
          title: prTitle,
          product_name: sourcing.request.requested_product_name,
          specifications: sourcing.request.requested_specs,
          quantity: qty,
          reason: prReason || sourcing.request.reason,
          recommended_vendor_id: chosenSource.vendor_id || null,
          recommended_source_name: chosenSource.name,
          unit_price: chosenSource.unit_price,
          gst_rate: chosenSource.gst_rate,
          shipping_charges: chosenSource.shipping,
          regular_vendor_cost: regCost,
          delivery_info: `Estimated ${chosenSource.days} day(s) delivery`,
          product_links: chosenSource.url ? [chosenSource.url] : [],
          comparison_summary: {
            top_suppliers: topSuppliers,
            regular_vendor: regularVendorObj,
          },
          submit_immediately: submitNow,
        }),
      });
      toast(submitNow ? "Sent to Boss for approval!" : "Saved as Draft", undefined, "success");
      setPrModalOpen(false);
      onNavigate("approvals");
    } catch (err) {
      toast("Failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  // Build real chart dataset combining live SerpAPI results (top 6 distinct stores) + saved vendor quotes
  const liveResults = liveData?.live_results || [];
  const chartQty = sourcing ? sourcing.internal_inventory.shortage_quantity || sourcing.request.requested_quantity : quickQty;
  const liveChartItems = [
    ...(sourcing?.comparison_engine.options || []).map((o) => ({
      name: o.source_name.split(" (")[0].slice(0, 16),
      unit_price: o.unit_price,
      total: o.total_landed_cost,
      type: o.source_type === "vendor_quotation" ? "Supplier" : "Saved",
    })),
    ...liveResults.slice(0, 6).map((item) => ({
      name: item.platform_name.slice(0, 16),
      unit_price: item.unit_price,
      total: Number((item.unit_price * chartQty).toFixed(2)),
      type: "SerpAPI Live",
    })),
  ];

  const lowestLive = liveResults.length > 0 ? liveResults.reduce((min, cur) => (cur.unit_price < min.unit_price ? cur : min), liveResults[0]) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Live Price Compare (SerpAPI)</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time Google Shopping India prices alongside your warehouse stock & registered supplier
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {role === "admin" && (
            <Button
              onClick={() => {
                setBuyPrefill({
                  product_id: sourcing?.request.product_id || null,
                  product_name: sourcing?.request.requested_product_name || searchQuery.trim(),
                  quantity: quickQty || 1,
                });
                setBuyModalOpen(true);
              }}
            >
              <ShoppingCart className="h-4 w-4" /> Buy New Stock
            </Button>
          )}
          <Button variant="outline" onClick={() => setNewReqOpen(true)}>
            <Plus className="h-4 w-4" /> New Request
          </Button>
        </div>
      </div>

      {/* BuyHatke-Style Real-Time Search Bar */}
      <Card className="border-teal-200/80 dark:border-slate-800 shadow-sm">
        <CardContent className="p-4">
          <form onSubmit={handleInstantCompare} className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[260px]">
              <Label>Search Any Product (Checks Warehouse + Live SerpAPI Stores)</Label>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type product e.g., Logitech M185 Mouse, HP Laptop, Cello Ball Pen..."
                  className="pl-9"
                />
              </div>
            </div>
            <div className="w-32">
              <Label>Qty Needed</Label>
              <Input type="number" min={1} value={quickQty} onChange={(e) => setQuickQty(Number(e.target.value))} />
            </div>
            <Button type="submit" disabled={loadingLive}>
              <Globe className="h-4 w-4" /> {loadingLive ? "Searching SerpAPI..." : "Compare Live Prices"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left Requests Queue */}
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Requests ({requests.length})</CardTitle>
          </CardHeader>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[720px] overflow-y-auto">
            {requests.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelectedReqId(r.id)}
                className={`w-full text-left p-3.5 transition-colors ${
                  selectedReqId === r.id
                    ? "bg-teal-50/80 dark:bg-teal-950/30 border-l-4 border-teal-600"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    {r.request_code}
                  </span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="mt-1 text-sm font-semibold line-clamp-1">{r.requested_product_name}</div>
                <div className="mt-1 text-xs text-slate-500">
                  Need: <strong>{r.requested_quantity}</strong> • Have: <strong>{r.available_at_check}</strong>
                </div>
              </button>
            ))}
          </div>
        </Card>

        {/* Right Main Workspace */}
        <div className="lg:col-span-9 space-y-5">
          {loadingSourcing ? (
            <Card className="p-12 text-center text-sm text-slate-500">Checking warehouse & querying live SerpAPI...</Card>
          ) : !sourcing ? (
            <Card className="p-12 text-center text-sm text-slate-500">Search a product above to start.</Card>
          ) : (
            <>
              {/* Step 1: Warehouse Check */}
              <Card>
                <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="info">1. WAREHOUSE STOCK</Badge>
                    <CardTitle>{sourcing.request.requested_product_name}</CardTitle>
                    <span className="text-xs text-slate-500">• For: <strong>{sourcing.request.requester_name}</strong></span>
                  </div>
                  <div className="flex items-center gap-2">
                    {sourcing.request.status === "fulfilled_internally" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/api/requests/${sourcing.request.id}/challan-pdf`,
                            `Challan-${sourcing.request.request_code}.pdf`
                          )
                        }
                      >
                        <FileText className="h-3.5 w-3.5" /> Challan PDF
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setMsgModalOpen(true)}>
                      <MessageSquare className="h-3.5 w-3.5" /> Message {role === "boss" ? "Manager" : "Boss"}
                    </Button>
                    <StatusBadge status={sourcing.request.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                      <div className="text-[11px] text-slate-500">Ordered</div>
                      <div className="text-lg font-bold">{sourcing.request.requested_quantity}</div>
                    </div>
                    <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 p-3">
                      <div className="text-[11px] text-blue-700 dark:text-blue-300">Sent First</div>
                      <div className="text-lg font-bold text-blue-700 dark:text-blue-300">
                        {sourcing.internal_inventory.already_issued ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3">
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Available in Stock</div>
                      <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                        {sourcing.internal_inventory.total_available}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                      <div className="text-[11px] text-slate-500">Damaged</div>
                      <div className="text-lg font-bold text-rose-600">{sourcing.internal_inventory.total_damaged}</div>
                    </div>
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3">
                      <div className="text-[11px] text-amber-800 dark:text-amber-300">Shortage to Buy</div>
                      <div className="text-lg font-bold">{sourcing.internal_inventory.shortage_quantity}</div>
                    </div>
                  </div>

                  {sourcing.internal_inventory.locations.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {sourcing.internal_inventory.locations.map((loc) => (
                        <div key={loc.inventory_id} className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                          <Warehouse className="h-4 w-4 text-teal-600" />
                          <div>
                            <div className="font-semibold">{loc.warehouse_name}</div>
                            <div className="text-slate-500 font-mono">{loc.rack_number}/{loc.bin_code} • Avail: <strong>{loc.available_qty}</strong></div>
                          </div>
                          {loc.available_qty > 0 &&
                            sourcing.request.status !== "fulfilled_internally" &&
                            sourcing.request.status !== "cancelled" &&
                            role === "admin" && (
                              <Button
                                size="sm"
                                variant="success"
                                onClick={() => {
                                  const rem =
                                    sourcing.internal_inventory.remaining_to_fulfill ??
                                    sourcing.request.requested_quantity;
                                  const qtyToSend = Math.min(loc.available_qty, rem);
                                  const remAfter = Math.max(0, rem - qtyToSend);
                                  setIssueLocId(loc.storage_location_id);
                                  setIssueQty(qtyToSend);
                                  setIssueRecipient(sourcing.request.requester_name);
                                  setIssueMsgToBoss(
                                    remAfter > 0
                                      ? `Sent ${qtyToSend} from stock to ${sourcing.request.requester_name}. Remaining ${remAfter} shortage needs purchase approval.`
                                      : `Dispatched ${qtyToSend} units to ${sourcing.request.requester_name}.`
                                  );
                                  setIssueNotifyBoss(true);
                                  setIssueAskBossReorder(remAfter > 0);
                                  setIssueModalOpen(true);
                                }}
                              >
                                <PackageCheck className="h-3.5 w-3.5" /> Send / Dispatch
                              </Button>
                            )}
                        </div>
                      ))}
                    </div>
                  )}

                  {sourcing.request.status === "fulfilled_internally" ? (
                    <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Order fulfilled internally ({sourcing.internal_inventory.already_issued ?? sourcing.request.requested_quantity} / {sourcing.request.requested_quantity} sent). No shortage remaining.
                    </div>
                  ) : sourcing.request.status === "cancelled" ? (
                    <div className="flex items-center gap-2 rounded-xl bg-slate-100 border border-slate-200 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300">
                      Order cancelled.
                    </div>
                  ) : !sourcing.internal_inventory.sufficient_stock && sourcing.internal_inventory.shortage_quantity > 0 && role === "admin" ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40 p-3.5 text-xs">
                      <div>
                        <div className="font-bold text-amber-950 dark:text-amber-200 text-sm">
                          {sourcing.internal_inventory.total_available > 0
                            ? `${sourcing.internal_inventory.total_available} is in stock, ${sourcing.internal_inventory.shortage_quantity} is shortage`
                            : `${sourcing.internal_inventory.already_issued ?? 0} already sent • ${sourcing.internal_inventory.shortage_quantity} shortage to buy`}
                        </div>
                        <div className="text-amber-800 dark:text-amber-300 mt-0.5">
                          {sourcing.internal_inventory.total_available > 0
                            ? `Step 1: Send ${Math.min(sourcing.internal_inventory.total_available, sourcing.internal_inventory.remaining_to_fulfill ?? sourcing.request.requested_quantity)} from warehouse first. Step 2: Send Purchase Request for ${sourcing.internal_inventory.shortage_quantity} to Boss below.`
                            : `Click "Send Deal to Boss" below to send the buy request for ${sourcing.internal_inventory.shortage_quantity} units, or ask Boss quickly.`}
                        </div>
                      </div>
                      <Button size="sm" onClick={handleAskBossReorder}>
                        <Send className="h-3.5 w-3.5" /> Ask Boss: Order {sourcing.internal_inventory.shortage_quantity} to Buy?
                      </Button>
                    </div>
                  ) : null}

                  {sourcing.internal_inventory.sufficient_stock && sourcing.request.status !== "fulfilled_internally" && sourcing.request.status !== "cancelled" && (
                    <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Sufficient stock is already available internally! Issue from warehouse instead of buying.
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Step 2: Live SerpAPI Online Store Comparison */}
              {!sourcing.internal_inventory.sufficient_stock && (
                <Card>
                  <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="success">2. REAL-TIME SERPAPI COMPARISON</Badge>
                      <CardTitle>Live Indian E-Commerce Offers & Supplier Quotes</CardTitle>
                    </div>
                    {role === "admin" && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => fetchLiveSerp(sourcing.request.requested_product_name)} disabled={loadingLive}>
                          <Globe className="h-3.5 w-3.5" /> {loadingLive ? "Refreshing..." : "Refresh SerpAPI"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setQuoteForm((f) => ({ ...f, vendor_id: String(sourcing.all_vendors[0]?.id || "") }));
                            setQuoteModalOpen(true);
                          }}
                        >
                          <Store className="h-3.5 w-3.5" /> + Local Supplier Quote
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {/* Best Live Offer Highlight */}
                    {lowestLive && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-200 p-4 text-xs dark:from-teal-950/40 dark:to-emerald-950/30 dark:border-teal-900">
                        <div className="flex items-center gap-3">
                          {lowestLive.image_url && (
                            <img
                              src={lowestLive.image_url}
                              alt={lowestLive.product_name}
                              className="h-12 w-12 rounded-lg object-contain bg-white border border-slate-200 p-1"
                            />
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 font-bold text-sm text-teal-900 dark:text-teal-200">
                              <Sparkles className="h-4 w-4 text-teal-600" />
                              Lowest Real-Time Online Offer: {lowestLive.platform_name} — {formatINR(lowestLive.unit_price)}/unit
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                              Total for {chartQty} units: <strong>{formatINR(lowestLive.unit_price * chartQty)}</strong> • {lowestLive.delivery_text}
                            </div>
                          </div>
                        </div>
                        {role === "admin" && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              onClick={() => {
                                setBuyPrefill({
                                  product_id: sourcing?.request.product_id || null,
                                  product_name: sourcing?.request.requested_product_name || lowestLive.product_name,
                                  quantity: chartQty,
                                  unit_price: lowestLive.unit_price,
                                  gst_rate: lowestLive.gst_rate,
                                  shipping_charges: lowestLive.shipping_charges,
                                  supplier_name: lowestLive.platform_name,
                                  product_request_id: sourcing?.request.id || null,
                                });
                                setBuyModalOpen(true);
                              }}
                            >
                              <ShoppingCart className="h-4 w-4" /> Buy Direct
                            </Button>
                            <Button
                              variant="success"
                              onClick={() =>
                                openSendToBoss({
                                  name: lowestLive.platform_name,
                                  unit_price: lowestLive.unit_price,
                                  gst_rate: lowestLive.gst_rate,
                                  shipping: lowestLive.shipping_charges,
                                  days: lowestLive.delivery_days,
                                  url: lowestLive.product_url,
                                })
                              }
                            >
                              <Send className="h-4 w-4" /> Send Deal to Boss
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Real Live SerpAPI Product Cards (with real thumbnails, store icons, ratings) */}
                    {loadingLive ? (
                      <div className="py-10 text-center text-sm text-slate-500">Fetching live prices from Google Shopping India via SerpAPI...</div>
                    ) : liveResults.length > 0 ? (
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                          Live E-Commerce Results ({liveResults.length} stores found via SerpAPI)
                        </div>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                          {liveResults.slice(0, 9).map((item, idx) => {
                            const isLowest = lowestLive && item.unit_price === lowestLive.unit_price && item.platform_name === lowestLive.platform_name;
                            return (
                              <div
                                key={idx}
                                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                                  isLowest
                                    ? "border-teal-500 bg-teal-50/30 dark:bg-teal-950/20 shadow-sm"
                                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                                }`}
                              >
                                <div className="flex gap-3">
                                  {item.image_url ? (
                                    <img
                                      src={item.image_url}
                                      alt={item.product_name}
                                      className="h-16 w-16 rounded-lg object-contain bg-white border border-slate-100 p-1 shrink-0"
                                    />
                                  ) : (
                                    <div className="h-16 w-16 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                      <Store className="h-6 w-6 text-slate-400" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                                        {item.source_icon && (
                                          <img src={item.source_icon} alt="" className="h-4 w-4 rounded-sm" />
                                        )}
                                        {item.platform_name}
                                      </span>
                                      {isLowest && (
                                        <Badge tone="success">
                                          <Award className="h-3 w-3" /> Lowest
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-600 dark:text-slate-300 font-medium line-clamp-2 mt-1">
                                      {item.product_name}
                                    </div>
                                    {item.rating && (
                                      <div className="flex items-center gap-1 text-[11px] text-amber-600 mt-1">
                                        <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                        {item.rating} {item.reviews ? `(${item.reviews.toLocaleString("en-IN")})` : ""}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 flex items-end justify-between">
                                  <div>
                                    <div className="text-xl font-bold text-teal-700 dark:text-teal-400">
                                      {item.price_display || formatINR(item.unit_price)}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {chartQty}× = <strong>{formatINR(item.unit_price * chartQty)}</strong> • {item.delivery_text}
                                    </div>
                                  </div>
                                  <div className="flex gap-1.5">
                                    {item.product_url && (
                                      <a
                                        href={item.product_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:border-teal-500 dark:border-slate-700"
                                      >
                                        Buy <ExternalLink className="h-3 w-3" />
                                      </a>
                                    )}
                                    {role === "admin" && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                          setBuyPrefill({
                                            product_id: sourcing?.request.product_id || null,
                                            product_name: sourcing?.request.requested_product_name || item.product_name,
                                            quantity: chartQty,
                                            unit_price: item.unit_price,
                                            gst_rate: item.gst_rate,
                                            shipping_charges: item.shipping_charges,
                                            supplier_name: item.platform_name,
                                            product_request_id: sourcing?.request.id || null,
                                          });
                                          setBuyModalOpen(true);
                                        }}
                                      >
                                        Buy Stock
                                      </Button>
                                    )}
                                    {role === "admin" && (
                                      <Button
                                        size="sm"
                                        onClick={() =>
                                          openSendToBoss({
                                            name: item.platform_name,
                                            unit_price: item.unit_price,
                                            gst_rate: item.gst_rate,
                                            shipping: item.shipping_charges,
                                            days: item.delivery_days,
                                            url: item.product_url,
                                          })
                                        }
                                      >
                                        Select
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500">
                        Click <strong>Refresh SerpAPI</strong> above to pull real-time prices for this product.
                      </div>
                    )}

                    {/* Saved Supplier Quotes & Best-Value Engine */}
                    {sourcing.comparison_engine.option_count > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Registered Local Supplier & Saved Quotes
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          {sourcing.comparison_engine.options.map((opt) => (
                            <div key={opt.option_id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between text-xs">
                              <div>
                                <div className="font-bold text-sm">{opt.source_name}</div>
                                <div className="text-slate-500 mt-0.5">
                                  Without GST: <strong>{formatINR(opt.base_subtotal)}</strong> ({formatINR(opt.unit_price)}/unit) •{" "}
                                  After {opt.gst_rate}% GST: <strong className="text-teal-600">{formatINR(opt.total_landed_cost)}</strong>
                                </div>
                              </div>
                              {role === "admin" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    openSendToBoss({
                                      name: opt.source_name,
                                      unit_price: opt.unit_price,
                                      gst_rate: opt.gst_rate,
                                      shipping: opt.shipping_charges,
                                      days: opt.delivery_days,
                                      url: opt.product_url,
                                      vendor_id: opt.vendor_id,
                                    })
                                  }
                                >
                                  Send to Boss
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Real-Time Pie & Bar Charts */}
                    {liveChartItems.length > 0 && (
                      <div className="grid lg:grid-cols-2 gap-4 pt-2">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                            Live Price Share Across Stores (Pie Chart)
                          </div>
                          <div className="h-60">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={liveChartItems}
                                  dataKey="total"
                                  nameKey="name"
                                  innerRadius={42}
                                  outerRadius={76}
                                  paddingAngle={3}
                                  label={({ unit_price }) => `₹${unit_price}`}
                                >
                                  {liveChartItems.map((_, idx) => (
                                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                                  ))}
                                </Pie>
                                <Tooltip formatter={(val) => formatINR(Number(val))} />
                                <Legend wrapperStyle={{ fontSize: 10 }} />
                              </PieChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                            Unit Price Comparison (Bar Chart)
                          </div>
                          <div className="h-60">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={liveChartItems}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                                <YAxis tick={{ fontSize: 10 }} />
                                <Tooltip formatter={(val) => formatINR(Number(val))} />
                                <Bar dataKey="unit_price" name="Unit Price (₹)" fill="#0f766e" radius={[6, 6, 0, 0]} maxBarSize={42} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      </div>

      {/* New Request Modal */}
      <Modal open={newReqOpen} onClose={() => setNewReqOpen(false)} title="Check Warehouse & Compare Live Prices">
        <form onSubmit={handleCreateRequest} className="space-y-3">
          <div>
            <Label>Select Existing Product (optional)</Label>
            <Select
              value={reqForm.product_id}
              onChange={(e) => {
                const pid = e.target.value;
                const p = products.find((item) => String(item.id) === pid);
                setReqForm((f) => ({ ...f, product_id: pid, requested_product_name: p ? p.name : f.requested_product_name }));
              }}
            >
              <option value="">-- Type any product below --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} (In Stock: {p.total_available})</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Product Name *</Label>
            <Input required value={reqForm.requested_product_name} onChange={(e) => setReqForm((f) => ({ ...f, requested_product_name: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quantity Needed *</Label>
              <Input type="number" min={1} required value={reqForm.requested_quantity} onChange={(e) => setReqForm((f) => ({ ...f, requested_quantity: Number(e.target.value) }))} />
            </div>
            <div>
              <Label>Allocate To (Person / Team) *</Label>
              <Input required placeholder="e.g., Boss Office, Sales Team" value={reqForm.requester_name} onChange={(e) => setReqForm((f) => ({ ...f, requester_name: e.target.value }))} />
            </div>
          </div>
          <div>
            <Label>Reason</Label>
            <Textarea value={reqForm.reason} onChange={(e) => setReqForm((f) => ({ ...f, reason: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewReqOpen(false)}>Cancel</Button>
            <Button type="submit">{role === "boss" ? "Order Goods to Manager" : "Check & Compare"}</Button>
          </div>
        </form>
      </Modal>

      {/* Dispatch Goods to Boss / Allocated Person & Notify Boss Modal */}
      <Modal
        open={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title="Dispatch Goods & Message Boss"
        subtitle="Deducts stock from warehouse, logs the recipient, and notifies the Boss immediately."
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quantity to Send *</Label>
              <Input type="number" min={1} value={issueQty} onChange={(e) => setIssueQty(Number(e.target.value))} />
            </div>
            <div>
              <Label>Allocated To (Boss / Person) *</Label>
              <Input
                required
                placeholder="e.g., Boss / Rahul (Sales)"
                value={issueRecipient}
                onChange={(e) => setIssueRecipient(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label>Message to Boss</Label>
            <Textarea
              placeholder="e.g., Dispatched 5 HP laptops to Rahul in Sales Team."
              value={issueMsgToBoss}
              onChange={(e) => setIssueMsgToBoss(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={issueNotifyBoss}
              onChange={(e) => setIssueNotifyBoss(e.target.checked)}
            />
            Automatically send dispatch confirmation message to Boss
          </label>
          {sourcing && (sourcing.internal_inventory.remaining_to_fulfill ?? sourcing.request.requested_quantity) - issueQty > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
              <input
                type="checkbox"
                checked={issueAskBossReorder}
                onChange={(e) => setIssueAskBossReorder(e.target.checked)}
              />
              Also ask Boss: &quot;{issueQty} sent from stock, {(sourcing.internal_inventory.remaining_to_fulfill ?? sourcing.request.requested_quantity) - issueQty} is shortage — can I order {(sourcing.internal_inventory.remaining_to_fulfill ?? sourcing.request.requested_quantity) - issueQty} to buy?&quot;
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIssueModalOpen(false)}>Cancel</Button>
            <Button variant="success" onClick={handleIssueStock}>Dispatch & Notify Boss</Button>
          </div>
        </div>
      </Modal>

      {/* Direct Message Boss / Manager Modal */}
      <Modal
        open={msgModalOpen}
        onClose={() => setMsgModalOpen(false)}
        title={`Send Message to ${role === "boss" ? "Manager" : "Boss"}`}
        subtitle={`Regarding ${sourcing?.request.request_code}: ${sourcing?.request.requested_product_name}`}
      >
        <form onSubmit={handleSendDirectMessage} className="space-y-3">
          <div>
            <Label>Message *</Label>
            <Textarea
              required
              placeholder={
                role === "boss"
                  ? "e.g., Please send 5 units to Priya in Finance by 4 PM."
                  : "e.g., Goods dispatched and handed over to Priya."
              }
              value={directMsg}
              onChange={(e) => setDirectMsg(e.target.value)}
            />
          </div>
          <div>
            <Label>Channel</Label>
            <Select value={directMsgChannel} onChange={(e) => setDirectMsgChannel(e.target.value as "in_app" | "email" | "whatsapp")}>
              <option value="in_app">In-App ERP Alert (Instant)</option>
              <option value="email">In-App + Email (SMTP)</option>
              <option value="whatsapp">In-App + WhatsApp Cloud API</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMsgModalOpen(false)}>Cancel</Button>
            <Button type="submit"><Send className="h-3.5 w-3.5" /> Send Message</Button>
          </div>
        </form>
      </Modal>

      {/* Local Supplier Quote Modal */}
      <Modal open={quoteModalOpen} onClose={() => setQuoteModalOpen(false)} title="Record Local Supplier Quote">
        <form onSubmit={handleAddQuote} className="space-y-3">
          <div>
            <Label>Supplier *</Label>
            <Select value={quoteForm.vendor_id} onChange={(e) => setQuoteForm((f) => ({ ...f, vendor_id: e.target.value }))}>
              {sourcing?.all_vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.company_name}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Unit Price (₹) *</Label>
              <Input type="number" step="0.01" required value={quoteForm.quoted_unit_price} onChange={(e) => setQuoteForm((f) => ({ ...f, quoted_unit_price: e.target.value }))} />
            </div>
            <div>
              <Label>GST %</Label>
              <Input type="number" step="0.1" value={quoteForm.gst_rate} onChange={(e) => setQuoteForm((f) => ({ ...f, gst_rate: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setQuoteModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Supplier Quote</Button>
          </div>
        </form>
      </Modal>

      {/* Send to Boss Modal */}
      <Modal open={prModalOpen} onClose={() => setPrModalOpen(false)} title="Send Purchase Request to Boss">
        <div className="space-y-3">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-3 text-xs space-y-1">
            <div>
              Selected Store/Supplier: <strong>{chosenSource?.name}</strong> at{" "}
              <strong>{formatINR(chosenSource?.unit_price)}/unit</strong>
            </div>
            {chosenSource && (
              <div className="flex flex-wrap gap-4 text-slate-600 dark:text-slate-300">
                <span>
                  Without GST ({chartQty}×): <strong>{formatINR(chosenSource.unit_price * chartQty)}</strong>
                </span>
                <span>
                  After {chosenSource.gst_rate}% GST:{" "}
                  <strong className="text-teal-600">
                    {formatINR(chosenSource.unit_price * chartQty * (1 + chosenSource.gst_rate / 100) + chosenSource.shipping)}
                  </strong>
                </span>
              </div>
            )}
          </div>
          <div>
            <Label>Request Title</Label>
            <Input value={prTitle} onChange={(e) => setPrTitle(e.target.value)} />
          </div>
          <div>
            <Label>Justification for Boss</Label>
            <Textarea value={prReason} onChange={(e) => setPrReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => handleCreatePR(false)}>Save Draft</Button>
            <Button onClick={() => handleCreatePR(true)}>Submit to Boss</Button>
          </div>
        </div>
      </Modal>

      <DirectPurchaseModal
        open={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        prefill={buyPrefill}
        onSuccess={() => {
          void loadBase();
          if (selectedReqId) void loadSourcing(selectedReqId);
        }}
      />
    </div>
  );
}
