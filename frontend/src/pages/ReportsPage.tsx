import { useState } from "react";
import { Download, Eye, FileSpreadsheet, FileText } from "lucide-react";
import { useToast } from "../context/ToastContext";
import { apiRequest, downloadReportFile } from "../lib/api";
import { Button, Card, CardContent, CardHeader, CardTitle } from "../components/ui/primitives";

const REPORT_TYPES = [
  { id: "inventory", title: "Inventory Stock Report", desc: "SKU quantities, available/reserved/damaged stock, and min thresholds" },
  { id: "stock_movements", title: "Stock Movement Report", desc: "Complete received, issued, borrowed, returned, and damaged audit ledger" },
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

  const handlePreview = async (id: string) => {
    setLoadingId(id);
    try {
      const data = await apiRequest<{ title: string; headers: string[]; rows: unknown[][] }>(`/api/reports/preview/${id}`);
      setPreview(data);
    } catch (err) {
      toast("Preview failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDownload = async (id: string, format: "csv" | "xlsx" | "pdf") => {
    try {
      await downloadReportFile(id, format);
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
          Preview live ERP reports or export directly to PDF, Excel (.xlsx), and CSV
        </p>
      </div>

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
          <CardHeader>
            <CardTitle>{preview.title} ({preview.rows.length} rows)</CardTitle>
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
