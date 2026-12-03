from collections import defaultdict
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import require_roles
from ..database import get_db
from ..models import (
    Inventory,
    Product,
    PurchaseOrder,
    PurchaseRequest,
    StockTransaction,
    User,
    VendorQuotation,
    Warehouse,
)
from ..services.reports import generate_csv_bytes, generate_excel_bytes, generate_pdf_bytes

router = APIRouter(prefix="/api/reports", tags=["Reports & Analytics"])


def _build_report_dataset(report_type: str, db: Session) -> tuple[str, list[str], list[list]]:
    if report_type == "inventory":
        products = db.query(Product).options(joinedload(Product.category), joinedload(Product.inventory_records)).all()
        headers = ["SKU", "Product Name", "Brand", "Category", "Available", "Reserved", "Damaged", "Min Level", "Std Cost (INR)", "Status"]
        rows = []
        for p in products:
            avail = sum(i.available_qty for i in p.inventory_records)
            res = sum(i.reserved_qty for i in p.inventory_records)
            dmg = sum(i.damaged_qty for i in p.inventory_records)
            status = "Out of Stock" if avail == 0 else ("Low Stock" if avail <= p.min_stock_level else "In Stock")
            rows.append([p.sku, p.name, p.brand or "-", p.category.name if p.category else "-", avail, res, dmg, p.min_stock_level, float(p.standard_cost), status])
        return "Inventory Stock Report", headers, rows

    if report_type == "stock_movements":
        txs = (
            db.query(StockTransaction)
            .options(joinedload(StockTransaction.product), joinedload(StockTransaction.warehouse), joinedload(StockTransaction.performed_by))
            .order_by(StockTransaction.created_at.desc())
            .all()
        )
        headers = ["Txn Code", "Date/Time", "SKU", "Product", "Warehouse", "Type", "Qty", "Balance After", "User", "Recipient", "Reason"]
        rows = [
            [
                t.transaction_code,
                t.created_at.strftime("%Y-%m-%d %H:%M") if t.created_at else "",
                t.product.sku if t.product else "",
                t.product.name if t.product else "",
                t.warehouse.name if t.warehouse else "",
                t.transaction_type,
                t.quantity,
                t.balance_after,
                t.performed_by.full_name if t.performed_by else "",
                t.recipient_name or "-",
                t.reason,
            ]
            for t in txs
        ]
        return "Stock Movement History Report", headers, rows

    if report_type == "vendor_comparison":
        quotes = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor)).all()
        headers = ["Quote Code", "Product", "Vendor", "Regular?", "Unit Price", "Prev Price", "GST %", "Shipping", "Lead Time (Days)", "Status"]
        rows = [
            [
                q.quotation_code,
                q.product_name,
                q.vendor.company_name if q.vendor else "",
                "Yes" if (q.vendor and q.vendor.is_regular_vendor) else "No",
                float(q.quoted_unit_price),
                float(q.previous_purchase_price) if q.previous_purchase_price else "-",
                float(q.gst_rate),
                float(q.shipping_charges),
                q.delivery_days,
                q.status,
            ]
            for q in quotes
        ]
        return "Vendor Price Comparison Report", headers, rows

    if report_type == "purchase_history":
        pos = db.query(PurchaseOrder).order_by(PurchaseOrder.created_at.desc()).all()
        headers = ["PO Code", "Date", "Supplier", "Product", "Ordered Qty", "Received Qty", "Total Amount (INR)", "PO Status", "Payment Status"]
        rows = [
            [
                po.po_code,
                po.created_at.strftime("%Y-%m-%d") if po.created_at else "",
                po.supplier_name,
                po.product_name,
                po.ordered_quantity,
                po.received_quantity,
                float(po.total_amount),
                po.status,
                po.payment_status,
            ]
            for po in pos
        ]
        return "Purchase History Report", headers, rows

    if report_type == "monthly_expenses":
        pos = db.query(PurchaseOrder).filter(PurchaseOrder.status != "cancelled").all()
        monthly = defaultdict(lambda: {"orders": 0, "spend": 0.0})
        for po in pos:
            key = po.created_at.strftime("%Y-%m") if po.created_at else "Unknown"
            monthly[key]["orders"] += 1
            monthly[key]["spend"] += float(po.total_amount)
        headers = ["Month", "Purchase Orders", "Total Procurement Expense (INR)"]
        rows = [[m, d["orders"], round(d["spend"], 2)] for m, d in sorted(monthly.items())]
        return "Monthly Procurement Expenses Report", headers, rows

    if report_type == "cost_savings":
        prs = db.query(PurchaseRequest).order_by(PurchaseRequest.created_at.desc()).all()
        headers = ["PR Code", "Title", "Recommended Supplier", "Regular Vendor Cost", "Estimated Cost", "Savings (INR)", "Savings %", "Status"]
        rows = [
            [
                pr.pr_code,
                pr.title,
                pr.selected_source_name or pr.recommended_source_name or "-",
                float(pr.regular_vendor_cost),
                float(pr.total_estimated_cost),
                float(pr.expected_savings),
                f"{float(pr.savings_percentage):.2f}%",
                pr.status,
            ]
            for pr in prs
        ]
        return "Procurement Cost Savings Report", headers, rows

    if report_type == "pending_approvals":
        prs = (
            db.query(PurchaseRequest)
            .filter(PurchaseRequest.status.in_(["pending_approval", "info_requested"]))
            .order_by(PurchaseRequest.created_at.desc())
            .all()
        )
        headers = ["PR Code", "Title", "Recommended Source", "Estimated Cost (INR)", "Expected Savings (INR)", "Status", "Submitted At"]
        rows = [
            [
                pr.pr_code,
                pr.title,
                pr.recommended_source_name or "-",
                float(pr.total_estimated_cost),
                float(pr.expected_savings),
                pr.status,
                pr.submitted_at.strftime("%Y-%m-%d %H:%M") if pr.submitted_at else "-",
            ]
            for pr in prs
        ]
        return "Pending Purchase Approvals Report", headers, rows

    if report_type == "warehouse_stock":
        invs = (
            db.query(Inventory)
            .options(joinedload(Inventory.warehouse), joinedload(Inventory.storage_location), joinedload(Inventory.product))
            .all()
        )
        headers = ["Warehouse", "Type", "Zone / Rack / Bin", "SKU", "Product", "Available", "Reserved", "Damaged"]
        rows = [
            [
                i.warehouse.name if i.warehouse else "",
                i.warehouse.warehouse_type if i.warehouse else "",
                f"{i.storage_location.zone} / {i.storage_location.rack_number} / {i.storage_location.bin_code}" if i.storage_location else "",
                i.product.sku if i.product else "",
                i.product.name if i.product else "",
                i.available_qty,
                i.reserved_qty,
                i.damaged_qty,
            ]
            for i in invs
        ]
        return "Warehouse-wise Stock Report", headers, rows

    raise HTTPException(status_code=400, detail=f"Unsupported report type: {report_type}")


@router.get("/preview/{report_type}")
def preview_report(
    report_type: str,
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "boss")),
):
    title, headers, rows = _build_report_dataset(report_type, db)
    return {"title": title, "headers": headers, "rows": rows}


@router.get("/download/{report_type}")
def download_report(
    report_type: str,
    file_format: str = Query(default="csv", pattern="^(csv|xlsx|pdf)$"),
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "boss")),
):
    title, headers, rows = _build_report_dataset(report_type, db)
    filename_base = f"smartstock_{report_type}"

    if file_format == "csv":
        content = generate_csv_bytes(headers, rows)
        return Response(
            content=content,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.csv"'},
        )
    if file_format == "xlsx":
        content = generate_excel_bytes(title, headers, rows)
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.xlsx"'},
        )
    content = generate_pdf_bytes(title, headers, rows)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename_base}.pdf"'},
    )
