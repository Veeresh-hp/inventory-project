import { Badge } from "../ui/primitives";

const STATUS_MAP: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" | "info" | "purple" }> = {
  in_stock: { label: "In Stock", tone: "success" },
  low_stock: { label: "Low Stock", tone: "warning" },
  limited_stock: { label: "Limited Stock", tone: "warning" },
  out_of_stock: { label: "Out of Stock", tone: "danger" },
  checked: { label: "Stock Available", tone: "success" },
  fulfilled_internally: { label: "Issued Internally", tone: "success" },
  sourcing_required: { label: "Sourcing Required", tone: "warning" },
  pr_created: { label: "PR Created", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  draft: { label: "Draft", tone: "neutral" },
  pending_approval: { label: "Pending Approval", tone: "warning" },
  info_requested: { label: "Info Requested", tone: "purple" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  po_created: { label: "PO Generated", tone: "info" },
  issued: { label: "PO Issued", tone: "info" },
  ordered: { label: "Ordered", tone: "info" },
  partially_received: { label: "Partially Received", tone: "warning" },
  received: { label: "Goods Received", tone: "success" },
  unpaid: { label: "Unpaid", tone: "danger" },
  partial: { label: "Partial Paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] || { label: status.replace(/_/g, " "), tone: "neutral" as const };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
