import { useEffect, useState } from "react";
import { Download, Eye, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadReportFile } from "../lib/api";
import type { Product } from "../types/erp";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select } from "../components/ui/primitives";

const REPORT_TYPES = [
  { id: "inventory", title: "Inventory Stock Report", desc: "SKU quantities, available/reserved/damaged stock, and min thresholds" },
  { id: "stock_inward", title: "Stock Inward Report", desc: "Incoming supplier & GRN receipts filtered by date, product, or ref" },
  { id: "stock_outward", title: "Stock Outward Report", desc: "Outgoing customer dispatches & invoice references" },
  { id: "low_stock", title: "Low & Out of Stock Report", desc: "Products at or below minimum threshold requiring restock" },
  { id: "stock_movements", title: "All Stock Movements Report", desc: "Complete received, issued, borrowed, returned, and damaged audit ledger" },
  { id: "vendor_comparison", title: "Vendor Comparison Report", desc: "Historical vendor quotes, GST %, shipping, and delivery lead times" },
  { id: "purchase_history", title: "Purchase History Report", desc: "All generated Purchase Orders, GRN quantities, and payment status" },
  { id: "monthly_expenses", title: "Monthly Expenses Report", desc: "Monthly aggregated procurement expenditure and order counts" },
  { id: "cost_savings", title: "Cost Savings Report", desc: "Savings achieved vs regular vendor baseline across PRs" },
  { id: "pending_approvals", title: "Pending Approval Report", desc: "Purchase requests awaiting Boss approval or clarification" },
  { id: "warehouse_stock", title: "Warehouse-wise Stock Report", desc: "Facility, zone, rack, and bin breakdown across all warehouses" },
];

export function ReportsPage() {
  const { toast } = useToast();
  const [preview, setPreview] = useState<{ title: string; headers: string[]; rows: unknown[][] } | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [productId, setProductId] = useState("");
  const [searchQ, setSearchQ] = useState("");

  useEffect(() => {
    apiRequest<Product[]>("/api/inventory/products").then(setProducts).catch(() => {});
  }, []);

  const buildQueryString = () => {
    const p = new URLSearchParams();
    if (startDate) p.set("start_date", startDate);
    if (endDate) p.set("end_date", endDate);
    if (productId) p.set("product_id", productId);
    if (searchQ.trim()) p.set("q", searchQ.trim());
    const qs = p.toString();
    return qs ? `?${qs}` : "";
  };

  const handlePreview = async (id: string) => {
    setLoadingId(id);
    try {
      const data = await apiRequest<{ title: string; headers: string[]; rows: unknown[][] }>(
        `/api/reports/preview/${id}${buildQueryString()}`
      );
      setPreview(data);
    } catch (err) {
      toast("Preview failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDownload = async (id: string, format: "csv" | "xlsx" | "pdf") => {
    try {
      await downloadReportFile(id, format, {
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        product_id: productId || undefined,
        q: searchQ.trim() || undefined,
      });
      toast(`Downloaded ${format.toUpperCase()} report`, id, "success");
    } catch (err) {
      toast("Export failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Reports & Analytics Export</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Filter by date range, product, or keyword — preview, print, or export to PDF, Excel (.xlsx), and CSV
        </p>
      </div>

      <Card>
        <CardContent className="p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <Label>Start Date</Label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <Label>End Date</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div>
            <Label>Filter by Product</Label>
            <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </Select>
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <Label>Search Keyword</Label>
              <Input
                placeholder="SKU, supplier, customer..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
            </div>
            {(startDate || endDate || productId || searchQ) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setProductId("");
                  setSearchQ("");
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {REPORT_TYPES.map((rep) => (
          <Card key={rep.id} className="flex flex-col justify-between">
            <CardContent className="p-4 space-y-2">
              <h3 className="font-semibold text-sm">{rep.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{rep.desc}</p>
            </CardContent>
            <div className="px-4 pb-4 flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => handlePreview(rep.id)} disabled={loadingId === rep.id}>
                <Eye className="h-3.5 w-3.5" /> Preview
              </Button>
              <Button size="sm" variant="secondary" onClick={() => handleDownload(rep.id, "pdf")}>
                <FileText className="h-3.5 w-3.5" /> PDF
              </Button>
              <Button size="sm" variant="secondary" onClick={() => handleDownload(rep.id, "xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
              </Button>
              <Button size="sm" variant="secondary" onClick={() => handleDownload(rep.id, "csv")}>
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {preview && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>{preview.title} ({preview.rows.length} rows)</CardTitle>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print Report
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
                <tr>
                  {preview.headers.map((h) => (
                    <th key={h} className="px-3 py-2.5">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2">{String(cell ?? "")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
